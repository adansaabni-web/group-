/* FridgeWise written AI assistant: the chat window opened by "Ask the AI assistant".
   Two ways to answer, chosen by check():
   "ai":    signed in, and the server has an OpenAI key (/health says voice: true). POST /api/chat (backend/chat.mjs)
            returns a text or tool calls. The tools run here, on the fridge data.
   "basic": otherwise. FW.voice.runText() understands short sentences. Free, no server needed.
   The conversation is kept in memory only, until the page is closed. */

(function () {
  var I = FW.i18n, t = I.t;
  var MAX_STEPS = 6;      // requests for one message
  var MAX_HISTORY = 40;   // the server takes up to 60, and one message adds more

  var $ = function (sel) { return document.querySelector(sel); };
  var dialog = $("#chat-dialog"), log = $("#chat-log"), input = $("#chat-input"), status = $("#chat-status");
  var history = [];       // what the model sees
  var mode = "basic", busy = false;
  var round = 0;          // goes up on reset(), so an answer to an earlier conversation is ignored

  var TOOLS = Object.assign({}, FW.voice.tools, {
    add_to_shopping_list: function (a) {
      var name = String(a.name || "").trim();
      if (!name) return { error: "Missing product name." };
      FW.shopping.add(name.slice(0, 60));
      return { on_shopping_list: name };
    }
  });

  function bubble(who, text) {
    var b = document.createElement("div"), label = document.createElement("span"), body = document.createElement("span");
    b.className = "bubble " + who;
    label.className = "sr-only";
    label.textContent = who === "tool" ? "" : t(who === "user" ? "chat.you" : "chat.assistant") + " ";
    body.dir = "auto";
    body.textContent = text;
    b.appendChild(label); b.appendChild(body);
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
    $("#chat-examples").hidden = true;
  }

  function setBusy(on) {
    busy = on;
    status.textContent = on ? t("chat.thinking") : "";
    $("#chat-send").setAttribute("aria-disabled", on);
  }

  /* ---------- AI ---------- */
  function ask() {
    return fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, lang: I.lang(), today: FW.logic.todayISO() }) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (r.ok) return d;
          var e = new Error(d.error || "server");
          e.status = r.status;
          throw e;
        });
      });
  }

  function runTool(c) {
    var args = {}, result;
    try { args = JSON.parse(c.arguments) || {}; } catch (e) {}
    try { result = Object.prototype.hasOwnProperty.call(TOOLS, c.name) ? TOOLS[c.name](args) : { error: "Unknown tool " + c.name }; }
    catch (e) { result = { error: String(e && e.message || e) }; }
    bubble("tool", "🔧 " + t((c.name === "add_to_shopping_list" ? "chat.tool." : "voice.tool.") + c.name, { name: args.name || t("voice.tool.product") }));
    history.push({ type: "function_call", call_id: c.call_id, name: c.name, arguments: c.arguments });
    history.push({ type: "function_call_output", call_id: c.call_id, output: JSON.stringify(result) });
  }

  function trim() {       // whole turns only: a tool result without its call is refused
    while (history.length > MAX_HISTORY) {
      history.shift();
      while (history.length && history[0].role !== "user") history.shift();
    }
  }

  // One Undo for everything this message changed in the fridge
  function offerUndo(before) {
    var now = FW.app.getItems(), old = {};
    before.forEach(function (b) { old[b.id] = b; });
    var added = now.filter(function (i) { return !old[i.id]; }).map(function (i) { return i.id; });
    var changed = before.filter(function (b) {
      return !now.some(function (i) { return i.id === b.id && Number(i.qty) === Number(b.qty); });
    });
    if (added.length || changed.length) FW.app.undoable(t("say.updated"), added, changed);
  }

  function sendAI(text) {
    var mine = round, start, before = FW.app.getItems().map(function (i) { return Object.assign({}, i); });
    trim();
    start = history.length;
    history.push({ role: "user", content: text });
    setBusy(true);

    function step(n) {
      return ask().then(function (d) {
        if (mine !== round) return;
        if (d.text) { history.push({ role: "assistant", content: d.text }); bubble("assistant", d.text); }
        if (!d.calls || !d.calls.length) { if (!d.text) throw new Error("empty"); return; }
        if (n >= MAX_STEPS) throw new Error("steps");
        d.calls.forEach(runTool);
        return step(n + 1);
      });
    }
    return step(1).catch(function (e) {
      if (mine !== round) return;
      history.length = start;      // a broken turn isn't sent again
      if (e.status === 503) { mode = "basic"; showMode(); return basic(text); }
      bubble("assistant", t(e.status === 401 ? "chat.signIn" : e.status === 429 ? "chat.limit" : "chat.failed"));
    }).then(function () {
      if (mine !== round) return;
      setBusy(false);
      offerUndo(before);
    });
  }

  /* ---------- basic ---------- */
  function basic(text) {
    var reply;
    try { reply = FW.voice.runText(text); } catch (e) { reply = t("chat.failed"); }
    bubble("assistant", reply);
  }

  function send(text) {
    text = text.trim();
    if (!text || busy) return false;
    bubble("user", text);
    if (mode === "ai") sendAI(text); else basic(text);
    return true;
  }

  function showMode() { $("#chat-note").textContent = t(mode === "ai" ? "chat.noteAI" : "chat.noteBasic"); }

  function check() {
    if (location.protocol === "file:") return Promise.resolve();
    return fetch("/health").then(function (r) { return r.json(); })
      .then(function (h) { mode = h.voice && h.accounts ? "ai" : "basic"; })
      .catch(function () { mode = "basic"; }).then(showMode);
  }

  function reset() {
    round++;
    history = [];
    log.innerHTML = "";
    input.value = "";
    $("#chat-examples").hidden = false;
    setBusy(false);
    if (dialog.open) dialog.close();
  }

  $("#chat-open").addEventListener("click", function () {
    showMode();
    FW.app.ui.openSheet(dialog);
    log.scrollTop = log.scrollHeight;
    input.focus();
    if (!busy) check();
  });
  $("#chat-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (send(input.value)) input.value = "";
    if (dialog.open) input.focus();
  });
  $("#chat-examples").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (b && send(b.textContent)) input.focus();   // the examples are hidden now
  });
  $("#chat-close").addEventListener("click", function () { dialog.close(); });
  dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });
  FW.app.ui.bindSheetClose(dialog);
  I.onChange(showMode);

  FW.chat = { reset: reset };
})();
