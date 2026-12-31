/* Shopping list screen: add products, tick them as bought, remove them.
   Kept apart from the fridge data, under its own localStorage key.
   Loads after app.js and uses FW.app.ui (esc, emojiFor, toast). */

(function () {
  var KEY = "fridgewise.shopping.v1";
  var ui = FW.app.ui, t = FW.i18n.t, html = FW.i18n.html;
  var list = load();                // [{ id, name, bought }]

  var $ = function (sel) { return document.querySelector(sel); };

  function load() {
    try {
      var data = JSON.parse(localStorage.getItem(KEY));
      return Array.isArray(data) ? data.filter(function (it) { return it && it.id && it.name; }) : [];
    } catch (e) {
      return [];
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {}
    if (FW.account) FW.account.changed();
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function isBought(it) { return it.bought; }
  function isOpen(it) { return !it.bought; }
  function byId(id) { return list.filter(function (it) { return it.id === id; })[0]; }

  /* ---------- Rendering ---------- */
  // "Bought" is shown by the tick, a written badge and a line through the name, never by colour alone.
  function row(it) {
    var id = ui.esc(it.id), name = ui.esc(it.name);
    return '<li class="shop-row' + (it.bought ? " is-bought" : "") + '">' +
      '<label class="shop-check">' +
        '<input type="checkbox" data-shop-toggle="' + id + '"' + (it.bought ? " checked" : "") + '>' +
        '<span class="shop-ico" aria-hidden="true">' + ui.emojiFor(it.name) + '</span>' +
        '<span class="shop-name"><bdi>' + name + '</bdi></span> ' +
        '<span class="shop-badge">' + (it.bought ? '<span aria-hidden="true">✓ </span>' + html("shop.bought") : html("shop.open")) + '</span>' +
      '</label>' +
      '<button type="button" class="shop-remove" data-shop-remove="' + id + '" aria-label="' + html("shop.remove", { name: it.name }) + '">✕</button>' +
    '</li>';
  }

  function section(title, items) {
    if (!items.length) return "";
    return '<h2 class="shop-title">' + title + ' (' + items.length + ')</h2>' +
      '<ul class="shop-list">' + items.map(row).join("") + '</ul>';
  }

  function render() {
    var bought = list.filter(isBought);
    $("#shop-list").innerHTML = section(html("shop.open"), list.filter(isOpen)) + section(html("shop.bought"), bought);
    $("#shop-empty").hidden = list.length > 0;
    $("#shop-clear").hidden = bought.length === 0;
    var progress = !list.length ? "" :
      bought.length === list.length ? t("shop.done") :
      t("shop.progress", { n: bought.length, total: list.length });
    if ($("#shop-progress").textContent !== progress) $("#shop-progress").textContent = progress;
  }

  function update() { save(); render(); }

  // Rendering replaces the rows, so put keyboard focus back on the right one.
  function focusItem(id) {
    var boxes = Array.prototype.slice.call(document.querySelectorAll("[data-shop-toggle]"));
    var box = boxes.filter(function (b) { return b.dataset.shopToggle === id; })[0];
    (box || $("#shop-input")).focus();
  }

  /* ---------- Actions ---------- */
  function add(text) {
    var name = text.trim().replace(/\s+/g, " ");
    if (!name) return;
    name = name.charAt(0).toUpperCase() + name.slice(1);
    var same = list.filter(function (it) { return it.name.toLowerCase() === name.toLowerCase(); })[0];
    if (same && !same.bought) return ui.toast(t("shop.already", { name: same.name }));
    if (same) same.bought = false;
    else list.push({ id: uid(), name: name, bought: false });
    update();
    ui.toast(t(same ? "shop.back" : "shop.added", { name: name }));
  }

  function toggle(id) {
    var it = byId(id);
    if (!it) return;
    it.bought = !it.bought;
    update();
    focusItem(id);
  }

  function remove(id) {
    var it = byId(id);
    if (!it) return;
    var rows = Array.prototype.map.call(document.querySelectorAll("[data-shop-remove]"), function (b) { return b.dataset.shopRemove; });
    var at = rows.indexOf(id);
    var before = list.slice();
    list = list.filter(function (x) { return x !== it; });
    update();
    focusItem(rows[at + 1] || rows[at - 1]);
    ui.toast(t("shop.removed", { name: it.name }), t("app.undo"), function () { restore(before, [it]); focusItem(id); });
  }

  function clearBought() {
    var before = list.slice();
    var gone = list.filter(isBought);
    list = list.filter(isOpen);
    update();
    $("#shop-input").focus();
    ui.toast(t("shop.cleared", { n: gone.length }), t("app.undo"), function () {
      restore(before, gone);
      focusItem(gone[0].id);
    });
  }

  // Undo: bring back only what was removed, and keep anything added since.
  function restore(before, gone) {
    var kept = list;
    list = before.filter(function (it) { return kept.indexOf(it) !== -1 || gone.indexOf(it) !== -1; })
      .concat(kept.filter(function (it) { return before.indexOf(it) === -1; }));
    update();
  }

  /* ---------- Events ---------- */
  $("#shop-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var input = $("#shop-input");
    add(input.value);
    input.value = "";
    input.focus();
  });
  $("#shop-list").addEventListener("change", function (e) {
    if (e.target.dataset.shopToggle) toggle(e.target.dataset.shopToggle);
  });
  $("#shop-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-shop-remove]");
    if (b) remove(b.dataset.shopRemove);
  });
  $("#shop-clear").addEventListener("click", clearBought);

  FW.i18n.onChange(render);
  FW.shopping = { add: add, reload: function () { list = load(); render(); } };
  render();
})();
