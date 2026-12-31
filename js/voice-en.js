/* Understanding English sentences for the browser mode of the voice assistant (js/voice.js).
   understand(text, mentioned) turns a sentence into what to do, without doing it:
     { do: "change", parts: [{ what, name, n, unit, days, place, all }] }
         what: "add", "shop" (shopping list), "use", "gone" (finished), "wasted" (thrown away) or "removed"
     { do: "suggest", vegan, gluten_free, vegetarian, max_minutes, ready_only, using, without }
     { do: "recipe", name }   { do: "search", name }
     { do: "expiring" }   { do: "fridge" }   { do: "list" } (open the shopping list)
     { do: "none" } (a sentence with "not")   { do: "help" }   { do: "unknown" }
   mentioned(t) gives the known products in the text. pattern(name) finds one product name in the text.
   A file for another language needs the same two functions, under its code in FW.VOICE_LANGS. */

window.FW = window.FW || {};
FW.VOICE_LANGS = FW.VOICE_LANGS || {};

FW.VOICE_LANGS.en = (function () {
  var NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, half: 0.5 };
  var LEAD = /^(?:(?:hey|hi|ok|okay|please|also|so|can you|could you|i've|i have|i'm|i am|we've|we have|we're|we are|i|we|just|now|already|fridgewise) )+/;
  // What a part of a sentence asks for, by how it starts. The first match wins.
  var VERBS = [
    ["shop", /^(?:(?:remind me|need|want|have) to (?:buy|get)|buy|need(?! (?:to|help|something)\b| .*\b(?:recipes?|ideas?)\b)) /],
    ["add", /^(?:bought|got|purchased|picked up|add|added|put) /],
    ["gone", /^(?:finished|used up|ate up|ran out of|out of) /],
    ["wasted", /^(?:threw away|threw out|threw|throw away|throw out) /],
    ["removed", /^(?:removed?|deleted?) /],   // not counted in the monthly summary
    ["use", /^(?:used|ate|drank|cooked with) /]
  ];

  function verbOf(part) {
    var p = part.replace(LEAD, "");
    for (var i = 0; i < VERBS.length; i++) {
      var m = (p + " ").match(VERBS[i][1]);
      if (m) return { what: VERBS[i][0], rest: p.slice(m[0].length).trim() };
    }
    return null;
  }

  function number(word) { return word in NUMBERS ? NUMBERS[word] : parseFloat(word); }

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

  function pattern(name) {
    var w = name.toLowerCase().replace(/ \(.*/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var one = /s$/.test(w) ? "|" + w.replace(/oes$/, "o").replace(/s$/, "") : "";
    return new RegExp("(^| )(?:" + w + one + ")(?= |$)");
  }

  function understand(text, mentioned) {
    var t = String(text || "").toLowerCase().replace(/’/g, "'").replace(/[“”"!?]/g, "").replace(/(\d),(?=\d{3})/g, "$1")
      .replace(/(\d)(ml|l|gr?|kg)\b/g, "$1 $2").replace(/\s+/g, " ").trim().replace(/[.,]+$/, "");
    if (!t) return { do: "help" };
    var parts = t.split(/\s*(?:[.,;](?!\d)|\band\b|\bplus\b|\bthen\b|&)\s*/).filter(Boolean);
    var verb = parts.length ? verbOf(parts[0]) : null, m;

    if (/\b(?:shopping|grocery) list\b/.test(t)) {
      if (!verb || (verb.what !== "shop" && verb.what !== "add")) return { do: "list" };
      parts[0] = "buy " + verb.rest;
      verb = verbOf(parts[0]);
    }
    if (/\b(?:not|never|\w+n't)\b/.test(t) && (verb || /\b(?:buy|bought|get|add|finish|use|eat|drink|throw|remove|delete)\b/.test(t))) return { do: "none" };
    if (verb) {
      var what = null;
      return { do: "change", parts: parts.map(function (part) {
        var v = verbOf(part);
        if (v) what = v.what;
        var item = parseItem(v ? v.rest : part.replace(LEAD, ""));
        item.what = what;
        return item;
      }) };
    }

    if (/\b(?:expir\w*|go(?:ing)? (?:bad|off)|use (?:up )?(?:first|soon))\b/.test(t)) return { do: "expiring" };

    m = t.match(/\b(?:recipe for|how (?:do i|do we|can i|can we|to) (?:make|cook)) (?:an? |the )?(.+)/);
    if (m) return { do: "recipe", name: m[1] };

    if (/\b(?:cook|make|eat|recipes?|breakfast|lunch|dinner|meals?|hungry|vegetarian|veggie|vegan|gluten)\b/.test(t)) {
      m = t.match(/(\S+) min/);
      return { do: "suggest", vegan: /\bvegan\b/.test(t), gluten_free: /\bgluten\b/.test(t), max_minutes: m ? number(m[1]) || 0 : 0,
        vegetarian: /\b(?:vegetarian|veggie)\b/.test(t), ready_only: /\bready\b|\bmissing\b/.test(t), using: mentioned(t) };
    }

    if (/\bbuy\b/.test(t)) return { do: "list" };
    if (/^(?:what|show|list)\b.*\b(?:fridge|freezer|have)\b/.test(t)) return { do: "fridge" };

    m = t.replace(LEAD, "").match(/^(?:search(?: for)?|find|look for|show(?: me)?|where(?:'s| is| are)|do (?:i|we) have(?: any)?|(?:is|are) there(?: any)?|how (?:much|many)) (.+)/);
    var term = m ? parseItem(m[1].replace(/ (?:(?:do|have) (?:i|we)(?: have| got)?|(?:is|are) (?:there|left)|left)\b.*$/, "")).name : mentioned(t).length ? parseItem(t.replace(LEAD, "")).name : "";
    return term ? { do: "search", name: term } : { do: "unknown" };
  }

  return { understand: understand, pattern: pattern };
})();
