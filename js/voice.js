/* FridgeWise voice assistant. Two ways to work, chosen by checkAvailable():
   "realtime": when the server has an OpenAI key (/health says voice: true). A spoken conversation.
   "browser":  otherwise. The browser's own Web Speech API turns one sentence into text, and
               runText() below turns the text into an action. Free, no server needed.
   Both speak the language chosen in the settings (js/i18n.js).

   Realtime: OpenAI Realtime API over WebRTC (speech-to-speech).
   Flow: ask our local server for a short-lived key (POST /token) -> WebRTC offer to
   https://api.openai.com/v1/realtime/calls -> tools run here in the browser on the fridge data.
   Docs: https://developers.openai.com/api/docs/guides/voice-agents */

window.FW = window.FW || {};

FW.voice = (function () {
  var L = FW.logic, I = FW.i18n, t = I.t;
  var pc = null, dc = null, mic = null, audioEl = null;
  var state = "idle";            // idle | connecting | listening | thinking | speaking | error
  var listeners = [];
  var handledCalls = {};
  var attempt = 0;               // goes up on every start and stop, so a cancelled connection can tell
  var mode = "realtime";         // realtime | browser
  var rec = null;                // the browser's speech recognition, while it listens

  // The model gets its instructions in English and answers in the app's language.
  function instructions() { return [
    "You are FridgeWise, a friendly kitchen helper for students who cook for themselves.",
    "You help the user decide what to cook from what is already in their fridge, and keep the fridge list up to date.",
    "Always speak " + I.englishName() + ", unless the user asks for another language. Keep answers short and natural for speech: 1-3 sentences, no lists longer than 3 items, no markdown.",
    "Use the tools for any fact about the fridge or recipes. Never invent items or recipes.",
    "Prefer recipes that use food expiring soon, and mention that it's a good way to use it up.",
    "Never suggest using food that has already expired; if asked, say it's safer to throw it away.",
    "When the user says they bought something, call add_item once per product. If they don't say the expiry, use the default.",
    "When the user says they used, ate, finished or threw away something, call use_item.",
    "The user's saved diet is always applied to suggestions. If a recipe has leave_out, always say what to leave out.",
    "Never say a recipe is vegan or gluten-free unless the tools say so, and remind people avoiding gluten to check labels.",
    "Product and recipe names in tool results may be in English or Hebrew. Say them in " + I.englishName() + ", but pass product names to use_item exactly as get_fridge gives them.",
    "After changing the fridge, confirm briefly what you did."
  ].join(" "); }

  function toolList() { return [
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
        name: { type: "string", description: "Recipe name, as suggest_recipes gives it." }
      }, required: ["name"] } },
    { type: "function", name: "add_item",
      description: "Add a product the user bought to the fridge.",
      parameters: { type: "object", properties: {
        name: { type: "string", description: "Product name in " + I.englishName() + ", e.g. " + ["Milk", "Eggs", "Cottage cheese"].map(function (p) { return "'" + I.product(p) + "'"; }).join(", ") + "." },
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
  ]; }

  /* ---------- tools (run locally on the fridge data) ---------- */
  function fridgeSummary() {
    return FW.app.getItems().map(function (it) {
      return { name: it.name, quantity: it.qty, unit: it.unit, storage_place: L.placeOf(it),
        days_left: L.daysLeft(it.expiry), expiry: L.daysLabel(it.expiry),
        status: L.daysLeft(it.expiry) < 0 ? "expired" : L.status(it.expiry) === "green" ? "fresh" : "use soon" };
    }).sort(function (a, b) { return a.days_left - b.days_left; });
  }

  function findRecipe(name) {
    var q = I.fold(name);
    var best = null;
    if (!q) return null;
    // Each recipe has its English name and its name in the app's language
    function named(r, test) { return [r.name, I.recipe(r).name].some(function (n) { return test(I.fold(n)); }); }
    FW.RECIPES.forEach(function (r) {
      if (!best && named(r, function (n) { return n === q || n.indexOf(q) !== -1 || q.indexOf(n) !== -1; })) best = r;
    });
    if (!best) {
      // Hebrew words are shorter
      var words = q.split(/\s+/).filter(function (w) { return w.length > (/[א-ת]/.test(w) ? 2 : 3); });
      FW.RECIPES.forEach(function (r) {
        if (!best && named(r, function (n) { return words.some(function (w) { return n.indexOf(w) !== -1; }); })) best = r;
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
        if (a.without && a.without.some(function (n) { return r.recipe.ingredients.some(function (i) { return i.n === n; }); })) return false;
        return true;
      }).slice(0, 5);
      return { diet: diets, recipes: list.map(function (r) {
        return { name: I.recipe(r.recipe).name, minutes: r.recipe.minutes, match_percent: Math.round(r.ratio * 100),
          missing: r.missing.filter(function (m) { return !m.opt; }).map(function (m) { return I.ingredient(m.name); }),
          leave_out: r.skip.map(I.ingredient), uses_soon_expiring: r.urgent };
      }) };
    },
    get_recipe: function (a) {
      var r = findRecipe(a.name);
      if (!r) return { error: "No recipe called '" + a.name + "'." };
      var scored = L.scoreRecipes(FW.app.getItems()).filter(function (s) { return s.recipe.id === r.id; })[0];
      var diets = {};
      FW.DIETS.forEach(function (d) {
        var skip = L.dietFit(r, d.id);
        diets[d.id] = !skip ? "no" : skip.length ? "yes, without " + skip.map(I.ingredient).join(", ") : "yes";
      });
      var text = I.recipe(r);
      return { name: text.name, minutes: r.minutes, servings: r.servings, diets: diets,
        amounts: r.ingredients.map(function (i) { return I.ingredient(i.n) + ": " + L.amountText(r, i.n, r.servings); }),
        user_diet: FW.app.getDiet(),
        have: scored ? scored.have.map(function (h) { return I.ingredient(h.name); }) : [],
        missing: scored ? scored.missing.map(function (m) { return m.opt ? t("say.optional", { name: I.ingredient(m.name) }) : I.ingredient(m.name); })
                        : r.ingredients.map(function (i) { return I.ingredient(i.n); }),
        steps: text.steps };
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
    if (err && err.name === "NotAllowedError") return t("voice.blocked");
    if (err && err.name === "NotFoundError") return t("voice.noMic");
    return (err && err.message) || t("voice.wrong");
  }

  function start() {
    if (mode === "browser") { listen(); return Promise.resolve(); }
    if (pc || state === "connecting") return Promise.resolve();
    handledCalls = {};
    var mine = ++attempt;
    // Connecting takes a few steps. After stop() (the window was closed) the next step must not run.
    function still(value) { if (mine !== attempt) throw new Error("cancelled"); return value; }
    setState("connecting", t("voice.connecting"));

    return fetch("/token", { method: "POST" })
      .then(still).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (!res.ok || !j.value) throw new Error(t([401, 429, 503].indexOf(res.status) !== -1 ? "voice.server" + res.status : "voice.server"));
          return j.value;
        });
      })
      .then(still).then(function (key) {
        return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
          if (mine !== attempt) stream.getTracks().forEach(function (track) { track.stop(); });   // allowed too late
          still();
          mic = stream;
          pc = new RTCPeerConnection();
          audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          pc.ontrack = function (e) { audioEl.srcObject = e.streams[0]; };
          pc.addTrack(stream.getTracks()[0]);
          pc.onconnectionstatechange = function () {
            if (pc && (pc.connectionState === "failed" || pc.connectionState === "disconnected")) {
              stop(); setState("error", t("voice.dropped"));
            }
          };
          dc = pc.createDataChannel("oai-events");
          dc.onopen = onOpen;
          dc.onmessage = function (m) { try { onEvent(JSON.parse(m.data)); } catch (e) {} };
          return pc.createOffer();
        }).then(still).then(function (offer) {
          return pc.setLocalDescription(offer).then(still).then(function () {
            return fetch("https://api.openai.com/v1/realtime/calls", {
              method: "POST", body: offer.sdp,
              headers: { Authorization: "Bearer " + key, "Content-Type": "application/sdp" }
            });
          });
        }).then(still).then(function (res) {
          if (!res.ok) throw new Error(t("voice.refused", { code: res.status }));
          return res.text();
        }).then(still).then(function (sdp) {
          return pc.setRemoteDescription({ type: "answer", sdp: sdp });
        });
      })
      .catch(function (err) {
        if (mine !== attempt) return;
        stop();
        setState("error", errorText(err));
      });
  }

  function onOpen() {
    var items = FW.app.getItems();
    send({ type: "session.update", session: {
      type: "realtime",
      instructions: instructions() + " Today is " + new Date().toDateString() + ". The fridge has " + items.length + " products.",
      tools: toolList(),
      tool_choice: "auto",
      audio: { input: { transcription: { model: "gpt-4o-transcribe", language: I.lang() } } }
    } });
    send({ type: "response.create", response: {
      instructions: "Greet the user in one short sentence. If something in the fridge expires within 3 days (check with get_fridge), mention it and offer a recipe idea."
    } });
    setState("listening", t("voice.listeningAsk"));
  }

  function onEvent(e) {
    switch (e.type) {
      case "input_audio_buffer.speech_started":
        setState("listening", t("voice.listening"));
        break;
      case "input_audio_buffer.speech_stopped":
        setState("thinking", t("voice.thinking"));
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (e.transcript && e.transcript.trim()) emit({ kind: "user", text: e.transcript.trim() });
        break;
      case "response.output_audio_transcript.delta":
        emit({ kind: "assistant-delta", id: e.response_id || e.item_id, text: e.delta });
        if (state !== "speaking") setState("speaking", t("voice.speaking"));
        break;
      case "response.output_audio_transcript.done":
        emit({ kind: "assistant-done", id: e.response_id || e.item_id, text: e.transcript });
        break;
      case "output_audio_buffer.stopped":
        setState("listening", t("voice.listening"));
        break;
      case "response.done":
        handleToolCalls(e.response);
        break;
      case "error":
        emit({ kind: "error", text: (e.error && e.error.message) || t("voice.wrong") });
        break;
    }
  }

  function handleToolCalls(response) {
    var calls = ((response && response.output) || []).filter(function (o) {
      return o.type === "function_call" && !handledCalls[o.call_id];
    });
    if (!calls.length) {
      if (state === "thinking") setState("listening", t("voice.listening"));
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
  var SPEECH_ERRORS = {
    "not-allowed": "voice.blocked", "service-not-allowed": "voice.notAllowed",
    "audio-capture": "voice.noMic", "network": "voice.network"
  };

  function listen() {
    if (rec || !Recognition) return;
    var r = new Recognition(), done = false;   // done: this recording already gave a text or an error
    r.lang = I.speech();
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
      setState("error", t(SPEECH_ERRORS[e.error] || "voice.failed"));
    };
    r.onend = function () {
      if (rec !== r) return;
      rec = null;
      setState("idle", t("voice.silence"));
    };
    rec = r;
    try { r.start(); }
    catch (e) { rec = null; setState("error", t("voice.failed")); return; }
    setState("listening", t("voice.listening"));
  }

  function stopListening() {
    var r = rec;
    rec = null;                                // its late events are ignored
    if (r) try { r.abort(); } catch (e) {}
  }

  // The main button while active: in browser mode, use what was said so far.
  function finish() {
    if (mode === "browser" && rec) { setState("thinking", t("voice.thinking")); try { rec.stop(); } catch (e) {} }
    else stop();
  }

  function answer(text) {
    emit({ kind: "user", text: text });
    var reply;
    try { reply = runText(text); } catch (e) { reply = t("voice.wrongType"); }
    emit({ kind: "assistant-done", text: reply });
    setState("idle", t(Recognition ? "voice.idle" : "voice.unsupported"));
  }

  /* ---------- browser mode: text to action ---------- */
  // Understanding a sentence depends on the language: js/voice-en.js and js/voice-he.js. Doing it and answering is here.
  function language(text) {
    var own = FW.VOICE_LANGS[I.lang()];
    // Hebrew chosen, but the sentence has no Hebrew letters: read it as English
    return own && !(I.lang() === "he" && !/[א-ת]/.test(text)) ? own : FW.VOICE_LANGS.en;
  }

  // Adding, using and finishing products. One sentence can hold several: "I bought milk and finished the eggs".
  function change(parts) {
    var added = [], before = [], ids = [], shop = [], less = [], gone = [], notes = [];

    parts.forEach(function (p) {
      var what = p.what;
      if (!p.name) return;
      if (what === "shop" || what === "add") {
        if (p.name.length > 60 || (!FW.app.findProduct(p.name) && p.name.split(" ").length > 4)) { notes.push(t("say.notCaught", { name: p.name })); return; }
        if (what === "shop") { FW.shopping.add(p.name); shop.push(p.name); return; }
        // A plain count ("2 milk") means units, also for products usually measured in g or ml.
        var counted = p.unit || (p.n && p.n !== 1);
        var it = FW.app.addItem({ name: p.name, qty: counted ? p.n : undefined, unit: p.unit || (counted ? "units" : undefined), expiresInDays: p.days, place: p.place });
        ids.push(it.id);
        added.push(it.name + " (" + L.daysLabel(it.expiry).toLowerCase() + ")");
        return;
      }
      var have = FW.app.findItem(p.name);
      if (!have) { notes.push(t("say.notInFridge", { name: p.name })); return; }
      var amount;
      if (!p.all && p.n && (p.unit || "units") === have.unit) amount = p.n;
      else if (!p.all && (what === "use" || p.unit)) {
        notes.push(t("say.howMuch", { name: have.name, qty: FW.app.fmtQty(have), lower: have.name.toLowerCase() }));
        return;
      }
      var old = {}, k;
      for (k in have) old[k] = have[k];
      if (!before.some(function (b) { return b.id === old.id; })) before.push(old);
      var r = FW.app.useItem(have.name, amount, what === "wasted" || what === "removed" ? what : "used");
      if (r.removed) gone.push(r.removed); else less.push(t("say.left", { name: r.updated, qty: FW.app.fmtQty({ qty: r.left, unit: r.unit }) }));
    });

    var said = [];
    if (added.length) said.push(t("say.added", { items: I.list(added) }));
    if (gone.length) said.push(t("say.removed", { items: I.list(gone) }));
    if (less.length) said.push(less.join(", ") + ".");
    if (added.length || before.length) FW.app.undoable(t("say.updated"), ids, before.filter(function (b) { return ids.indexOf(b.id) === -1; }));
    if (shop.length) said.push(t("say.onList", { items: I.list(shop) }));
    return said.concat(notes).join(" ") || t("say.help");
  }

  // The known products named in a text, as ingredient names. Longer names first, so "cream cheese" isn't also "cream".
  function mentionedIn(speech) {
    return function (text) {
      var names = FW.PRODUCTS.map(function (p) { return p.name; })
        .concat(FW.PRODUCTS.map(function (p) { return I.product(p.name); }), speech.names || [], FW.app.getItems().map(function (it) { return it.name; }));
      return names.sort(function (a, b) { return b.length - a.length; }).filter(function (n) {
        var found = speech.pattern(n).test(text);
        if (found) text = text.replace(speech.pattern(n), "$1|");
        return found;
      }).map(L.normalize).filter(function (n, i, all) { return all.indexOf(n) === i; });
    };
  }

  function sentences(list) { return list.filter(Boolean).join(" "); }
  function names(items) { return I.list(items.map(function (i) { return i.name; })); }

  // Turns a sentence into an action in the app, and returns the answer to show.
  function runText(text) {
    var speech = language(text), a = speech.understand(text, mentionedIn(speech));

    if (a.do === "help") return t("say.help");
    if (a.do === "none") return sentences([t("say.noChange"), t("say.help")]);
    if (a.do === "change") return change(a.parts);
    if (a.do === "list") { FW.app.openScreen("shop"); return t("say.list"); }

    if (a.do === "expiring") {
      var all = fridgeSummary();
      var soon = all.filter(function (i) { return i.status === "use soon"; }), old = all.filter(function (i) { return i.status === "expired"; });
      return sentences([
        soon.length ? t("say.soon", { items: I.list(soon.map(function (i) { return i.name + " (" + i.expiry.toLowerCase() + ")"; })) }) : t("say.noSoon", { n: L.SOON_DAYS }),
        old.length && t("say.expired", { items: names(old) })
      ]);
    }

    if (a.do === "recipe") {
      var recipe = findRecipe(a.name);
      if (!recipe) return t("say.noRecipe", { name: a.name });
      var r = tools.get_recipe({ name: a.name }), diets = FW.app.getDiet();
      return sentences([t("say.recipe", { name: r.name, n: r.minutes })].concat(
        diets.map(function (d) {
          var skip = L.dietFit(recipe, d), diet = t("diet." + d).toLowerCase();
          return !skip ? t("say.notDiet", { diet: diet }) : skip.length ? t("say.keepDiet", { diet: diet, items: I.commas(skip.map(I.ingredient)) }) : "";
        }),
        diets.indexOf("gluten-free") !== -1 ? t("diet.hint") : "",
        r.missing.length ? t("say.missing", { items: I.commas(r.missing) }) : t("say.haveAll"),
        r.steps.map(function (s, i) { return (i + 1) + ". " + s; })
      ));
    }

    if (a.do === "suggest") {
      var res = tools.suggest_recipes(a), found = res.recipes.slice(0, 3);
      if (!found.length) return t("say.noMatch");
      return sentences([
        t("say.couldMake", { items: I.list(found.map(function (f) {
          return f.name + " (" + [t("recipe.minutes", { n: f.minutes }), f.missing.length && t("say.missingShort", { items: f.missing.join(", ") }),
            f.leave_out.length && t("say.leaveOut", { items: f.leave_out.join(", ") })].filter(Boolean).join(", ") + ")";
        })) }),
        res.diet.indexOf("gluten-free") !== -1 && t("diet.hint"),
        t("say.steps")
      ]);
    }

    if (a.do === "fridge") {
      var items = fridgeSummary().filter(function (i, n, all) { return all.map(function (x) { return x.name; }).indexOf(i.name) === n; });
      return items.length ? t("say.have", { items: names(items) }) : t("say.empty");
    }

    if (a.do === "search") {
      var term = a.name, hit = FW.app.findItem(term);
      if (hit && hit.name.toLowerCase().indexOf(term) === -1) term = hit.name;   // "egg" said, "Eggs" saved, and aliases
      FW.app.search(term);
      return t("say.searching", { name: term });
    }
    return sentences([t("say.unknown", { text: text }), t("say.help")]);
  }

  // Typed question (used by the example chips): same conversation, no microphone needed to speak it.
  function sendText(text) {
    if (mode === "browser") { stopListening(); answer(text); return true; }
    if (!dc || dc.readyState !== "open") return false;
    emit({ kind: "user", text: text });
    send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: text }] } });
    send({ type: "response.create" });
    setState("thinking", t("voice.thinking"));
    return true;
  }

  function stop() {
    attempt++;
    if (mode === "browser") { stopListening(); if (state !== "error") setState("idle", t("voice.idle")); return; }
    try { if (dc) dc.close(); } catch (e) {}
    try { if (pc) pc.close(); } catch (e) {}
    if (mic) mic.getTracks().forEach(function (t) { t.stop(); });
    if (audioEl) audioEl.srcObject = null;
    pc = dc = mic = audioEl = null;
    if (state !== "error") setState("idle", t("voice.ready"));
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
      if (yes) return { ok: true, mode: mode, text: t("voice.ready") };
      return Recognition ? { ok: true, mode: mode, text: t("voice.idle") }
                         : { ok: false, mode: mode, text: t("voice.unsupported") };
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
