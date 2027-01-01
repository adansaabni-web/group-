/* FridgeWise UI: rendering and event handling. */
(function () {
  var L = FW.logic, I = FW.i18n, t = I.t, html = I.html;
  var state = loadState();
  var boostSkip = 0;                // how many times "One more" was tapped
  var listFilter = null;            // null | "orange" | "red"
  var placeFilter = null;           // null | "fridge" | "freezer"
  var sortMode = "category";        // "category" | "expiry"
  var MONTHS_SHOWN = 6;
  var monthOffset = 0;              // statistics sheet: 0 = this month, -1 = last month
  var recipeFilters = {};           // favorite / ready / quick / vegetarian
  var editingId = null;
  var expiryTouched = false;
  var formPlace = "fridge";         // storage place chosen in the add / edit form
  var placeTouched = false;
  var undoTimer = null;
  var hintShown = false;
  var screenName = "fridge";        // "fridge" | "cook" | "shop"

  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  function loadState() {
    var data = FW.storage.load();
    // Cooked dishes. Older saved data has no "cooking" field, or also has lucky spin fields (kept, not used).
    var ck = data.cooking && typeof data.cooking === "object" ? data.cooking : {};
    data.cooking = Object.assign({}, ck, { log: Array.isArray(ck.log) ? ck.log : [] });
    // Products that were used or thrown away, for the monthly summary. Older saved data has none.
    if (!Array.isArray(data.removed)) data.removed = [];
    // Favorite recipes, [{ id: recipe id }]. Older saved data has none.
    if (!Array.isArray(data.favorites)) data.favorites = [];
    // Diet preferences (ids from FW.DIETS). Older saved data has no "diet" field yet.
    data.diet = (Array.isArray(data.diet) ? data.diet : []).filter(function (id) {
      return FW.DIETS.some(function (d) { return d.id === id; });
    });
    return data;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function fmtQty(it) { return t("qty." + it.unit, { n: Number(it.qty) }); }
  function emojiFor(name, category) {
    var key = I.toEnglish(name);
    if (FW.PRODUCT_EMOJI[key]) return FW.PRODUCT_EMOJI[key];
    var p = L.findProduct(key);
    if (p) return FW.CATEGORY_EMOJI[p.category] || "🛒";
    return FW.CATEGORY_EMOJI[category] || "🛒";
  }

  function persist() {
    FW.storage.save(state);
    render();
  }

  /* ---------- Keyboard focus ---------- */
  // Lists are rebuilt with innerHTML, which deletes the focused button. Run the rebuild through
  // keepFocus() so focus returns to the same button, or to the nearest product if it's gone.
  var FOCUS_KEYS = ["edit", "dec", "used", "stat", "cooked", "fav", "less", "more", "go", "action"];

  function focusHeading() { $("#screen-heading").focus(); }
  // A button that was just hidden can stay document.activeElement for a moment, so check it's visible.
  function focusLost() {
    var el = document.activeElement;
    return !el || el === document.body || !el.getClientRects().length;
  }
  function byData(key, value) {
    return $$(".screen.active [data-" + key + "]").filter(function (b) { return b.dataset[key] === value; })[0];
  }

  function keepFocus(rebuild) {
    var old = document.activeElement;
    var key = old && old.closest(".screen") && FOCUS_KEYS.filter(function (k) { return old.dataset[k]; })[0];
    if (!key) return rebuild();
    var value = old.dataset[key];
    var row = $$(".item").indexOf(old.closest(".item"));
    rebuild();
    if (document.contains(old) || !focusLost()) return;
    var target = byData(key, value);
    if (!target && row !== -1) {
      // −1 disappears at one unit, so stay on the same product. If it was removed, go to the next one.
      var next = $$(".item")[Math.min(row, $$(".item").length - 1)];
      target = byData("edit", value) || (next && next.querySelector("[data-edit]"));
    }
    if (target) target.focus(); else focusHeading();
  }

  /* ---------- Header ---------- */
  function renderHeader() {
    var h = new Date().getHours();
    $("#hello").textContent = t(h < 5 ? "greet.night" : h < 12 ? "greet.morning" : h < 17 ? "greet.afternoon" : "greet.evening");
  }

  /* ---------- Fridge screen ---------- */
  function soonItems() {
    return state.items.filter(function (it) {
      var d = L.daysLeft(it.expiry);
      return d >= 0 && d <= L.SOON_DAYS;
    }).sort(function (a, b) { return L.daysLeft(a.expiry) - L.daysLeft(b.expiry); });
  }

  // Hero card: the main call to action, focused on food that should be used first (spec §6.5)
  function renderHero() {
    var el = $("#hero");
    if (!state.items.length) { el.hidden = true; return; }
    el.hidden = false;
    var soon = soonItems();
    var ready = L.scoreRecipes(state.items, state.diet).filter(function (r) { return r.missingRequired === 0; }).length;

    var go = '<button type="button" class="hero-btn" data-go="cook">🍳 ' + html("hero.go") + '</button>';

    if (soon.length) {
      el.className = "hero hero--alert";
      el.innerHTML =
        '<div class="hero-kicker">⏰ ' + html("hero.soon") + '</div>' +
        '<h2>' + html("hero.items", { n: soon.length }) + '</h2>' +
        '<div class="hero-items">' + soon.map(function (it) {
          return '<span class="hero-pill"><span aria-hidden="true">' + emojiFor(it.name, it.category) + '</span>' +
            '<bdi>' + esc(it.name) + '</bdi> <small>' + L.daysLabel(it.expiry).toLowerCase() + '</small></span>';
        }).join("") + '</div>' + go;
    } else {
      el.className = "hero";
      el.innerHTML =
        '<div class="hero-kicker">✨ ' + html("hero.fresh") + '</div>' +
        '<h2>' + (ready ? html("hero.ready", { n: ready }) : html("hero.find")) + '</h2>' + go;
    }
  }

  function renderSummary() {
    var soon = 0, red = 0;
    state.items.forEach(function (it) {
      var s = L.status(it.expiry);
      if (s === "orange") soon++;
      if (s === "red") red++;
    });
    $("#summary").innerHTML =
      '<button type="button" class="stat all" data-stat="all" aria-pressed="' + (listFilter === null) + '"><b>' + state.items.length + '</b><span><i class="dot"></i>' + html("stats.all") + '</span></button>' +
      '<button type="button" class="stat orange" data-stat="orange" aria-pressed="' + (listFilter === "orange") + '"><b>' + soon + '</b><span><i class="dot"></i>' + html("stats.soon") + '</span></button>' +
      '<button type="button" class="stat red" data-stat="red" aria-pressed="' + (listFilter === "red") + '"><b>' + red + '</b><span><i class="dot"></i>' + html("stats.red") + '</span></button>';
    $("#summary").hidden = state.items.length === 0;
  }

  function renderMonth() {
    var now = L.monthStats(state.removed, 0);
    $("#month").hidden = !state.items.length && !state.removed.length && !state.cooking.log.length;
    $("#month-line").textContent = t("month.line", { month: now.label, used: now.used, wasted: now.wasted });
    if ($("#stats-dialog").open) renderStats();
  }

  function renderStats() {
    var s = L.monthStats(state.removed, monthOffset, state.cooking), before = L.monthStats(state.removed, monthOffset - 1);
    function tile(emoji, n, key) {
      return '<li><span aria-hidden="true">' + emoji + '</span> ' + html(key, { n: n }) + '</li>';
    }
    function topList(title, list, text) {
      return list.length ? '<h3>' + title + '</h3><ol class="top-list">' + list.slice(0, 5).map(function (p) {
        return '<li><bdi>' + esc(p.name) + '</bdi><b>' + text(p) + '</b></li>';
      }).join("") + '</ol>' : '';
    }
    function bar(percent) { return '<span class="month-bar" aria-hidden="true"><i style="width:' + percent + '%"></i></span>'; }

    $("#stats-month").textContent = s.title;
    // aria-disabled keeps the focus on the button at the first and last month
    $("#stats-prev").setAttribute("aria-disabled", monthOffset <= 1 - MONTHS_SHOWN);
    $("#stats-next").setAttribute("aria-disabled", monthOffset >= 0);

    var out = s.total
      ? '<p class="stats-main">' + html("stats.main", { percent: s.percentUsed }) + '</p>' + bar(s.percentUsed)
      : '<p class="stats-empty">' + html("stats.none", { month: s.label }) + '</p>';
    if (s.total && before.total) {
      var diff = s.percentUsed - before.percentUsed;
      out += '<p class="stats-diff">' + html(diff > 0 ? "stats.better" : diff < 0 ? "stats.lower" : "stats.same",
        { month: before.label, percent: before.percentUsed }) + '</p>';
    }
    out += topList(html("stats.notUsedWell"), s.notUsedWell, function (p) {
        return p.used ? html("stats.wastedOf", { wasted: p.wasted, n: p.used + p.wasted }) : html("stats.wastedTimes", { n: p.wasted });
      }) +
      topList(html("stats.usedWell"), s.usedWell, function (p) { return html("stats.usedTimes", { n: p.used }); }) +
      '<ul class="stat-tiles">' + tile("✅", s.used, "stats.used") + tile("⏰", s.savedInTime, "stats.inTime") +
      tile("🗑️", s.wasted, "stats.wasted") + tile("🍳", s.cooked, "stats.cooked") + '</ul>' +
      (s.savedInTime ? '<p class="hint">' + html("stats.inTimeHint", { days: L.SOON_DAYS }) + '</p>' : '');

    out += '<h3>' + html("stats.history", { months: MONTHS_SHOWN }) + '</h3><ul class="month-list">';
    for (var o = 0; o > -MONTHS_SHOWN; o--) {
      var m = L.monthStats(state.removed, o);
      out += '<li><span>' + esc(m.label) + '</span>' + (m.total
        ? bar(m.percentUsed) + '<b>' + html("stats.percent", { percent: m.percentUsed }) + '</b>'
        : '<span class="no-data">' + html("stats.noData") + '</span>') + '</li>';
    }
    $("#stats-body").innerHTML = out + '</ul>';
  }

  function openStats() {
    monthOffset = 0;
    renderStats();
    openSheet($("#stats-dialog"));
  }

  function bindStats() {
    var d = $("#stats-dialog");
    function move(by) {
      if (monthOffset + by > 0 || monthOffset + by <= -MONTHS_SHOWN) return;
      monthOffset += by;
      renderStats();
    }
    $("#stats-prev").addEventListener("click", function () { move(-1); });
    $("#stats-next").addEventListener("click", function () { move(1); });
    $("#stats-close").addEventListener("click", function () { d.close(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
  }

  function itemRow(it) {
    var st = L.status(it.expiry);
    var canDec = it.unit === "units" && Number(it.qty) > 1;
    var frozen = L.placeOf(it) === "freezer";
    return '<div class="item ' + st + '">' +
      '<div class="item-ico" aria-hidden="true">' + emojiFor(it.name, it.category) + '</div>' +
      '<button type="button" class="item-main" data-edit="' + it.id + '" aria-label="' +
        html(frozen ? "item.editFrozen" : "item.edit", { name: it.name, expiry: L.daysLabel(it.expiry), qty: fmtQty(it) }) + '">' +
        '<span class="item-name"><bdi>' + esc(it.name) + '</bdi></span>' +
        '<span class="item-meta"><span class="badge ' + st + '">' + L.daysLabel(it.expiry) + '</span><span>' + esc(fmtQty(it)) + '</span>' +
          (frozen ? '<span class="place-tag"><span aria-hidden="true">❄️</span> ' + html("place.freezer") + '</span>' : '') + '</span>' +
      '</button>' +
      '<div class="item-actions">' +
        (canDec ? '<button type="button" class="icon-btn" data-dec="' + it.id + '" dir="ltr" title="' + html("item.decTitle") + '" aria-label="' + html("item.dec", { name: it.name }) + '">−1</button>' : '') +
        '<button type="button" class="icon-btn used" data-used="' + it.id + '" title="' + html("item.removeTitle") + '" aria-label="' + html("item.remove", { name: it.name }) + '">✓</button>' +
      '</div>' +
    '</div>';
  }

  function renderFridge() { keepFocus(buildFridge); }

  function buildFridge() {
    renderHero();
    renderSummary();
    renderMonth();
    var q = $("#search").value.trim().toLowerCase();
    var items = state.items.filter(function (it) {
      // A known product is also found by its name in the app's language: "חלב" finds "Milk"
      var known = q && L.findProduct(it.name);
      if (q && (it.name + "\n" + (known ? I.product(known.name) : "")).toLowerCase().indexOf(q) === -1) return false;
      if (placeFilter && L.placeOf(it) !== placeFilter) return false;
      if (listFilter && L.status(it.expiry) !== listFilter) return false;
      return true;
    }).sort(function (a, b) { return L.daysLeft(a.expiry) - L.daysLeft(b.expiry); });

    var empty = state.items.length === 0;
    $("#empty-state").hidden = !empty;
    $("#toolbar").hidden = empty;
    $$("[data-sort]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.sort === sortMode); });

    $$("[data-place-filter]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.placeFilter === (placeFilter || "all")); });

    // The role="status" element stays on the page and only its text changes, so screen readers announce it
    var none = !empty && items.length === 0 ? t("list.none") : "";
    if ($("#fridge-none").textContent !== none) $("#fridge-none").textContent = none;

    var rows = "";
    if (sortMode === "category") {
      FW.CATEGORIES.forEach(function (cat) {
        var g = items.filter(function (it) { return (it.category || "Other") === cat; });
        if (!g.length) return;
        rows += '<h2 class="group-title"><span aria-hidden="true">' + FW.CATEGORY_EMOJI[cat] + '</span>' + esc(I.category(cat)) +
          '<span class="count">' + g.length + '</span></h2>' + g.map(itemRow).join("");
      });
    } else {
      rows = items.map(itemRow).join("");
    }
    $("#fridge-list").innerHTML = rows;
    renderReminder();
  }

  // spec §7.3: friendly, non-nagging reminder if the inventory hasn't been updated lately
  function renderReminder() {
    var el = $("#reminder");
    var dismissed = false;
    try { dismissed = sessionStorage.getItem("fw.reminderDismissed") === "1"; } catch (e) {}
    if (!state.items.length || !state.lastUpdated || dismissed) { el.hidden = true; return; }
    var days = Math.floor((Date.now() - new Date(state.lastUpdated).getTime()) / 86400000);
    if (days < 3) { el.hidden = true; return; }
    el.innerHTML = '<span aria-hidden="true">👋</span><span>' + html("reminder.text", { n: days }) + '</span>' +
      '<button type="button" class="close" aria-label="' + html("reminder.close") + '">×</button>';
    el.hidden = false;
  }

  /* ---------- Cook screen ---------- */
  /* ---------- Daily Boost: kind words for the day ---------- */
  function renderBoost() {
    var all = L.boosts(state.items, state.removed), b = all[boostSkip % all.length];
    // Only changed text is written, so screen readers don't hear the same words again
    function put(sel, text) { if ($(sel).textContent !== text) $(sel).textContent = text; }
    put("#boost-emoji", b.food ? emojiFor(b.food.name, b.food.category) : b.emoji);
    put("#boost-title", b.title);
    put("#boost-text", b.text);
  }

  function isFavorite(id) { return state.favorites.some(function (f) { return f.id === id; }); }

  function toggleFavorite(id) {
    var recipe = FW.RECIPES.filter(function (r) { return r.id === id; })[0];
    if (!recipe) return;
    var before = state.favorites, name = I.recipe(recipe).name, on = isFavorite(id);
    state.favorites = on ? before.filter(function (f) { return f.id !== id; }) : before.concat({ id: id });
    saveFavorites();
    if (!on) return toast(t("fav.added", { name: name }));
    toast(t("fav.removed", { name: name }), t("app.undo"), function () {
      if (!isFavorite(id)) state.favorites = state.favorites.concat({ id: id });
      saveFavorites();
      (byData("fav", id) || $("#screen-heading")).focus();
    });
  }

  // Favorites don't change the fridge, so "last updated" stays
  function saveFavorites() {
    FW.storage.save(state, true);
    render();
  }

  function renderRecipes() { keepFocus(buildRecipes); }

  function ingredients(names) { return I.commas(names.map(I.ingredient)); }

  // Tags on the recipe card, e.g. "Gluten-free without pita"
  function dietTags(recipe) {
    var tags = [["vegetarian", "🌱 "], ["meat", "🍗 "], ["fish", "🐟 "]].filter(function (tag) {
      return recipe.tags.indexOf(tag[0]) !== -1;
    }).map(function (tag) { return tag[1] + t("tag." + tag[0]); });
    FW.DIETS.forEach(function (d) {
      var skip = L.dietFit(recipe, d.id);
      if (skip) tags.push(d.emoji + " " + (skip.length ? t("diet.without", { diet: t("diet." + d.id), items: ingredients(skip) }) : t("diet." + d.id)));
    });
    return '<ul class="diet-tags" aria-label="' + html("diet.tags") + '">' + tags.map(function (tag) { return '<li>' + esc(tag) + '</li>'; }).join("") + '</ul>';
  }

  function toggleDiet(id) {
    var i = state.diet.indexOf(id);
    if (i === -1) state.diet.push(id); else state.diet.splice(i, 1);
    FW.storage.save(state, true);
    render();
  }

  /* ---------- Servings ---------- */
  // Chosen servings by recipe id, until the page is closed. The recipe and the fridge never change.
  var servings = {};
  function servingsOf(recipe) { return servings[recipe.id] || recipe.servings; }

  function servingsRow(recipe, name) {
    var n = servingsOf(recipe), id = esc(recipe.id);
    return '<div class="servings" role="group" aria-label="' + html("servings.label", { name: name }) + '">' +
      '<div class="stepper">' +
        '<button type="button" data-less="' + id + '" aria-label="' + html("servings.less", { name: name }) + '" aria-disabled="' + (n <= L.MIN_SERVINGS) + '">−</button>' +
        '<span class="servings-n" role="status">' + html("servings.n", { n: n }) + '</span>' +
        '<button type="button" data-more="' + id + '" aria-label="' + html("servings.more", { name: name }) + '" aria-disabled="' + (n >= L.MAX_SERVINGS) + '">+</button>' +
      '</div>' +
      '<button type="button" class="servings-reset" data-servings-reset="' + id + '"' + (n === recipe.servings ? " hidden" : "") + '>' +
        html("servings.reset", { n: recipe.servings }) + '</button>' +
    '</div>';
  }

  // n: the new number, or null for the original. Updates the card in place, so focus stays and the number is announced.
  function setServings(button, id, n) {
    var recipe = FW.RECIPES.filter(function (r) { return r.id === id; })[0], card = button.closest(".recipe");
    n = n === null ? recipe.servings : L.clampServings(n);
    servings[id] = n;
    card.querySelector(".servings-n").textContent = t("servings.n", { n: n });
    card.querySelector("[data-less]").setAttribute("aria-disabled", n <= L.MIN_SERVINGS);
    card.querySelector("[data-more]").setAttribute("aria-disabled", n >= L.MAX_SERVINGS);
    Array.prototype.forEach.call(card.querySelectorAll("[data-amount]"), function (el) {
      el.textContent = L.amountText(recipe, el.dataset.amount, n);
    });
    var reset = card.querySelector(".servings-reset");
    if (n === recipe.servings && document.activeElement === reset) card.querySelector("[data-more]").focus();
    reset.hidden = n === recipe.servings;
  }

  function buildRecipes() {
    renderBoost();
    $$("[data-diet]").forEach(function (b) { b.setAttribute("aria-pressed", state.diet.indexOf(b.dataset.diet) !== -1); });
    var hint = state.diet.indexOf("gluten-free") !== -1 ? t("diet.hint") : "";
    if ($("#diet-hint").textContent !== hint) $("#diet-hint").textContent = hint;
    // Favorites are always shown, also when nothing in the fridge fits them
    var favorites = !!recipeFilters.favorite;
    var results = L.scoreRecipes(state.items, state.diet, favorites).filter(function (r) {
      if (favorites && !isFavorite(r.recipe.id)) return false;
      if (recipeFilters.ready && r.missingRequired > 0) return false;
      if (recipeFilters.quick && r.recipe.minutes > 20) return false;
      if (recipeFilters.vegetarian && r.recipe.tags.indexOf("vegetarian") === -1) return false;
      return true;
    });

    var el = $("#recipe-list");
    if (favorites && !state.favorites.length) {
      el.innerHTML = '<div class="empty"><div class="empty-art" aria-hidden="true">❤️</div><h2>' + html("fav.empty") + '</h2><p>' + html("fav.emptyText") + '</p></div>';
      return;
    }
    if (!state.items.length && !favorites) {
      el.innerHTML = '<div class="empty"><div class="empty-art" aria-hidden="true">🍳</div><h2>' + html("cook.empty") + '</h2>' +
        '<p>' + html("cook.emptyText") + '</p>' +
        '<div class="empty-actions"><button class="btn primary" type="button" data-action="open-add">' + html("empty.add") + '</button></div></div>';
      return;
    }
    var hidden = favorites ? state.favorites.filter(function (f) {
      return FW.RECIPES.some(function (r) { return r.id === f.id && state.diet.some(function (d) { return !L.dietFit(r, d); }); });
    }).length : 0;
    var note = hidden ? '<p class="lead">' + html("fav.hidden", { n: hidden }) + '</p>' : "";
    if (!results.length) {
      el.innerHTML = note || '<p class="lead" style="text-align:center;padding:24px">' + html("cook.none") + '</p>';
      return;
    }

    el.innerHTML = note + results.map(function (r, i) {
      var best = i === 0 && !favorites, saved = isFavorite(r.recipe.id);
      var pct = Math.round(r.ratio * 100), text = I.recipe(r.recipe);
      var label = function (ing) { return ing.opt ? t("recipe.optional", { name: I.ingredient(ing.name) }) : I.ingredient(ing.name); };
      var chip = function (cls, text, name) {
        return '<li class="ing ' + cls + '">' + esc(text) + ' <span class="ing-qty" data-amount="' + esc(name) + '">' +
          esc(L.amountText(r.recipe, name, servingsOf(r.recipe))) + '</span></li>';
      };
      var haveChips = r.have.map(function (h) {
        return chip("have" + (h.opt ? " opt" : ""), "✓ " + label(h), h.name);
      }).join("");
      var missChips = r.missing.map(function (m) {
        return chip("miss" + (m.opt ? " opt" : ""), "+ " + label(m), m.name);
      }).join("");
      var stapleChips = r.staples.map(function (s) { return chip("staple", I.ingredient(s), s); }).join("");
      var ok = r.missingRequired === 0;
      var status = ok ? html("recipe.all") : html("recipe.missing", { n: r.missingRequired });

      return '<article class="recipe' + (best ? " top" : "") + '">' +
        '<div class="recipe-hero">' +
          '<div class="recipe-emoji" aria-hidden="true">' + (FW.RECIPE_EMOJI[r.recipe.id] || "🍽️") + '</div>' +
          '<div class="recipe-title">' +
            (best ? '<div class="best">' + html("recipe.best") + '</div>' : '') +
            '<h2>' + esc(text.name) + '</h2>' +
            '<div class="recipe-meta">⏱ ' + html("recipe.minutes", { n: r.recipe.minutes }) + '</div>' +
          '</div>' +
          '<div class="ring" style="--p:' + pct + '" role="img" aria-label="' + html("recipe.match", { n: pct }) + '"><span>' + pct + '%</span></div>' +
        '</div>' +
        '<div class="recipe-body">' + dietTags(r.recipe) +
          (r.skip.length ? '<div class="urgent"><span aria-hidden="true">🍽️</span><span>' + html("recipe.skip", { items: ingredients(r.skip) }) + '</span></div>' : '') +
          '<div class="status-line ' + (ok ? "ok" : "miss") + '">' + status + '</div>' +
          (r.urgent.length ? '<div class="urgent"><span aria-hidden="true">⏰</span><span>' + html("recipe.urgent", { items: I.commas(r.urgent) }) + '</span></div>' : '') +
          servingsRow(r.recipe, text.name) +
          (haveChips ? '<div class="ing-label">' + html("recipe.have") + '</div><ul class="ing-list">' + haveChips + '</ul>' : '') +
          (missChips ? '<div class="ing-label">' + html("recipe.need") + '</div><ul class="ing-list">' + missChips + '</ul>' : '') +
          (stapleChips ? '<div class="ing-label">' + html("recipe.staples") + '</div><ul class="ing-list">' + stapleChips + '</ul>' : '') +
          '<div class="recipe-actions">' +
          (L.cookedToday(state.cooking, r.recipe.id)
            ? '<button type="button" class="cooked-btn done" aria-disabled="true" data-cooked="' + esc(r.recipe.id) + '">' + html("recipe.cooked") + '</button>'
            : '<button type="button" class="cooked-btn" data-cooked="' + esc(r.recipe.id) + '">' + html("recipe.cook") + '</button>') +
          '<button type="button" class="fav-btn' + (saved ? " on" : "") + '" data-fav="' + esc(r.recipe.id) + '" aria-label="' +
            html(saved ? "fav.savedLabel" : "fav.saveLabel", { name: text.name }) + '"><span aria-hidden="true">' + (saved ? "❤️" : "🤍") + '</span> ' +
            html(saved ? "fav.saved" : "fav.save") + '</button>' +
          '</div>' +
        '</div>' +
        '<details><summary>' + html("recipe.how") + '</summary><ol>' +
          text.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join("") +
        '</ol></details>' +
      '</article>';
    }).join("");
  }

  function render() {
    renderHeader();
    renderFridge();
    renderRecipes();
  }

  function renderTitle() {
    var title = t("screen." + screenName);
    $("#screen-heading").textContent = title;
    document.title = title + " · FridgeWise";
  }

  function showScreen(name, opts) {
    screenName = name;
    $$(".screen").forEach(function (s) { s.classList.toggle("active", s.id === "screen-" + name); });
    $$(".tab").forEach(function (tab) {
      var on = tab.dataset.screen === name;
      tab.classList.toggle("active", on);
      if (on) tab.setAttribute("aria-current", "page"); else tab.removeAttribute("aria-current");
    });
    renderTitle();
    window.scrollTo(0, 0);
    // Move focus to the new screen's heading so keyboard and screen-reader users land on it
    if (opts && opts.focus) focusHeading();
  }

  /* ---------- Sheets ---------- */
  // Everything outside an open modal sheet is covered and can't be reached, so the message
  // element moves into the sheet while it's open.
  function openSheet(d) {
    d.showModal();
    d.appendChild($("#toast"));
  }
  function bindSheetClose(d) {
    d.addEventListener("close", function () {
      if (d.contains($("#toast"))) document.body.appendChild($("#toast"));
      // The button that opened the sheet may have been rebuilt or hidden meanwhile.
      if (focusLost()) $("#screen-heading").focus();
    });
  }

  /* ---------- Toast ---------- */
  function toast(msg, actionLabel, action) {
    var el = $("#toast");
    var sheet = el.closest("dialog");
    if (sheet && !sheet.open) document.body.appendChild(el);
    clearTimeout(undoTimer);
    el.innerHTML = '<span>' + esc(msg) + '</span>' + (actionLabel ? '<button type="button">' + esc(actionLabel) + '</button>' : '');
    el.hidden = false;
    if (actionLabel) {
      el.querySelector("button").onclick = function () { el.hidden = true; action(); };
    }
    // Give enough time to reach the action (WCAG 2.2.1), and never hide while the
    // pointer or keyboard focus is on the message.
    var ms = actionLabel ? 10000 : 5000;
    function hideLater() {
      clearTimeout(undoTimer);
      undoTimer = setTimeout(function () { el.hidden = true; }, ms);
    }
    function pause() { clearTimeout(undoTimer); }
    function resume() { if (!el.hidden) hideLater(); }
    if (!el.dataset.wired) {
      el.dataset.wired = "1";
      el.addEventListener("focusin", function () { el._pause(); });
      el.addEventListener("focusout", function () { el._resume(); });
    }
    el._pause = pause; el._resume = resume;
    el.onmouseenter = pause;
    el.onmouseleave = function () { if (!el.contains(document.activeElement)) resume(); };
    hideLater();
  }

  /* ---------- Item actions ---------- */
  function findItem(id) {
    for (var i = 0; i < state.items.length; i++) if (state.items[i].id === id) return i;
    return -1;
  }

  // Undo: takes products out of the monthly summary again
  function uncount(items) {
    var ids = items.map(function (it) { return "r-" + it.id; });
    state.removed = state.removed.filter(function (r) { return ids.indexOf(r.id) === -1; });
  }

  // how: "used" or "wasted" is counted in the monthly summary; anything else is not
  function removeItem(id, how) {
    var i = findItem(id);
    if (i === -1) return;
    var removed = state.items.splice(i, 1)[0], entry = null;
    if (how === "used" || how === "wasted") {
      entry = { id: "r-" + removed.id, name: removed.name, date: L.todayISO(), how: how, left: L.daysLeft(removed.expiry) };
      var yearAgo = L.addDays(-366);
      state.removed = state.removed.filter(function (r) { return r.date >= yearAgo; }).concat(entry);
    }
    persist();
    toast(t(how === "used" ? "toast.used" : how === "wasted" ? "toast.wasted" : "toast.removed", { name: removed.name }), t("app.undo"), function () {
      uncount([removed]);
      state.items.splice(Math.min(i, state.items.length), 0, removed);
      persist();
      (byData("edit", id) || $("#screen-heading")).focus();
    });
  }

  function decItem(id) {
    var i = findItem(id);
    if (i === -1) return;
    var it = state.items[i];
    it.qty = Math.max(0, Number(it.qty) - 1);
    if (it.qty === 0) { removeItem(id, "used"); return; }
    persist();
  }

  /* ---------- Add / edit sheet ---------- */
  var dialog = $("#item-dialog");
  var form = $("#item-form");
  var confirmDialog = $("#confirm-dialog");
  var deletingId = null;            // the product the confirmation is about

  // Lists that depend on the language. New products are offered in the app's language and saved under that name.
  function fillStatics() {
    var category = $("#f-category").value;
    $("#product-suggestions").innerHTML = FW.PRODUCTS.map(function (p) {
      return '<option value="' + esc(I.product(p.name)) + '">';
    }).join("");
    $("#f-category").innerHTML = FW.CATEGORIES.map(function (c) {
      return '<option value="' + esc(c) + '">' + FW.CATEGORY_EMOJI[c] + ' ' + esc(I.category(c)) + '</option>';
    }).join("");
    if (category) $("#f-category").value = category;
    var picks = ["Milk", "Eggs", "Tomatoes", "Cottage cheese", "Yellow cheese", "Cucumbers", "Bread", "Chicken breast"];
    $("#quick-picks").innerHTML = picks.map(function (p) {
      return '<button type="button" data-pick="' + esc(I.product(p)) + '"><span aria-hidden="true">' + emojiFor(p) + '</span>' +
        esc(["Yellow cheese", "Cottage cheese", "Chicken breast"].indexOf(p) !== -1 ? t("pick." + p) : I.product(p)) + '</button>';
    }).join("");
  }

  // The chosen button is shown by the "on" style and told to screen readers by aria-pressed
  function markOn(b, on) {
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
  }

  function markDateChip() {
    var d = L.daysLeft($("#f-expiry").value);
    $$("#date-chips button").forEach(function (b) { markOn(b, Number(b.dataset.days) === d); });
  }

  function setPlace(place) {
    formPlace = place;
    $$("#place-chips button").forEach(function (b) { markOn(b, b.dataset.place === place); });
  }
  // Frozen products go to the freezer by default, until the user picks a place
  function suggestPlace() {
    if (!placeTouched) setPlace(L.placeFor($("#f-category").value));
  }

  function updateNameEmoji() {
    $("#name-emoji").textContent = emojiFor($("#f-name").value, $("#f-category").value);
    var v = $("#f-name").value.trim().toLowerCase();
    $$("#quick-picks button").forEach(function (b) { markOn(b, b.dataset.pick.toLowerCase() === v); });
  }

  function applyProductDefaults() {
    var p = L.findProduct($("#f-name").value);
    if (p) {
      $("#f-category").value = p.category;
      $("#f-unit").value = p.unit;
      if (p.unit !== "units" && Number($("#f-qty").value) === 1) {
        $("#f-qty").value = p.unit === "g" ? 250 : 1000;
      }
      if (!expiryTouched && editingId === null) {
        $("#f-expiry").value = L.addDays(p.shelf);
        $("#expiry-hint").textContent = t("edit.hint", { name: I.product(p.name), n: p.shelf });
      }
    } else {
      $("#expiry-hint").textContent = "";
    }
    suggestPlace();
    updateNameEmoji();
    markDateChip();
  }

  function resetForm() {
    form.reset();
    $("#f-qty").value = 1;
    $("#f-unit").value = "units";
    $("#f-category").value = "Other";
    $("#f-expiry").value = L.addDays(7);
    $("#expiry-hint").textContent = "";
    expiryTouched = false;
    placeTouched = false;
    suggestPlace();
    $("#f-keep-open").checked = true;
    updateNameEmoji();
    markDateChip();
  }

  function openAdd() {
    editingId = null;
    resetForm();
    $("#dialog-title").textContent = t("edit.addTitle");
    $("#f-save").textContent = t("edit.addTitle");
    $("#f-delete").hidden = true;
    $("#keep-open-wrap").hidden = false;
    $("#pick-section").hidden = false;
    openSheet(dialog);
  }

  function openEdit(id) {
    var i = findItem(id);
    if (i === -1) return;
    var it = state.items[i];
    editingId = id;
    resetForm();
    $("#dialog-title").textContent = t("edit.editTitle");
    $("#f-save").textContent = t("edit.save");
    $("#f-delete").hidden = false;
    $("#keep-open-wrap").hidden = true;
    $("#pick-section").hidden = true;
    $("#f-name").value = it.name;
    $("#f-qty").value = it.qty;
    $("#f-unit").value = it.unit;
    $("#f-category").value = it.category || "Other";
    $("#f-expiry").value = it.expiry;
    expiryTouched = true;
    placeTouched = true;
    setPlace(L.placeOf(it));
    updateNameEmoji();
    markDateChip();
    openSheet(dialog);
  }

  // Used by ✓ in the list and by Delete in the edit sheet. It opens on top of the edit sheet,
  // so Cancel goes back to the form with its unsaved changes.
  function askDelete(id) {
    var i = findItem(id);
    if (i === -1) return;
    deletingId = id;
    $("#confirm-title").textContent = t("confirm.title", { name: state.items[i].name });
    $("#confirm-text").textContent = t("confirm." + L.placeOf(state.items[i])); // "fridge" or "freezer"
    confirmDialog.showModal();
  }

  function stepQty(dir) {
    var unit = $("#f-unit").value;
    var step = unit === "units" ? 1 : unit === "g" ? 50 : 100;
    var v = Math.max(0, (Number($("#f-qty").value) || 0) + dir * step);
    $("#f-qty").value = v;
  }

  function submitForm(e) {
    e.preventDefault();
    var name = $("#f-name").value.trim();
    var qty = Number($("#f-qty").value);
    var expiry = $("#f-expiry").value;
    if (!name) { $("#f-name").focus(); return; }
    if (!expiry || !(qty >= 0)) return;
    name = cap(name);
    var data = { name: name, qty: qty, unit: $("#f-unit").value, expiry: expiry, category: $("#f-category").value,
      place: formPlace };

    if (editingId) {
      var i = findItem(editingId);
      if (i !== -1) Object.assign(state.items[i], data);
      dialog.close();
      persist();
      toast(t("toast.updated", { name: name }));
      return;
    }

    data.id = uid();
    data.added = L.todayISO();
    state.items.push(data);
    persist();

    var keepOpen = $("#f-keep-open").checked;
    // spec §7.3 habit loop: show value after the first 2–3 items
    if (!hintShown && state.items.length >= 2 && state.items.length <= 3) {
      hintShown = true;
      toast(t("toast.idea", { name: name }), t("toast.show"), function () {
        dialog.close(); showScreen("cook", { focus: true });
      });
    } else {
      toast(emojiFor(name, data.category) + " " + t("toast.added", { name: name }));
    }
    if (keepOpen) {
      resetForm();
    } else {
      dialog.close();
    }
  }

  /* ---------- Cooked dishes ---------- */
  // A suggested recipe counts once per day.
  function cookRecipe(id) {
    if (L.cookedToday(state.cooking, id)) return;
    var entry = { id: id, date: L.todayISO() };
    state.cooking.log.push(entry);
    persist();
    var cooked = L.monthStats([], 0, state.cooking).cooked;
    toast(t("cooked.nice", { n: cooked }), t("app.undo"), function () {
      var i = state.cooking.log.indexOf(entry);
      if (i !== -1) state.cooking.log.splice(i, 1);
      persist();
      (byData("cooked", id) || $("#screen-heading")).focus();
    });
  }

  /* ---------- Sample data (Daniel scenario from the spec) ---------- */
  function loadSample() {
    var mk = function (name, qty, unit, days, category) {
      return { id: uid(), name: I.product(name), qty: qty, unit: unit, expiry: L.addDays(days), category: category, added: L.todayISO() };
    };
    state.items = [
      mk("Milk", 1000, "ml", 5, "Dairy"),
      mk("Cottage cheese", 250, "g", 0, "Dairy"),
      mk("Tomatoes", 4, "units", 2, "Vegetables"),
      mk("Yellow cheese", 200, "g", 12, "Dairy"),
      mk("Eggs", 6, "units", 14, "Eggs"),
      mk("Cucumbers", 3, "units", 6, "Vegetables")
    ];
    persist();
    focusHeading(); // the button that was just used is hidden now
    toast(t("toast.sample"));
  }

  /* ---------- Events ---------- */
  function bind() {
    document.addEventListener("click", function (e) {
      var t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.action === "open-add") return openAdd();
      if (t.dataset.action === "boost-next") { boostSkip++; return renderBoost(); }
      if (t.dataset.action === "open-stats") return openStats();
      if (t.dataset.fav) return toggleFavorite(t.dataset.fav);
      if (t.dataset.cooked) return cookRecipe(t.dataset.cooked);
      if (t.dataset.go) return showScreen(t.dataset.go, { focus: true });
      if (t.dataset.edit) return openEdit(t.dataset.edit);
      if (t.dataset.used) return askDelete(t.dataset.used);
      if (t.dataset.dec) return decItem(t.dataset.dec);
      if (t.dataset.screen) return showScreen(t.dataset.screen, { focus: true });
      if (t.dataset.sort) { sortMode = t.dataset.sort; return renderFridge(); }
      if (t.dataset.placeFilter) {
        placeFilter = t.dataset.placeFilter === "all" ? null : t.dataset.placeFilter;
        return renderFridge();
      }
      if (t.dataset.place) { placeTouched = true; return setPlace(t.dataset.place); }
      if (t.dataset.how) {
        confirmDialog.close();
        dialog.close();
        return removeItem(deletingId, t.dataset.how);
      }
      if (t.dataset.stat) {
        listFilter = t.dataset.stat === "all" || listFilter === t.dataset.stat ? null : t.dataset.stat;
        return renderFridge();
      }
      if (t.dataset.filter) {
        var f = t.dataset.filter;
        recipeFilters[f] = !recipeFilters[f];
        t.setAttribute("aria-pressed", recipeFilters[f]);
        return renderRecipes();
      }
      if (t.dataset.diet) return toggleDiet(t.dataset.diet);
      var change = t.dataset.more ? 1 : t.dataset.less ? -1 : 0;
      if (change) {
        var id = t.dataset.more || t.dataset.less, recipe = FW.RECIPES.filter(function (r) { return r.id === id; })[0];
        return setServings(t, id, servingsOf(recipe) + change);
      }
      if (t.dataset.servingsReset) return setServings(t, t.dataset.servingsReset, null);
      if (t.dataset.pick) {
        $("#f-name").value = t.dataset.pick;
        return applyProductDefaults();
      }
      if (t.dataset.days) {
        $("#f-expiry").value = L.addDays(Number(t.dataset.days));
        expiryTouched = true;
        $("#expiry-hint").textContent = "";
        return markDateChip();
      }
      if (t.classList.contains("close") && t.closest("#reminder")) {
        try { sessionStorage.setItem("fw.reminderDismissed", "1"); } catch (err) {}
        $("#reminder").hidden = true;
      }
      if (t.classList.contains("close") && t.closest("#welcome")) {
        try { sessionStorage.setItem("fw.welcomeDismissed", "1"); } catch (err) {}
        $("#welcome").hidden = true;
      }
    });

    // Welcome message: shown when the app opens, hidden for the rest of the session once dismissed.
    try { $("#welcome").hidden = sessionStorage.getItem("fw.welcomeDismissed") === "1"; } catch (err) {}

    $("#load-sample").addEventListener("click", loadSample);
    $("#search").addEventListener("input", renderFridge);

    $("#f-name").addEventListener("input", applyProductDefaults);
    $("#f-name").addEventListener("change", applyProductDefaults);
    $("#f-category").addEventListener("change", function () { suggestPlace(); updateNameEmoji(); });
    $("#f-expiry").addEventListener("input", function () { expiryTouched = true; $("#expiry-hint").textContent = ""; markDateChip(); });
    $("#qty-minus").addEventListener("click", function () { stepQty(-1); });
    $("#qty-plus").addEventListener("click", function () { stepQty(1); });
    form.addEventListener("submit", submitForm);
    $("#f-cancel").addEventListener("click", function () { dialog.close(); });
    $("#f-delete").addEventListener("click", function () { askDelete(editingId); });
    $("#confirm-cancel").addEventListener("click", function () { confirmDialog.close(); });
    confirmDialog.addEventListener("click", function (e) { if (e.target === confirmDialog) confirmDialog.close(); });
    dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });

    // Re-render every hour so colours stay right if the app stays open.
    setInterval(render, 60 * 60 * 1000);
  }

  /* ---------- API for the voice agent (js/voice.js) ---------- */
  function matchProduct(name) {
    var n = L.normalize(name);
    return L.findProduct(name) || FW.PRODUCTS.filter(function (p) { return L.normalize(p.name) === n; })[0] || null;
  }

  // The best match first, so that "cream" never means "Cream cheese" when there is cream:
  // the same name, then the same ingredient, then whole words. Within each, the first to expire.
  function findByName(name) {
    var n = L.normalize(name), q = String(name || "").toLowerCase().trim();
    if (!q) return null;
    var tests = [
      function (lower) { return lower === q; },
      function (lower) { return L.normalize(lower) === n; },
      function (lower) { return (q.length > 2 && (" " + lower).indexOf(" " + q) !== -1) || (" " + q + " ").indexOf(" " + lower + " ") !== -1; }
    ];
    for (var i = 0; i < tests.length; i++) {
      var hits = state.items.filter(function (it) { return tests[i](it.name.toLowerCase()); })
        .sort(function (a, b) { return L.daysLeft(a.expiry) - L.daysLeft(b.expiry); });
      if (hits.length) return hits[0];
    }
    return null;
  }

  function closeAssistants() {
    [$("#voice-dialog"), $("#chat-dialog")].forEach(function (d) { if (d.open) d.close(); });
  }

  FW.app = {
    ui: { esc: esc, emojiFor: emojiFor, toast: toast, openSheet: openSheet, bindSheetClose: bindSheetClose }, // shared with js/shopping.js and js/chat.js
    getItems: function () { return state.items.slice(); },
    getDiet: function () { return state.diet.slice(); },
    addItem: function (o) {
      var raw = String(o.name || "").trim();
      if (!raw) return null;
      var p = matchProduct(raw);
      var unit = o.unit || (p ? p.unit : "units");
      var qty = Number(o.qty) > 0 ? Number(o.qty) : (unit === "g" ? 250 : unit === "ml" ? 1000 : 1);
      var days = typeof o.expiresInDays === "number" ? Math.round(o.expiresInDays) : (p ? p.shelf : 7);
      var it = { id: uid(), name: p ? I.product(p.name) : cap(raw), qty: qty, unit: unit, expiry: L.addDays(days),
        category: p ? p.category : "Other", added: L.todayISO() };
      it.place = L.placeOf({ place: o.place, category: it.category });
      state.items.push(it);
      persist();
      toast("🎙️ " + emojiFor(it.name, it.category) + " " + t("toast.added", { name: it.name }));
      return it;
    },
    // how: "used", "wasted" or "removed" (see removeItem)
    useItem: function (name, amount, how) {
      var it = findByName(name);
      if (!it) return null;
      if (Number(amount) > 0 && Number(amount) < Number(it.qty)) {
        it.qty = Number(it.qty) - Number(amount);
        persist();
        toast("🎙️ " + t("toast.left", { name: it.name, qty: fmtQty(it) }));
        return { updated: it.name, left: it.qty, unit: it.unit };
      }
      removeItem(it.id, how);
      return { removed: it.name, counted_as: how === "wasted" ? "thrown away" : how === "used" ? "used" : "not counted" };
    },
    findItem: findByName,
    fmtQty: fmtQty,
    findProduct: matchProduct,
    // One Undo for everything a sentence changed: added = new ids, before = copies of changed or removed items.
    undoable: function (msg, added, before) {
      toast(msg, t("app.undo"), function () {
        state.items = state.items.filter(function (it) { return added.indexOf(it.id) === -1; });
        uncount(before);
        before.forEach(function (old) {
          var i = findItem(old.id);
          if (i === -1) state.items.push(old); else state.items[i].qty = old.qty;
        });
        persist();
        if (focusLost()) ($("#voice-dialog").open ? $("#voice-toggle") : $("#chat-dialog").open ? $("#chat-input") : $("#screen-heading")).focus();
      });
    },
    search: function (text) {
      closeAssistants();
      listFilter = null; placeFilter = null;
      $("#search").value = text;
      render();
      showScreen("fridge", { focus: true });
      toast(t("toast.search", { text: text }));
    },
    openScreen: function (name) { closeAssistants(); showScreen(name, { focus: true }); },
    showScreen: showScreen,
    reload: function () { state = loadState(); render(); }   // after js/account.js changed the saved data
  };

  /* ---------- Voice assistant sheet ---------- */
  function bindVoice() {
    var vd = $("#voice-dialog");
    if (!vd || !FW.voice) return;
    var log = $("#voice-log"), orb = $("#voice-orb"), status = $("#voice-status"), toggle = $("#voice-toggle");
    var bubbles = {};

    function addBubble(who, text, id) {
      var b = document.createElement("div");
      b.className = "bubble " + who;
      b.dir = "auto";
      b.textContent = text;
      log.appendChild(b);
      log.scrollTop = log.scrollHeight;
      if (id) bubbles[id] = b;
      $("#voice-examples").hidden = true;
      return b;
    }

    FW.voice.on(function (e) {
      if (e.kind === "state") {
        orb.dataset.state = e.state;
        status.textContent = e.text || "";
        var live = FW.voice.isActive();
        toggle.textContent = t(live ? (FW.voice.mode() === "browser" ? "voice.stop" : "voice.end") : (e.state === "error" ? "voice.retry" : "voice.start"));
        orb.setAttribute("aria-label", toggle.textContent);
        toggle.classList.toggle("danger", live);
        toggle.classList.toggle("primary", !live);
      } else if (e.kind === "user") {
        addBubble("user", e.text);
      } else if (e.kind === "assistant-delta") {
        var b = bubbles[e.id] || addBubble("assistant", "", e.id);
        b.textContent += e.text || "";
        log.scrollTop = log.scrollHeight;
      } else if (e.kind === "assistant-done") {
        if (e.text) (bubbles[e.id] || addBubble("assistant", "", e.id)).textContent = e.text;
      } else if (e.kind === "tool") {
        addBubble("tool", "🔧 " + (FW.voice.tools[e.name] ? t("voice.tool." + e.name, { name: e.args.name || t("voice.tool.product") }) : e.name));
      } else if (e.kind === "error") {
        addBubble("tool", "⚠️ " + e.text);
      }
    });

    // A fresh window: used when it opens, and when the language changes while it is open
    function prepare() {
      log.innerHTML = ""; bubbles = {};
      $("#voice-examples").hidden = false;
      orb.dataset.state = "idle";
      toggle.disabled = orb.disabled = true;      // until the check below is done
      $("#voice-note").hidden = true;
      toggle.textContent = t("voice.start");
      orb.setAttribute("aria-label", t("voice.start"));
      toggle.classList.add("primary"); toggle.classList.remove("danger");
      status.textContent = t("voice.checking");
      FW.voice.checkAvailable().then(function (r) {
        status.textContent = r.text;
        toggle.disabled = orb.disabled = !r.ok;
        if (!r.ok) orb.dataset.state = "error";
        $("#voice-note").hidden = !r.ok || r.mode !== "browser";
      });
    }
    $("#voice-btn").addEventListener("click", function () { prepare(); openSheet(vd); });
    I.onChange(function () {
      if (!vd.open) return;
      FW.voice.stop();                          // it was listening in the previous language
      prepare();
    });
    function talk() { if (FW.voice.isActive()) FW.voice.finish(); else FW.voice.start(); }
    toggle.addEventListener("click", talk);
    orb.addEventListener("click", talk);
    $("#voice-examples").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (!FW.voice.sendText(b.textContent.replace(/[“”"]/g, ""))) status.textContent = t("voice.startFirst");
    });
    function closeVoice() { FW.voice.stop(); if (vd.open) vd.close(); }
    $("#voice-close").addEventListener("click", closeVoice);
    vd.addEventListener("close", function () { FW.voice.stop(); });
    vd.addEventListener("click", function (e) { if (e.target === vd) closeVoice(); });
  }

  // After the language changed: rebuild what this file draws. The saved data isn't touched.
  I.onChange(function () {
    $("#toast").hidden = true;                  // written in the previous language
    fillStatics();
    renderTitle();
    render();
  });

  fillStatics();
  $("#screen-heading").textContent = t("screen.fridge");
  bind();
  bindVoice();
  bindStats();
  [dialog, confirmDialog, $("#voice-dialog"), $("#stats-dialog")].forEach(bindSheetClose);
  render();
})();
