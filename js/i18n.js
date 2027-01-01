/* FridgeWise languages. The texts are in js/lang-en.js, js/lang-he.js and so on, one file per language,
   and each file adds itself to FW.LANGS. This file picks the language and puts the texts on the page.

   The choice is saved on this device under "fridgewise.lang", apart from the fridge data: changing the
   language never touches the user's products. Saved categories, units and places stay English ids
   ("Dairy", "units", "fridge") and are only translated when shown. Product names are shown as saved.

   In HTML:  <b data-i18n="key">English text</b>
             <input data-i18n-attr="placeholder:key; aria-label:key"> */

window.FW = window.FW || {};

FW.i18n = (function () {
  var KEY = "fridgewise.lang", DEFAULT = "en";
  var listeners = [], names = null;
  var lang = saved() || DEFAULT;

  function saved() {
    try {
      var v = localStorage.getItem(KEY);
      return v && Object.prototype.hasOwnProperty.call(FW.LANGS, v) ? v : null;
    } catch (e) { return null; }
  }
  function cur() { return FW.LANGS[lang]; }
  function own(map, key) { return map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined; }

  /* ---------- Texts ---------- */
  function pluralForm(n, locale) {
    try { return new Intl.PluralRules(locale).select(n); } catch (e) { return n === 1 ? "one" : "other"; }
  }

  // Text in the other writing direction (an English product name in a Hebrew sentence) is isolated,
  // so its brackets and numbers don't jump to the wrong side.
  function isolate(v) {
    if (v.indexOf("\u2068") !== -1) return v;   // a list whose names are already isolated
    var hasRtl = /[\u0590-\u08FF]/.test(v), hasLtr = /[A-Za-z]/.test(v);
    return (cur().dir === "rtl" ? hasLtr : hasRtl) ? "\u2068" + v + "\u2069" : v;
  }

  // A text is a string, or { one, two, other } chosen by the number n. {name} is replaced by params.name.
  function fill(key, params, change) {
    var from = cur(), text = own(from.strings, key);
    if (text === undefined) { from = FW.LANGS[DEFAULT]; text = own(from.strings, key); }
    if (text === undefined) return key;
    if (typeof text === "object") text = text[pluralForm(params.n, from.locale)] || text.other;
    return text.replace(/\{(\w+)\}/g, function (all, name) {
      var v = own(params, name);
      return v === undefined ? all : change(String(v));
    });
  }
  function t(key, params) { return fill(key, params || {}, isolate); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // The same for innerHTML: the text itself may hold tags such as <b>, and the params are escaped.
  function html(key, params) { return fill(key, params || {}, function (v) { return esc(isolate(v)); }); }

  function isolated(items) { return items.map(function (s) { return isolate(String(s)); }); }
  function commas(items) { return isolated(items).join(", "); }   // "a, b, c"
  function list(items) {                                       // "a, b and c"
    items = isolated(items);
    if (items.length < 2) return items.join("");
    var last = items[items.length - 1], and = cur().and;
    return items.slice(0, -1).join(", ") + (typeof and === "function" ? and(last) : and) + last;
  }

  /* ---------- The app's own content (js/data.js is in English) ---------- */
  function category(id) { return own(cur().categories, id) || id; }
  function product(name) { return own(cur().products, name) || name; }
  function ingredient(name) { return own(cur().ingredients, name) || name; }
  function recipe(r) {
    var tr = own(cur().recipes, r.id);
    return { name: (tr && tr.name) || r.name, steps: (tr && tr.steps) || r.steps };
  }
  function boost(i) {
    var b = FW.BOOSTS[i], tr = (cur().boosts || [])[i] || b;
    return { emoji: b.emoji, title: tr.title, text: tr.text };
  }
  // item: the product to eat soon. It replaces {name}.
  function foodBoost(i, item) {
    var tr = (cur().foodBoosts || [])[i] || FW.FOOD_BOOSTS[i];
    return { food: item, title: tr.title.split("{name}").join(isolate(item.name)), text: tr.text };
  }

  // Spelling differences that don't matter: Hebrew quotes and vowel marks
  function fold(s) {
    return String(s || "").toLowerCase().trim().replace(/\s+/g, " ")
      .replace(/[\u05F3\u2019\u2018]/g, "'").replace(/[\u05F4\u201D\u201C]/g, '"').replace(/[\u0591-\u05C7]/g, "");
  }

  // A product or ingredient name in any language -> its English name in lowercase ("חלב" -> "milk").
  // Names it doesn't know come back as they are.
  function toEnglish(name) {
    if (!names) {
      names = {};
      Object.keys(FW.LANGS).forEach(function (code) {
        var l = FW.LANGS[code], k;
        for (k in l.aliases) names[fold(k)] = l.aliases[k];
        for (k in l.ingredients) names[fold(l.ingredients[k])] = k;
        for (k in l.products) names[fold(l.products[k])] = k.toLowerCase();
      });
    }
    var s = fold(name);
    return own(names, s) || s;
  }

  function date(d, options) {
    try { return d.toLocaleDateString(cur().locale, options); } catch (e) { return d.toLocaleDateString(); }
  }

  /* ---------- The page ---------- */
  function apply() {
    var root = document.documentElement;
    root.lang = lang;
    root.dir = cur().dir;
    Array.prototype.forEach.call(document.querySelectorAll("[data-i18n]"), function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-i18n-attr]"), function (el) {
      el.getAttribute("data-i18n-attr").split(";").forEach(function (pair) {
        var p = pair.split(":");
        el.setAttribute(p[0].trim(), t(p[1].trim()));
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-lang]"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang);
    });
    root.classList.remove("lang-wait");
  }

  function show(code) {
    if (code === lang || !own(FW.LANGS, code)) return;
    lang = code;
    apply();
    listeners.forEach(function (fn) { fn(); });
  }
  function set(code) {
    if (own(FW.LANGS, code)) try { localStorage.setItem(KEY, code); } catch (e) {}
    show(code);
  }

  /* ---------- Start ---------- */
  // Every <div data-lang-options> gets a button for each language, named in that language.
  // data-lang-options="short" shows the short name ("EN"), and screen readers still get the full one.
  Array.prototype.forEach.call(document.querySelectorAll("[data-lang-options]"), function (box) {
    var short = box.getAttribute("data-lang-options") === "short";
    box.innerHTML = Object.keys(FW.LANGS).map(function (code) {
      var l = FW.LANGS[code];
      return '<button type="button" data-lang="' + code + '" lang="' + code + '" aria-pressed="false"' +
        (short ? ' aria-label="' + esc(l.name) + '"' : '') + '>' + esc((short && l.short) || l.name) + '</button>';
    }).join("");
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-lang]");
    if (b) set(b.getAttribute("data-lang"));
  });
  // Changed in another tab
  window.addEventListener("storage", function (e) { if (e.key === KEY || e.key === null) show(saved() || DEFAULT); });

  // The browser's own "fill in this field" messages follow the browser's language, not the app's
  document.addEventListener("invalid", function (e) {
    var el = e.target, v = el.validity;
    if (!v || v.customError) return;
    el.setCustomValidity(t(v.valueMissing ? (el.type === "date" ? "form.date" : "form.required") : "form.invalid"));
  }, true);
  function clearMessage(el) { if (el && el.setCustomValidity) el.setCustomValidity(""); }
  document.addEventListener("input", function (e) { clearMessage(e.target); }, true);
  // Also before each new check, because a value can be filled in by a button. Enter clicks the submit button too.
  document.addEventListener("click", function (e) {
    var b = e.target.closest('button[type="submit"]');
    if (b && b.form) Array.prototype.forEach.call(b.form.elements, clearMessage);
  }, true);

  apply();

  return {
    t: t, html: html, list: list, commas: commas,
    category: category, product: product, ingredient: ingredient, recipe: recipe, boost: boost, foodBoost: foodBoost,
    toEnglish: toEnglish, fold: fold, date: date,
    lang: function () { return lang; },
    locale: function () { return cur().locale; },
    speech: function () { return cur().speech; },
    englishName: function () { return cur().englishName; },
    set: set,
    onChange: function (fn) { listeners.push(fn); }
  };
})();
