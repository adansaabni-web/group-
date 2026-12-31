/* FridgeWise voice assistant. Two ways to work, chosen by checkAvailable():
   "realtime": when the server has an OpenAI key (/health says voice: true). A spoken conversation.
   "browser":  otherwise. The browser's own Web Speech API turns one sentence into text, and
               runText() below turns the text into an action. Free, English only, no server needed.

   Realtime: OpenAI Realtime API over WebRTC (speech-to-speech).
   Flow: ask our local server for a short-lived key (POST /token) -> WebRTC offer to
   https://api.openai.com/v1/realtime/calls -> tools run here in the browser on the fridge data.
   Docs: https://developers.openai.com/api/docs/guides/voice-agents */

window.FW = window.FW || {};

FW.voice = (function () {
  var L = FW.logic;
  var pc = null, dc = null, mic = null, audioEl = null;
  var state = "idle";            // idle | connecting | listening | thinking | speaking | error
  var listeners = [];
  var handledCalls = {};
  var mode = "realtime";         // realtime | browser
  var rec = null;                // the browser's speech recognition, while it listens

  var INSTRUCTIONS = [
    "You are FridgeWise, a friendly kitchen helper for students who cook for themselves.",
    "You help the user decide what to cook from what is already in their fridge, and keep the fridge list up to date.",
    "Always speak English. Keep answers short and natural for speech: 1-3 sentences, no lists longer than 3 items, no markdown.",
    "Use the tools for any fact about the fridge or recipes. Never invent items or recipes.",
    "Prefer recipes that use food expiring soon, and mention that it's a good way to use it up.",
    "Never suggest using food that has already expired; if asked, say it's safer to throw it away.",
    "When the user says they bought something, call add_item once per product. If they don't say the expiry, use the default.",
    "When the user says they used, ate, finished or threw away something, call use_item.",
    "The user's saved diet is always applied to suggestions. If a recipe has leave_out, always say what to leave out.",
    "Never say a recipe is vegan or gluten-free unless the tools say so, and remind people avoiding gluten to check labels.",
    "After changing the fridge, confirm briefly what you did."
  ].join(" ");

  var TOOLS = [
    { type: "function", name: "get_fridge",
      description: "List everything currently in the user's fridge with quantity and how many days until it expires.",
      parameters: { type: "object", properties: {}, required: [] } },
    { type: "function", name: "suggest_recipes",
      description: "Get the best recipes for what is in the fridge right now, ranked with soon-to-expire food first.",
      parameters: { type: "object", properties: {
        max_minutes: { type: "number", description: "Only recipes that take at most this many minutes." },
        vegetarian: { type: "boolean", description: "Only vegetarian recipes." },
        vegan: { type: "boolean", description: "Only vegan recipes." },
        gluten_free: { type: "boolean", description: "Only gluten-free recipes." },
        ready_only: { type: "boolean", description: "Only recipes the user can make with nothing missing." }
      }, required: [] } },
    { type: "function", name: "get_recipe",
      description: "Get the ingredients (have / missing) and the steps for one recipe.",
      parameters: { type: "object", properties: {
        name: { type: "string", description: "Recipe name, e.g. 'Shakshuka'." }
      }, required: ["name"] } },
    { type: "function", name: "add_item",
      description: "Add a product the user bought to the fridge.",
      parameters: { type: "object", properties: {
        name: { type: "string", description: "Product name in English, e.g. 'Milk', 'Eggs', 'Cottage cheese'." },
        quantity: { type: "number", description: "Amount. Optional." },
        unit: { type: "string", enum: ["units", "g", "ml"], description: "Optional." },
        expires_in_days: { type: "number", description: "Days until expiry. Optional; a typical default is used." },
        storage_place: { type: "string", enum: ["fridge", "freezer"], description: "Where it is kept. Optional; pass it only if the user says so." }
      }, required: ["name"] } },
    { type: "function", name: "use_item",
      description: "The user used, ate, finished or threw away a product. Removes it, or lowers the quantity if a quantity is given.",
      parameters: { type: "object", properties: {
        name: { type: "string" },
        quantity: { type: "number", description: "How much was used. Omit if all of it." },
        thrown_away: { type: "boolean", description: "True only if the product was thrown away and not eaten or used." }
      }, required: ["name"] } }
  ];

  /* ---------- tools (run locally on the fridge data) ---------- */
  function fridgeSummary() {
    return FW.app.getItems().map(function (it) {
      return { name: it.name, quantity: it.qty, unit: it.unit, storage_place: L.placeOf(it),
        days_left: L.daysLeft(it.expiry), expiry: L.daysLabel(it.expiry),
        status: L.daysLeft(it.expiry) < 0 ? "expired" : L.status(it.expiry) === "green" ? "fresh" : "use soon" };
    }).sort(function (a, b) { return a.days_left - b.days_left; });
  }

  function findRecipe(name) {
    var q = String(name || "").toLowerCase().trim();
    var best = null;
    FW.RECIPES.forEach(function (r) {
      var n = r.name.toLowerCase();
      if (!best && (n === q || n.indexOf(q) !== -1 || q.indexOf(n) !== -1)) best = r;
    });
    if (!best) {
      var words = q.split(/\s+/).filter(function (w) { return w.length > 3; });
      FW.RECIPES.forEach(function (r) {
        if (!best && words.some(function (w) { return r.name.toLowerCase().indexOf(w) !== -1; })) best = r;
      });
    }
    return best;
  }

  var tools = {
    get_fridge: function () {
      var items = fridgeSummary();
      return items.length ? { items: items } : { items: [], note: "The fridge is empty." };
    },
    suggest_recipes: function (a) {
      var diets = FW.app.getDiet();
      if (a.vegan && diets.indexOf("vegan") === -1) diets.push("vegan");
      if (a.gluten_free && diets.indexOf("gluten-free") === -1) diets.push("gluten-free");
      var list = L.scoreRecipes(FW.app.getItems(), diets).filter(function (r) {
        if (a.max_minutes && r.recipe.minutes > a.max_minutes) return false;
        if (a.vegetarian && r.recipe.tags.indexOf("vegetarian") === -1) return false;
        if (a.ready_only && r.missingRequired > 0) return false;
        if (a.using && !a.using.every(function (n) { return r.have.some(function (h) { return h.name === n || L.normalize(h.item.name) === n; }); })) return false;
        return true;
      }).slice(0, 5);
      return { diet: diets, recipes: list.map(function (r) {
        return { name: r.recipe.name, minutes: r.recipe.minutes, match_percent: Math.round(r.ratio * 100),
          missing: r.missing.filter(function (m) { return !m.opt; }).map(function (m) { return m.name; }),
          leave_out: r.skip, uses_soon_expiring: r.urgent };
      }) };
    },
    get_recipe: function (a) {
      var r = findRecipe(a.name);
      if (!r) return { error: "No recipe called '" + a.name + "'." };
      var scored = L.scoreRecipes(FW.app.getItems()).filter(function (s) { return s.recipe.id === r.id; })[0];
      var diets = {};
      FW.DIETS.forEach(function (d) {
        var skip = L.dietFit(r, d.id);
        diets[d.id] = !skip ? "no" : skip.length ? "yes, without " + skip.join(", ") : "yes";
      });
      return { name: r.name, minutes: r.minutes, diets: diets, user_diet: FW.app.getDiet(),
        have: scored ? scored.have.map(function (h) { return h.name; }) : [],
        missing: scored ? scored.missing.map(function (m) { return m.name + (m.opt ? " (optional)" : ""); })
                        : r.ingredients.map(function (i) { return i.n; }),
        steps: r.steps };
    },
    add_item: function (a) {
      var it = FW.app.addItem({ name: a.name, qty: a.quantity, unit: a.unit, expiresInDays: a.expires_in_days, place: a.storage_place });
      return it ? { added: it.name, quantity: it.qty, unit: it.unit, storage_place: it.place, expiry: L.daysLabel(it.expiry) } : { error: "Missing product name." };
    },
    use_item: function (a) {
      var r = FW.app.useItem(a.name, a.quantity, a.thrown_away === true ? "wasted" : "used");
      return r || { error: "There is no '" + a.name + "' in the fridge." };
    }
  };

  /* ---------- connection ---------- */
  function send(evt) {
    if (dc && dc.readyState === "open") dc.send(JSON.stringify(evt));
  }

  function setState(s, text) {
    state = s;
    emit({ kind: "state", state: s, text: text });
  }
  function emit(e) { listeners.forEach(function (fn) { fn(e); }); }

  function errorText(err) {
    if (err && err.name === "NotAllowedError") return "Microphone permission was blocked. Allow it in the browser and try again.";
    if (err && err.name === "NotFoundError") return "No microphone was found.";
    return (err && err.message) || "Something went wrong.";
  }

  function start() {
    if (mode === "browser") { listen(); return Promise.resolve(); }
    if (pc) return Promise.resolve();
    handledCalls = {};
    setState("connecting", "Connecting…");

    return fetch("/token", { method: "POST" })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (!res.ok || !j.value) throw new Error(j.error || "Couldn't get a voice session from the server.");
          return j.value;
        });
      })
      .then(function (key) {
        return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          mic = stream;
          pc = new RTCPeerConnection();
          audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          pc.ontrack = function (e) { audioEl.srcObject = e.streams[0]; };
          pc.addTrack(stream.getTracks()[0]);
          pc.onconnectionstatechange = function () {
            if (pc && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
              stop(); setState("error", "The connection dropped. Tap start to try again.");
            }
          };
          dc = pc.createDataChannel("oai-events");
          dc.onopen = onOpen;
          dc.onmessage = function (m) { try { onEvent(JSON.parse(m.data)); } catch (e) {} };
          return pc.createOffer();
        }).then(function (offer) {
          return pc.setLocalDescription(offer).then(function () {
            return fetch("https://api.openai.com/v1/realtime/calls", {
              method: "POST", body: offer.sdp,
              headers: { Authorization: "Bearer " + key, "Content-Type": "application/sdp" }
            });
          });
        }).then(function (res) {
          if (!res.ok) throw new Error("OpenAI refused the voice connection (" + res.status + ").");
          return res.text();
        }).then(function (sdp) {
          return pc.setRemoteDescription({ type: "answer", sdp: sdp });
        });
      })
      .catch(function (err) {
        stop();
        setState("error", errorText(err));
      });
  }

  function onOpen() {
    var items = FW.app.getItems();
    send({ type: "session.update", session: {
      type: "realtime",
      instructions: INSTRUCTIONS + " Today is " + new Date().toDateString() + ". The fridge has " + items.length + " products.",
      tools: TOOLS,
      tool_choice: "auto",
      audio: { input: { transcription: { model: "gpt-4o-transcribe" } } }
    } });
    send({ type: "response.create", response: {
      instructions: "Greet the user in one short sentence. If something in the fridge expires within 3 days (check with get_fridge), mention it and offer a recipe idea."
    } });
    setState("listening", "Listening… ask me anything");
  }

  function onEvent(e) {
    switch (e.type) {
      case "input_audio_buffer.speech_started":
        setState("listening", "Listening…");
        break;
      case "input_audio_buffer.speech_stopped":
        setState("thinking", "Thinking…");
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (e.transcript && e.transcript.trim()) emit({ kind: "user", text: e.transcript.trim() });
        break;
      case "response.output_audio_transcript.delta":
        emit({ kind: "assistant-delta", id: e.response_id || e.item_id, text: e.delta });
        if (state !== "speaking") setState("speaking", "Speaking…");
        break;
      case "response.output_audio_transcript.done":
        emit({ kind: "assistant-done", id: e.response_id || e.item_id, text: e.transcript });
        break;
      case "output_audio_buffer.stopped":
        setState("listening", "Listening…");
        break;
      case "response.done":
        handleToolCalls(e.response);
        break;
      case "error":
        emit({ kind: "error", text: (e.error && e.error.message) || "Voice error" });
        break;
    }
  }

  function handleToolCalls(response) {
    var calls = ((response && response.output) || []).filter(function (o) {
      return o.type === "function_call" && !handledCalls[o.call_id];
    });
    if (!calls.length) {
      if (state === "thinking") setState("listening", "Listening…");
      return;
    }
    calls.forEach(function (c) {
      handledCalls[c.call_id] = true;
      var args = {};
      try { args = JSON.parse(c.arguments || "{}"); } catch (err) {}
      var result;
      try { result = tools[c.name] ? tools[c.name](args) : { error: "Unknown tool " + c.name }; }
      catch (err) { result = { error: String(err && err.message || err) }; }
      emit({ kind: "tool", name: c.name, args: args });
      send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: c.call_id, output: JSON.stringify(result) } });
    });
    send({ type: "response.create" });
  }

  /* ---------- browser mode: speech to text ---------- */
  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var IDLE_TEXT = "Tap the microphone and say what you need";
  var NO_SPEECH_TEXT = "Your browser doesn't support voice input. You can type as usual.";
  var SPEECH_ERRORS = {
    "not-allowed": "Microphone permission was blocked. Allow it in the browser and try again.",
    "service-not-allowed": "This browser doesn't allow voice input here. You can type as usual.",
    "audio-capture": "No microphone was found.",
    "network": "Voice input couldn't connect. Check your internet, or type as usual."
  };

  function listen() {
    if (rec || !Recognition) return;
    var r = new Recognition(), done = false;   // done: this recording already gave a text or an error
    r.lang = "en-US";
    r.continuous = false;
    r.interimResults = false;
    r.onresult = function (e) {
      if (rec !== r || done) return;
      var text = e.results[0] && e.results[0][0] ? e.results[0][0].transcript.trim() : "";
      if (!text) return;
      done = true;
      rec = null;
      answer(text);
    };
    r.onerror = function (e) {
      if (rec !== r || done || e.error === "no-speech") return;   // no-speech: onend says so
      done = true;
      rec = null;
      setState("error", SPEECH_ERRORS[e.error] || "Voice input didn't work. Try again, or type as usual.");
    };
    r.onend = function () {
      if (rec !== r) return;
      rec = null;
      setState("idle", "I didn't hear anything. Tap the microphone to try again.");
    };
    rec = r;
    try { r.start(); }
    catch (e) { rec = null; setState("error", "Voice input didn't work. Try again, or type as usual."); return; }
    setState("listening", "Listening…");
  }

  function stopListening() {
    var r = rec;
    rec = null;                                // its late events are ignored
    if (r) try { r.abort(); } catch (e) {}
  }

  // The main button while active: in browser mode, use what was said so far.
  function finish() {
    if (mode === "browser" && rec) { setState("thinking", "Thinking…"); try { rec.stop(); } catch (e) {} }
    else stop();
  }

  function answer(text) {
    emit({ kind: "user", text: text });
    var reply;
    try { reply = runText(text); } catch (e) { reply = "Something went wrong. You can type as usual."; }
    emit({ kind: "assistant-done", text: reply });
    setState("idle", Recognition ? IDLE_TEXT : NO_SPEECH_TEXT);
  }

  /* ---------- browser mode: text to action ---------- */
  var NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, half: 0.5 };
  var LEAD = /^(?:(?:hey|hi|ok|okay|please|also|so|can you|could you|i've|i have|i'm|i am|we've|we have|we're|we are|i|we|just|now|already|fridgewise) )+/;
  // What a part of a sentence asks for, by how it starts. The first match wins.
  var VERBS = [
    ["shop", /^(?:(?:remind me|need|want|have) to (?:buy|get)|buy|need(?! (?:to|help|something)\b| .*\b(?:recipes?|ideas?)\b)) /],
    ["add", /^(?:bought|got|purchased|picked up|add|added|put) /],
    ["gone", /^(?:finished|used up|ate up|ran out of|out of) /],
    ["wasted", /^(?:threw away|threw out|threw|throw away|throw out) /],
    ["removed", /^(?:removed?|deleted?) /],
    ["use", /^(?:used|ate|drank|cooked with) /]
  ];
  var HELP = "Try “I bought milk and 6 eggs”, “I finished the tomatoes”, “Search for cheese” or “What can I cook?”";

  var LABELS = "Always check the label: packaged food can contain gluten.";

  function verbOf(part) {
    var p = part.replace(LEAD, "");
    for (var i = 0; i < VERBS.length; i++) {
      var m = (p + " ").match(VERBS[i][1]);
      if (m) return { what: VERBS[i][0], rest: p.slice(m[0].length).trim() };
    }
    return null;
  }

  function number(word) { return word in NUMBERS ? NUMBERS[word] : parseFloat(word); }
  function list(names) { return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]; }

  // "2 bottles of milk in the freezer that expire in 5 days" -> { name, n, unit, days, place, all }
  function parseItem(s) {
    var o = {}, m;
    m = s.match(/\b(?:(?:that|which|it) )?(?:expir(?:es?|ing)|good for)(?: (?:in|on))? (?:(today)|(tomorrow)|(\S+) (day|week|month)s?)\b/);
    if (m) {
      var days = m[1] ? 0 : m[2] ? 1 : number(m[3]) * { day: 1, week: 7, month: 30 }[m[4]];
      if (days >= 0) o.days = days;
    }
    s = s.replace(/\b(?:(?:that|which|it) )?(?:expir(?:es?|ing)|good for)\b.*$/, "");
    if (/\bfreezer\b/.test(s)) o.place = "freezer"; else if (/\bfridge\b/.test(s)) o.place = "fridge";
    s = s.replace(/\b(?:to|in|into|from|on|at) (?:(?:my|the|our) )?(?:fridge|freezer|(?:shopping |grocery )?list|store|shop|supermarket)\b/g, " ")
      .replace(/\s+/g, " ").trim().replace(/(?: (?:please|today|yesterday|now|again|too|away|out))+$/, "");

    if (/^(?:all|the last|the rest|the whole|last)\b/.test(s)) o.all = true;
    s = s.replace(/^(?:(?:all|the|my|our|some|more|last|rest|whole|of) )+/, "").replace(/^a (?:bit|little|few)(?: of)? /, "");

    m = s.match(/^(?:(half a dozen|a dozen|a couple)|(\d+(?:\.\d+)?)|(half)(?: an?)?|([a-z]+)) ?(.*)$/);
    var rest = m && m[5];
    if (m && rest && (m[1] || m[2] || m[3] || m[4] in NUMBERS)) {
      o.n = m[1] ? { "half a dozen": 6, "a dozen": 12, "a couple": 2 }[m[1]] : m[2] ? parseFloat(m[2]) : m[3] ? 0.5 : NUMBERS[m[4]];
      s = rest;
      if (/^dozen /.test(s)) { o.n *= 12; s = s.slice(6); }
      m = s.match(/^(?:(ml|millilit(?:er|re)s?)|(l|lit(?:er|re)s?)|(g|gr|grams?)|(kg|kilos?|kilograms?))\b(?: of)? ?/);
      if (m) {
        o.unit = m[1] || m[2] ? "ml" : "g";
        o.n *= m[2] || m[4] ? 1000 : 1;
        s = s.slice(m[0].length);
      }
      s = s.replace(/^(?:bottle|carton|pack|package|packet|bag|box|can|jar|loaf|loave|bunch|container|cup|slice|piece|head|tub)(?:e?s)? of /, "");
    }
    o.name = s.replace(/^(?:(?:of|the|my|our) )+/, "").trim();
    return o;
  }

  // Adding, using and finishing products. One sentence can hold several: "I bought milk and finished the eggs".
  function change(parts) {
    var what = null, added = [], before = [], ids = [], shop = [], less = [], gone = [], notes = [];
    var counted = FW.app.getRemoved().map(function (r) { return r.id; });   // already in the monthly summary

    parts.forEach(function (part) {
      var v = verbOf(part);
      if (v) what = v.what;
      var p = parseItem(v ? v.rest : part.replace(LEAD, ""));
      if (!p.name) return;
      if (what === "shop" || what === "add") {
        if (p.name.length > 60 || (!FW.app.findProduct(p.name) && p.name.split(" ").length > 4)) { notes.push("I didn't catch “" + p.name + "”."); return; }
        if (what === "shop") { FW.shopping.add(p.name); shop.push(p.name); return; }
        // A plain count ("2 milk") means units, also for products usually measured in g or ml.
        var counted = p.unit || (p.n && p.n !== 1);
        var it = FW.app.addItem({ name: p.name, qty: counted ? p.n : undefined, unit: p.unit || (counted ? "units" : undefined), expiresInDays: p.days, place: p.place });
        ids.push(it.id);
        added.push(it.name + " (" + L.daysLabel(it.expiry).toLowerCase() + ")");
        return;
      }
      var have = FW.app.findItem(p.name);
      if (!have) { notes.push("There is no “" + p.name + "” in your fridge."); return; }
      var amount;
      if (!p.all && p.n && (p.unit || "units") === have.unit) amount = p.n;
      else if (!p.all && (what === "use" || p.unit)) {
        notes.push("How much " + have.name + " did you use? You have " + have.qty + " " + have.unit + ". You can also say “I finished the " + have.name.toLowerCase() + "”.");
        return;
      }
      var old = {}, k;
      for (k in have) old[k] = have[k];
      if (!before.some(function (b) { return b.id === old.id; })) before.push(old);
      var r = FW.app.useItem(have.name, amount, what === "wasted" || what === "removed" ? what : "used");
      if (r.removed) gone.push(r.removed); else less.push(r.updated + ": " + r.left + " " + r.unit + " left");
    });

    var said = [];
    if (added.length) said.push("Added " + list(added) + ".");
    if (gone.length) said.push("Removed " + list(gone) + ".");
    if (less.length) said.push(less.join(", ") + ".");
    if (added.length || before.length) FW.app.undoable("Fridge updated", ids, before.filter(function (b) { return ids.indexOf(b.id) === -1; }),
      FW.app.getRemoved().map(function (r) { return r.id; }).filter(function (id) { return counted.indexOf(id) === -1; }));
    if (shop.length) said.push("On your shopping list: " + list(shop) + ".");
    return said.concat(notes).join(" ") || HELP;
  }

  function mentioned(t) {
    return FW.PRODUCTS.map(function (p) { return p.name; }).concat(FW.app.getItems().map(function (it) { return it.name; }))
      .filter(function (n) {
        var w = n.toLowerCase().replace(/ \(.*/, "");
        return (" " + t + " ").indexOf(" " + w + " ") !== -1 || (/s$/.test(w) && (" " + t + " ").indexOf(" " + w.replace(/(?:oe)?s$/, function (e) { return e === "s" ? "" : "o"; }) + " ") !== -1);
      }).map(L.normalize).filter(function (n, i, all) { return all.indexOf(n) === i; });
  }

  // Turns a sentence into an action in the app, and returns the answer to show.
  function runText(text) {
    var t = String(text || "").toLowerCase().replace(/’/g, "'").replace(/[“”"!?]/g, "").replace(/(\d),(?=\d{3})/g, "$1")
      .replace(/(\d)(ml|l|gr?|kg)\b/g, "$1 $2").replace(/\s+/g, " ").trim().replace(/[.,]+$/, "");
    if (!t) return HELP;
    var parts = t.split(/\s*(?:[.,;](?!\d)|\band\b|\bplus\b|\bthen\b|&)\s*/).filter(Boolean);
    var verb = parts.length ? verbOf(parts[0]) : null, m;

    if (/\b(?:shopping|grocery) list\b/.test(t)) {
      if (!verb || (verb.what !== "shop" && verb.what !== "add")) {
        FW.app.openScreen("shop");
        return "Here is your shopping list.";
      }
      parts[0] = "buy " + verb.rest;
      verb = verbOf(parts[0]);
    }
    if (/\b(?:not|never|\w+n't)\b/.test(t) && (verb || /\b(?:buy|bought|get|add|finish|use|eat|drink|throw|remove|delete)\b/.test(t))) return "I didn't change anything. " + HELP;
    if (verb) return change(parts);

    if (/\b(?:expir\w*|go(?:ing)? (?:bad|off)|use (?:up )?(?:first|soon))\b/.test(t)) {
      var all = fridgeSummary();
      var soon = all.filter(function (i) { return i.status === "use soon"; }), old = all.filter(function (i) { return i.status === "expired"; });
      return (soon.length ? "Use soon: " + list(soon.map(function (i) { return i.name + " (" + i.expiry.toLowerCase() + ")"; })) + "." : "Nothing expires in the next " + L.SOON_DAYS + " days.") +
        (old.length ? " Already expired, safer to throw away: " + list(old.map(function (i) { return i.name; })) + "." : "");
    }

    m = t.match(/\b(?:recipe for|how (?:do i|do we|can i|can we|to) (?:make|cook)) (?:an? |the )?(.+)/);
    if (m) {
      var r = tools.get_recipe({ name: m[1] });
      if (r.error) return "I don't have a recipe for “" + m[1] + "”.";
      var diet = r.user_diet.map(function (d) {
        var fit = r.diets[d];
        return fit === "no" ? "Careful: this recipe isn't " + d + ". " : fit === "yes" ? "" : "To keep it " + d + ", leave out " + fit.replace("yes, without ", "") + ". ";
      }).join("");
      return r.name + ", " + r.minutes + " minutes. " + diet + (r.user_diet.indexOf("gluten-free") !== -1 ? LABELS + " " : "") + (r.missing.length ? "Missing: " + r.missing.join(", ") + ". " : "You have everything. ") +
        r.steps.map(function (s, i) { return (i + 1) + ". " + s; }).join(" ");
    }

    if (/\b(?:cook|make|eat|recipes?|breakfast|lunch|dinner|meals?|hungry|vegetarian|veggie|vegan|gluten)\b/.test(t)) {
      m = t.match(/(\S+) min/);
      var res = tools.suggest_recipes({ vegan: /\bvegan\b/.test(t), gluten_free: /\bgluten\b/.test(t), max_minutes: m ? number(m[1]) || 0 : 0, vegetarian: /\b(?:vegetarian|veggie)\b/.test(t), ready_only: /\bready\b|\bmissing\b/.test(t), using: mentioned(t) });
      var found = res.recipes.slice(0, 3);
      if (!found.length) return "I didn't find a recipe like that for what's in your fridge.";
      return "You could make " + list(found.map(function (f) { return f.name + " (" + f.minutes + " min" + (f.missing.length ? ", missing " + f.missing.join(", ") : "") + (f.leave_out.length ? ", leave out " + f.leave_out.join(", ") : "") + ")"; })) + "." +
        (res.diet.indexOf("gluten-free") !== -1 ? " " + LABELS : "") + " The steps are on the Cook screen.";
    }

    if (/\bbuy\b/.test(t)) { FW.app.openScreen("shop"); return "Here is your shopping list."; }
    if (/^(?:what|show|list)\b.*\b(?:fridge|freezer|have)\b/.test(t)) {
      var items = fridgeSummary();
      return items.length ? "You have " + list(items.map(function (i) { return i.name; }).filter(function (n, i, all) { return all.indexOf(n) === i; })) + "." : "Your fridge is empty.";
    }

    m = t.replace(LEAD, "").match(/^(?:search(?: for)?|find|look for|show(?: me)?|where(?:'s| is| are)|do (?:i|we) have(?: any)?|(?:is|are) there(?: any)?|how (?:much|many)) (.+)/);
    var term = m ? parseItem(m[1].replace(/ (?:(?:do|have) (?:i|we)(?: have| got)?|(?:is|are) (?:there|left)|left)\b.*$/, "")).name : mentioned(t).length ? parseItem(t.replace(LEAD, "")).name : "";
    if (!term) return "I heard “" + text + "”, but I don't know what to do with it. " + HELP;
    var hit = FW.app.findItem(term);
    if (hit && hit.name.toLowerCase().indexOf(term) === -1) term = hit.name;   // "egg" said, "Eggs" saved, and aliases
    FW.app.search(term);
    return "Searching your fridge for “" + term + "”.";
  }

  // Typed question (used by the example chips): same conversation, no microphone needed to speak it.
  function sendText(text) {
    if (mode === "browser") { stopListening(); answer(text); return true; }
    if (!dc || dc.readyState !== "open") return false;
    emit({ kind: "user", text: text });
    send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: text }] } });
    send({ type: "response.create" });
    setState("thinking", "Thinking…");
    return true;
  }

  function stop() {
    if (mode === "browser") { stopListening(); if (state !== "error") setState("idle", IDLE_TEXT); return; }
    try { if (dc) dc.close(); } catch (e) {}
    try { if (pc) pc.close(); } catch (e) {}
    if (mic) mic.getTracks().forEach(function (t) { t.stop(); });
    if (audioEl) audioEl.srcObject = null;
    pc = dc = mic = audioEl = null;
    if (state !== "error") setState("idle", "Tap start and talk to me");
  }

  // Picks the mode. Without an OpenAI key, a server or WebRTC, the browser's speech recognition is used.
  function checkAvailable() {
    if (pc || rec) return Promise.resolve({ ok: true, mode: mode, text: "" });
    var realtime = location.protocol === "file:" || !navigator.mediaDevices || !window.RTCPeerConnection
      ? Promise.resolve(false)
      : fetch("/health").then(function (r) { return r.json(); }).then(function (j) { return !!j.voice; }).catch(function () { return false; });
    return realtime.then(function (yes) {
      mode = yes ? "realtime" : "browser";
      state = "idle";
      if (yes) return { ok: true, mode: mode, text: "Tap start and talk to me" };
      return Recognition ? { ok: true, mode: mode, text: IDLE_TEXT }
                         : { ok: false, mode: mode, text: NO_SPEECH_TEXT };
    });
  }

  return {
    start: start, stop: stop, finish: finish, sendText: sendText, checkAvailable: checkAvailable,
    isActive: function () { return !!pc || !!rec; },
    mode: function () { return mode; },
    on: function (fn) { listeners.push(fn); },
    tools: tools, runText: runText   // exposed for testing
  };
})();
