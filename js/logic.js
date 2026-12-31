/* FridgeWise core logic: expiry status, ingredient matching and recipe scoring.
   Pure functions only — no DOM access. */

window.FW = window.FW || {};

FW.logic = (function () {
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
    if (d === Infinity) return "No date";
    if (d < -1) return "Expired " + (-d) + " days ago";
    if (d === -1) return "Expired yesterday";
    if (d === 0) return "Expires today";
    if (d === 1) return "Expires tomorrow";
    return d + " days left";
  }

  function normalize(name) {
    var s = String(name || "").toLowerCase().trim().replace(/\s+/g, " ");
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
  function scoreRecipes(items, diets) {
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

      if (have.length === 0) return; // nothing from the fridge is used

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

  // cooking = { log: [{ id, date }] }. Older accounts also have fields of the lucky spin, which are not used any more.
  function cookedToday(cooking, recipeId) {
    var t = todayISO();
    return cooking.log.some(function (c) { return c.id === recipeId && c.date === t; });
  }

  /* Daily Boost: today's ideas, the best one first. Food that is about to expire always leads;
     the other ideas about the fridge lead every second day, so they don't repeat daily. */
  function boosts(items, removed) {
    var now = new Date(), day = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
    var byDate = items.slice().sort(function (a, b) { return daysLeft(a.expiry) - daysLeft(b.expiry); });
    var soon = byDate.filter(function (it) { var d = daysLeft(it.expiry); return d >= 0 && d <= SOON_DAYS; })[0];
    var old = byDate.filter(function (it) { return daysLeft(it.expiry) < 0; })[0];
    var waste = monthStats(removed, 0).notUsedWell.filter(function (p) { return p.wasted > 1; })[0];
    var first = [], own = [];
    if (soon) first.push({ emoji: "⏰", title: "Use this first: " + soon.name, text: daysLabel(soon.expiry) + ". Find a recipe below that uses it." });
    if (old) own.push({ emoji: "🔎", title: "Check your fridge: " + old.name, text: "Its date has passed. Remove it, so your list shows only good food." });
    if (waste) own.push({ emoji: "🛒", title: "Buy less next time: " + waste.name, text: "You threw it away " + waste.wasted + " times this month. A smaller amount may be enough." });
    var start = day % FW.BOOSTS.length, general = FW.BOOSTS.slice(start).concat(FW.BOOSTS.slice(0, start));
    return first.concat(day % 2 ? general.concat(own) : own.concat(general));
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
      label: first.toLocaleDateString("en-GB", { month: "long" }),
      title: first.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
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

  function findProduct(name) {
    var s = String(name || "").toLowerCase().trim();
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
    boosts: boosts,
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
