/* FridgeWise core logic: expiry status, ingredient matching and recipe scoring.
   No DOM access. Labels come from js/i18n.js in the chosen language. */

window.FW = window.FW || {};

FW.logic = (function () {
  var t = FW.i18n.t;
  var SOON_DAYS = 3; // spec §6.3: "close to expiry" = 3 days or less

  // Generic ingredients that several specific products can satisfy.
  var GENERIC = {
    "cheese": ["cheese", "feta cheese", "parmesan"]
  };

  function todayISO() {
    var d = new Date();
    return toISO(d);
  }

  function toISO(d) {
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function addDays(n) {
    var d = new Date();
    d.setDate(d.getDate() + n);
    return toISO(d);
  }

  // Whole days from today until the expiry date (negative = already expired).
  function daysLeft(expiryISO) {
    if (!expiryISO) return Infinity;
    var p = expiryISO.split("-").map(Number);
    var exp = new Date(p[0], p[1] - 1, p[2]);
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((exp - today) / 86400000);
  }

  // green: far away, orange: 1–3 days, red: today or past (spec §6.3)
  function status(expiryISO) {
    var d = daysLeft(expiryISO);
    if (d <= 0) return "red";
    if (d <= SOON_DAYS) return "orange";
    return "green";
  }

  function daysLabel(expiryISO) {
    var d = daysLeft(expiryISO);
    if (d === Infinity) return t("days.none");
    if (d < 0) return t("days.ago", { n: -d });
    if (d === 0) return t("days.today");
    if (d === 1) return t("days.tomorrow");
    return t("days.left", { n: d });
  }

  // The canonical English ingredient name, whatever language the product was typed in
  function normalize(name) {
    var s = FW.i18n.toEnglish(name);
    if (FW.ALIASES[s]) return FW.ALIASES[s];
    // try singular/plural variants
    var alt = s.endsWith("s") ? s.slice(0, -1) : s + "s";
    if (FW.ALIASES[alt]) return FW.ALIASES[alt];
    return s;
  }

  function isStaple(name) {
    return FW.STAPLES.indexOf(name) !== -1;
  }

  // Usable inventory: not expired (expiring today is still OK) and quantity > 0.
  // Returns map canonicalName -> soonest-expiring matching item.
  function usableIndex(items) {
    var idx = {};
    items.forEach(function (it) {
      if (Number(it.qty) <= 0) return;
      if (daysLeft(it.expiry) < 0) return; // unsafe — never suggest
      var key = normalize(it.name);
      if (!idx[key] || daysLeft(it.expiry) < daysLeft(idx[key].expiry)) idx[key] = it;
    });
    return idx;
  }

  function findMatch(ingredient, idx) {
    var candidates = GENERIC[ingredient] || [ingredient];
    var best = null;
    candidates.forEach(function (c) {
      var it = idx[c];
      if (it && (!best || daysLeft(it.expiry) < daysLeft(best.expiry))) best = it;
    });
    return best;
  }

  function urgencyBonus(item) {
    var d = daysLeft(item.expiry);
    if (d === 0) return 40;
    if (d <= SOON_DAYS) return 30;
    return 0;
  }

  // Does the recipe fit the diet? null if not, otherwise the optional ingredients to leave out.
  // It needs both the tag and no required ingredient that breaks the diet, so a mistake in one of them can't mislead.
  function dietFit(recipe, dietId) {
    var diet = FW.DIETS.filter(function (d) { return d.id === dietId; })[0];
    if (!diet || recipe.tags.indexOf(dietId) === -1) return null;
    var breaks = recipe.ingredients.filter(function (ing) { return diet.avoid.indexOf(ing.n) !== -1; });
    if (breaks.some(function (ing) { return !ing.opt; })) return null;
    return breaks.map(function (ing) { return ing.n; });
  }

  /* Score every recipe against the inventory.
     score = % of required ingredients available
           + 5 per optional ingredient available
           + urgency bonus for each used item that expires soon (spec §6.5)
     diets: ids from FW.DIETS. Only recipes that fit all of them, without the ingredients to leave out. */
  // all: also return recipes that use nothing from the fridge (for the favorites)
  function scoreRecipes(items, diets, all) {
    var idx = usableIndex(items);
    var results = [];

    FW.RECIPES.forEach(function (r) {
      var skip = [];
      var fits = (diets || []).every(function (d) {
        var out = dietFit(r, d);
        if (out) skip = skip.concat(out);
        return out;
      });
      if (!fits) return;

      var have = [], missing = [], staples = [], urgent = [];
      var reqTotal = 0, reqHave = 0, optHave = 0, bonus = 0;

      r.ingredients.forEach(function (ing) {
        var name = ing.n;
        if (skip.indexOf(name) !== -1) return;
        if (isStaple(name)) { staples.push(name); return; }
        if (!ing.opt) reqTotal++;
        var match = findMatch(name, idx);
        if (match) {
          have.push({ name: name, opt: !!ing.opt, item: match });
          if (ing.opt) optHave++; else reqHave++;
          var b = urgencyBonus(match);
          if (b) { bonus += b; urgent.push(match.name); }
        } else {
          missing.push({ name: name, opt: !!ing.opt });
        }
      });

      if (have.length === 0 && !all) return; // nothing from the fridge is used

      var ratio = reqTotal ? reqHave / reqTotal : 1;
      var score = Math.round(ratio * 100 + optHave * 5 + bonus);
      var missingRequired = missing.filter(function (m) { return !m.opt; });

      results.push({
        recipe: r,
        score: score,
        ratio: ratio,
        have: have,
        missing: missing,
        missingRequired: missingRequired.length,
        staples: staples,
        skip: skip,
        urgent: urgent.filter(function (v, i, a) { return a.indexOf(v) === i; })
      });
    });

    results.sort(function (a, b) {
      return b.score - a.score || a.missingRequired - b.missingRequired || a.recipe.minutes - b.recipe.minutes;
    });
    return results;
  }

  /* Amounts for a number of servings. The recipe itself never changes: the amount is always
     calculated from the original one, so there are no rounding errors after many changes. */
  var MIN_SERVINGS = 1, MAX_SERVINGS = 20;
  var FRACTIONS = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [3 / 8, "⅜"], [1 / 2, "½"],
    [5 / 8, "⅝"], [2 / 3, "⅔"], [3 / 4, "¾"], [7 / 8, "⅞"], [1, ""]];

  function clampServings(n) { return Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, Math.round(Number(n)) || MIN_SERVINGS)); }
  function scaleAmount(q, from, to) { return q * to / from; }

  // 1.5 -> "1½". Never "0".
  function fractionText(n) {
    n = Math.max(n, 1 / 8);
    var whole = Math.floor(n), rest = n - whole;
    var best = FRACTIONS.reduce(function (a, b) { return Math.abs(b[0] - rest) < Math.abs(a[0] - rest) ? b : a; });
    if (best[0] === 1) whole++;
    return (whole || "") + best[1];
  }
  // Grams and ml: whole numbers that can be weighed (437.5 -> 440)
  function roundWeight(n) {
    var step = n < 20 ? 1 : n < 250 ? 5 : 10;
    return Math.max(1, Math.round(n / step) * step);
  }

  // "2 tbsp", or "to taste" for an ingredient without an amount
  function amountText(recipe, name, servings) {
    var ing = recipe.ingredients.filter(function (i) { return i.n === name; })[0];
    if (!ing || !ing.q) return t("amount.taste");
    var n = scaleAmount(ing.q, recipe.servings, servings);
    var shown = ing.u === "g" || ing.u === "ml" ? roundWeight(n) : fractionText(n);
    return t("amount." + ing.u, { n: n < 17 / 16 ? 1 : 3, qty: shown });   // n only chooses "slice" or "slices": "½ slice", "1½ slices"
  }

  // cooking = { log: [{ id, date }] }. Older accounts also have fields of the lucky spin, which are not used any more.
  function cookedToday(cooking, recipeId) {
    var today = todayISO();
    return cooking.log.some(function (c) { return c.id === recipeId && c.date === today; });
  }

  /* Daily Boost: kind words, today's first. They change every day, and every second day start with
     the user's own food. Expired food is never mentioned here. */
  function boosts(items, removed) {
    var now = new Date(), day = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
    var soon = items.filter(function (it) { var d = daysLeft(it.expiry); return d >= 0 && d <= SOON_DAYS; })
      .sort(function (a, b) { return daysLeft(a.expiry) - daysLeft(b.expiry); })[0];
    var used = monthStats(removed, 0).used, own = [];
    if (soon) {
      own.push(FW.i18n.foodBoost(Math.floor(day / 2) % FW.FOOD_BOOSTS.length, soon));
    }
    if (used > 1) own.push({ emoji: "🎉", title: FW.i18n.t("boost.used"), text: FW.i18n.t("boost.usedText", { n: used }) });
    var start = day % FW.BOOSTS.length, all = FW.BOOSTS.map(function (b, i) { return FW.i18n.boost(i); });
    var general = all.slice(start).concat(all.slice(0, start));
    return day % 2 ? general.slice(0, 1).concat(own, general.slice(1)) : own.concat(general);
  }

  /* Monthly statistics: what was used well and what was not.
     removed = [{ id, name, date, how: "used" | "wasted", left: days to expiry when removed }]
     (entries saved before the statistics screen have no "left")
     offset: 0 = this month, -1 = last month. cooking = { log: [{ id, date }] } */
  function monthStats(removed, offset, cooking) {
    var now = new Date(), first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    var month = toISO(first).slice(0, 7);
    function inMonth(r) { return String(r.date).slice(0, 7) === month; }
    var all = removed.filter(inMonth), byName = {};
    all.forEach(function (r) {
      var p = byName[r.name] = byName[r.name] || { name: r.name, used: 0, wasted: 0 };
      p[r.how === "used" ? "used" : "wasted"]++;
    });
    var products = Object.keys(byName).map(function (n) { return byName[n]; });
    var used = all.filter(function (r) { return r.how === "used"; });
    var wasted = all.filter(function (r) { return r.how !== "used"; });
    return {
      label: FW.i18n.date(first, { month: "long" }),
      title: FW.i18n.date(first, { month: "long", year: "numeric" }),
      used: used.length, wasted: wasted.length, total: all.length,
      percentUsed: all.length ? Math.round(used.length / all.length * 100) : 0,
      // Used in the last days before it expired
      savedInTime: used.filter(function (r) { return r.left >= 0 && r.left <= SOON_DAYS; }).length,
      cooked: cooking ? cooking.log.filter(inMonth).length : 0,
      // Not used well: thrown away at least once. Used well: used and never thrown away.
      notUsedWell: products.filter(function (p) { return p.wasted; })
        .sort(function (a, b) { return b.wasted - a.wasted || a.used - b.used || a.name.localeCompare(b.name); }),
      usedWell: products.filter(function (p) { return !p.wasted; })
        .sort(function (a, b) { return b.used - a.used || a.name.localeCompare(b.name); })
    };
  }

  // A product of FW.PRODUCTS by its name in any of the app's languages
  function findProduct(name) {
    var s = FW.i18n.toEnglish(name);
    for (var i = 0; i < FW.PRODUCTS.length; i++) {
      if (FW.PRODUCTS[i].name.toLowerCase() === s) return FW.PRODUCTS[i];
    }
    return null;
  }

  // Products saved before storage places existed have no "place": frozen food counts as
  // being in the freezer and everything else in the fridge. The saved data isn't changed.
  function placeFor(category) { return category === "Frozen" ? "freezer" : FW.PLACES[0].id; }
  function placeOf(it) {
    var known = FW.PLACES.some(function (p) { return p.id === it.place; });
    return known ? it.place : placeFor(it.category);
  }

  return {
    SOON_DAYS: SOON_DAYS,
    cookedToday: cookedToday,
    boosts: boosts, MIN_SERVINGS: MIN_SERVINGS, MAX_SERVINGS: MAX_SERVINGS,
    clampServings: clampServings, scaleAmount: scaleAmount, amountText: amountText,
    todayISO: todayISO,
    addDays: addDays,
    daysLeft: daysLeft,
    status: status,
    daysLabel: daysLabel,
    normalize: normalize,
    dietFit: dietFit,
    scoreRecipes: scoreRecipes,
    monthStats: monthStats,
    findProduct: findProduct,
    placeFor: placeFor,
    placeOf: placeOf
  };
})();
