/* Sign in with a username and password, and keep each user's data on the server.
   Only used when the server has accounts (backend/). Opened as a file, or from a server
   without accounts, the app works as before with data on this device only.

   localStorage stays the working copy. "fridgewise.account" remembers whose copy it is:
   { user, version, stay, base }, where base is the copy the server last confirmed. */

(function () {
  var KEY = "fridgewise.account", FRIDGE = "fridgewise.v1", SHOP = "fridgewise.shopping.v1";
  var root = document.documentElement;
  var $ = function (sel) { return document.querySelector(sel); };
  var mode = "login", busy = false, timer = null, pushing = null, on = false;

  if (location.protocol === "file:") return;

  /* ---------- This device ---------- */
  function read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function write(key, value) {
    try {
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }
  function local() { return { fridge: read(FRIDGE), shop: read(SHOP) }; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function isDirty() { var m = read(KEY); return !!m && !same(local(), m.base); }

  function show(data) {
    write(FRIDGE, data.fridge);
    write(SHOP, data.shop);
    FW.app.reload();
    FW.shopping.reload();
  }
  function forget() { write(KEY, null); show({ fridge: null, shop: null }); }

  /* ---------- Merging, when another device saved first ---------- */
  // Products changed here since the last sync win; everything else comes from the server.
  function mergeList(base, mine, theirs) {
    function index(list) { var o = Object.create(null); (list || []).forEach(function (it) { o[it.id] = it; }); return o; }
    var b = index(base), m = index(mine), t = index(theirs), out = [];
    (theirs || []).concat((mine || []).filter(function (it) { return !t[it.id]; })).forEach(function (it) {
      var pick = same(m[it.id], b[it.id]) ? t[it.id] : m[it.id];
      if (pick) out.push(pick);
    });
    return out;
  }
  function merge(base, mine, theirs) {
    base = base || {};
    var bf = base.fridge || {}, mf = mine.fridge || {}, tf = theirs.fridge || {};
    var fridge = Object.assign({}, tf, mf);
    fridge.items = mergeList(bf.items, mf.items, tf.items);
    fridge.cooking = same(mf.cooking, bf.cooking) || !base.fridge ? tf.cooking || mf.cooking : mf.cooking;
    fridge.removed = mergeList(bf.removed, mf.removed, tf.removed);
    fridge.boosts = mergeList(bf.boosts, mf.boosts, tf.boosts);
    fridge.diet = same(mf.diet, bf.diet) ? tf.diet : mf.diet;
    return { fridge: fridge, shop: mergeList(base.shop, mine.shop, theirs.shop) };
  }

  /* ---------- Server ---------- */
  function call(method, path, body) {
    var stop = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (stop) stop.abort(); }, 15000);
    return fetch(path, {
      method: method, cache: "no-store", signal: stop ? stop.signal : undefined,
      headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (j) { clearTimeout(t); return { status: res.status, data: j }; });
    }, function () { clearTimeout(t); return { status: 0, data: null }; });
  }

  // Resolves to true when everything on this device is saved on the server
  function push() {
    clearTimeout(timer);
    if (pushing) return pushing.then(function (ok) { return ok && isDirty() ? push() : ok; });
    if (!isDirty()) return Promise.resolve(true);
    var m = read(KEY), sent = local();
    pushing = call("POST", "/api/state", { user: m.user, version: m.version, data: sent }).then(function (r) {
      pushing = null;
      var now = read(KEY);
      if (!now || now.user !== m.user) return false;
      if (r.status === 200) {
        now.version = r.data.version; now.base = sent;
        write(KEY, now);
        return isDirty() ? push() : true;
      }
      if (r.status === 409) { take(now, r.data, local()); return push(); }
      if (r.status === 401) { lock("Please sign in again. Your last changes are kept on this device."); return false; }
      timer = setTimeout(push, 20000);
      return false;
    });
    return pushing;
  }

  // Show the server's data, plus anything changed on this device that it doesn't have yet
  function take(m, server, mine) {
    var changed = !same(mine, m.base);
    var next = changed ? merge(m.base, mine, server.data) : { fridge: server.data.fridge || null, shop: server.data.shop || null };
    show(next);
    m.version = server.version;
    m.base = changed ? { fridge: server.data.fridge || null, shop: server.data.shop || null } : local();
    write(KEY, m);
  }

  function pull() {
    if (!on || pushing) return;
    if (isDirty()) return push();
    call("GET", "/api/state").then(function (r) {
      var m = read(KEY);
      if (r.status === 401) return lock("Please sign in again.");
      if (r.status !== 200 || !m || pushing) return;
      if (r.data.user !== m.user) return location.reload();
      if (r.data.version !== m.version) take(m, r.data, local());
    });
  }

  function open(server, stay) {
    var m = read(KEY), mine = local();
    if (m && m.user !== server.user) { mine = { fridge: null, shop: null }; m = null; }   // someone else's copy
    if (!m) m = { user: server.user, version: 0, base: { fridge: null, shop: null } };
    if (stay !== undefined) m.stay = stay;
    take(m, server, mine);
    on = true;
    unlock();
    $("#account-btn").hidden = false;
    $("#account-name").textContent = server.user;
    root.classList.add("signed-in");
    push();
  }

  /* ---------- Sign-in screen ---------- */
  var TEXT = {
    login: { title: "Welcome back", sub: "Sign in to open your fridge.", go: "Sign in", pass: "Password" },
    signup: { title: "Create your account", sub: "Your fridge is saved to your account, so you can open it on any device.", go: "Create account", pass: "Password (at least 8 characters)" },
    reset: { title: "Choose a new password", sub: "Use the recovery code you got when you created your account.", go: "Save new password", pass: "New password (at least 8 characters)" }
  };
  var ERRORS = {
    wrong: "The username or password is wrong.", user_taken: "This username is taken. Try another one.",
    bad_user: "The username needs 3 to 40 characters.", bad_pass: "The password needs at least 8 characters."
  };

  function setMode(next) {
    mode = next;
    var t = TEXT[mode];
    $("#auth-title").textContent = t.title;
    $("#auth-sub").textContent = t.sub;
    $("#auth-go").textContent = t.go;
    $("#auth-pass-label").textContent = t.pass;
    $("#auth-code-field").hidden = mode !== "reset";
    $("#auth-code").required = mode === "reset";
    $("#auth-pass").autocomplete = mode === "login" ? "current-password" : "new-password";
    $("#auth-pass").value = "";
    $("#auth-switch").textContent = mode === "login" ? "New here? Create an account" : "I already have an account";
    $("#auth-forgot").hidden = mode !== "login";
    say("");
  }
  function say(text) { $("#auth-error").textContent = text; }
  function panel(id) {
    ["auth-form", "auth-saved", "auth-offline"].forEach(function (p) { $("#" + p).hidden = p !== id; });
    root.classList.remove("auth-wait");
    root.classList.add("auth-locked");
    $("#auth").hidden = false;
  }
  function lock(message) {
    on = false;
    clearTimeout(timer);
    Array.prototype.forEach.call(document.querySelectorAll("dialog[open]"), function (d) { d.close(); });
    panel("auth-form");
    setMode("login");
    say(message || "");
    var m = read(KEY);
    $("#auth-user").value = m ? m.user : "";
    $(m ? "#auth-pass" : "#auth-user").focus();
  }
  function unlock() {
    root.classList.remove("auth-wait", "auth-locked");
    $("#auth").hidden = true;
  }

  function submit(e) {
    e.preventDefault();
    if (busy) return;
    var stay = $("#auth-stay").checked;
    var body = { user: $("#auth-user").value.trim(), pass: $("#auth-pass").value, stay: stay };
    if (mode !== "login" && body.user.length < 3) return say(ERRORS.bad_user);
    if (mode !== "login" && body.pass.length < 8) return say(ERRORS.bad_pass);
    if (mode === "reset") body.code = $("#auth-code").value;
    busy = true;
    $("#auth-go").disabled = true;
    say("");
    call("POST", "/api/" + mode, body).then(function (r) {
      if (r.status !== 200) {
        var code = r.data && r.data.error;
        say(mode === "reset" && code === "wrong" ? "The username or recovery code is wrong." : ERRORS[code] ||
          (code === "too_many" ? "Too many tries. Try again in " + Math.ceil((r.data.wait || 60) / 60) + " min." : "We couldn't reach the server. Please try again."));
        return;
      }
      $("#auth-pass").value = $("#auth-code").value = "";
      return call("GET", "/api/state").then(function (s) {
        if (s.status !== 200) return say("Signed in, but your fridge didn't load. Reload the page.");
        if (!r.data.code) return open(s.data, stay);
        $("#auth-code-value").textContent = r.data.code;       // shown once, never stored
        panel("auth-saved");
        $("#auth-saved-title").focus();
        $("#auth-continue").onclick = function () { $("#auth-code-value").textContent = ""; open(s.data, stay); };
      });
    }).then(function () { busy = false; $("#auth-go").disabled = false; });
  }

  // path: "/api/logout" for this device, "/api/logout-all" for every device
  function signOut(path) {
    if (busy) return;
    busy = true;
    push().then(function (ok) {
      if (!ok) { $("#account-note").textContent = "Your last changes aren't saved yet. Check your connection and try again."; return; }
      return call("POST", path, {}).then(function (r) {
        if (r.status === 401) return lock("Please sign in again.");
        if (r.status !== 200) { $("#account-note").textContent = "We couldn't sign you out. Check your connection and try again."; return; }
        on = false;
        forget();
        location.reload();
      });
    }).then(function () { busy = false; });
  }
  function askAll(ask) {
    $("#account-actions").hidden = ask;
    $("#account-confirm").hidden = !ask;
  }

  /* ---------- Start ---------- */
  function start() {
    call("GET", "/health").then(function (h) {
      var known = read(KEY);
      if (h.status === 0 || h.status >= 500) {
        if (known && known.stay) { on = true; return unlock(); }   // no connection: keep working on this device's copy
        return panel("auth-offline");
      }
      if (!h.data || !h.data.accounts) return unlock();            // a server without accounts
      return call("GET", "/api/state").then(function (r) {
        if (r.status === 200) return open(r.data);
        if (r.status !== 401) return known && known.stay ? (on = true, unlock()) : panel("auth-offline");
        if (known && !known.stay && !isDirty()) forget();          // shared computer: don't leave a copy behind
        lock();
      });
    });
  }

  $("#auth-form").addEventListener("submit", submit);
  $("#auth-switch").addEventListener("click", function () { setMode(mode === "login" ? "signup" : "login"); $("#auth-user").focus(); });
  $("#auth-forgot").addEventListener("click", function () { setMode("reset"); $("#auth-user").focus(); });
  $("#auth-retry").addEventListener("click", function () { location.reload(); });
  var dialog = $("#account-dialog");
  $("#account-btn").addEventListener("click", function () { $("#account-note").textContent = ""; askAll(false); dialog.showModal(); });
  $("#account-close").addEventListener("click", function () { dialog.close(); });
  dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });
  $("#account-out").addEventListener("click", function () { signOut("/api/logout"); });
  $("#account-all").addEventListener("click", function () { $("#account-note").textContent = ""; askAll(true); $("#account-all-no").focus(); });
  $("#account-all-no").addEventListener("click", function () { askAll(false); $("#account-note").textContent = ""; $("#account-all").focus(); });
  $("#account-all-yes").addEventListener("click", function () { signOut("/api/logout-all"); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") pull(); else if (on) push(); });
  window.addEventListener("online", pull);
  // Another tab changed the data, or signed in or out
  window.addEventListener("storage", function (e) {
    if (e.key === FRIDGE) FW.app.reload();
    if (e.key === SHOP) FW.shopping.reload();
    if (e.key === KEY && (!e.newValue || !e.oldValue)) location.reload();
  });

  FW.account = { changed: function () { if (on) { clearTimeout(timer); timer = setTimeout(push, 700); } } };
  start();
})();
