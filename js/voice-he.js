/* Understanding Hebrew sentences for the browser mode of the voice assistant. The result is described in js/voice-en.js.
   Hebrew notes:
   - \b doesn't work with Hebrew letters in JavaScript, so words are matched between spaces.
   - Small words are glued to the next one ("ו", "ה", "ב", "ל", "מ", "ש"): "וחלב" = and + milk. */

window.FW = window.FW || {};
FW.VOICE_LANGS = FW.VOICE_LANGS || {};

FW.VOICE_LANGS.he = (function () {
  var NUMBERS = { "אחד": 1, "אחת": 1, "שני": 2, "שתי": 2, "שניים": 2, "שתיים": 2, "זוג": 2, "שלוש": 3, "שלושה": 3, "ארבע": 4, "ארבעה": 4,
    "חמש": 5, "חמישה": 5, "שש": 6, "שישה": 6, "ששה": 6, "שבע": 7, "שבעה": 7, "שמונה": 8, "תשע": 9, "תשעה": 9, "עשר": 10, "עשרה": 10,
    "תריסר": 12, "עשרים": 20, "שלושים": 30, "ארבעים": 40, "חמישים": 50, "חצי": 0.5, "רבע": 0.25 };
  var LEAD = /^(?:(?:היי|הי|שלום|בבקשה|נא|אז|גם|רק|אני|אנחנו|עכשיו|כבר|היום|אתמול|אפשר|אוקיי|אוקי|טוב|ועכשיו) )+/;
  // Masculine, feminine and plural forms are all accepted. The first match wins.
  var VERBS = [
    ["shop", /^(?:(?:צריך|צריכה|צריכים|צריכות|רוצה|רוצים|חייב|חייבת|חייבים) (?:לקנות|להביא|לרכוש)|(?:להזכיר|תזכיר|תזכירי|תזכירו) לי (?:לקנות|להביא)|לקנות|תקנה|תקני|תקנו|(?:צריך|צריכה|צריכים|צריכות)(?! (?:ל|עזרה|משהו|.*(?:מתכון|מתכונים|רעיון|רעיונות)))|(?:חסר|חסרה|חסרים|חסרות)(?: לי| לנו)?) /],
    ["add", /^(?:קניתי|קנינו|הוספתי|הוספנו|הוסף|הוסיפי|הוסיפו|תוסיף|תוסיפי|תוסיפו|להוסיף|הוספת|הבאתי|הבאנו|קיבלתי|קיבלנו|שמתי|שמנו|שים|שימי|תשים|תשימי|לשים) /],
    ["gone", /^(?:(?:נגמר|נגמרה|נגמרו|אזל|אזלה|אזלו)(?: לי| לנו)?|סיימתי|סיימנו|גמרתי|גמרנו|חיסלתי|חיסלנו) /],
    ["wasted", /^(?:זרקתי|זרקנו|השלכתי|לזרוק|זרוק|זרקי|תזרוק|תזרקי|תזרקו) /],
    ["removed", /^(?:הסרתי|הסר|הסירי|תסיר|תסירי|תסירו|להסיר|הסרת|מחקתי|מחק|מחקי|תמחק|תמחקי|תמחקו|למחוק|מחיקת|תוריד|תורידי|להוריד) /],
    ["use", /^(?:השתמשתי|השתמשנו|אכלתי|אכלנו|שתיתי|שתינו|ניצלתי|ניצלנו|בישלתי עם|בישלנו עם) /]
  ];
  var ENDS_GONE = /^(.+) (?:נגמר|נגמרה|נגמרו|אזל|אזלה|אזלו)(?: לי| לנו)?$/;                 // "החלב נגמר"
  var STARTS_WITH_VAV = "(?!(?:וניל|וופל|וופלים|ויסקי|וודקה|ויטמין|ויטמינים|ורדים)(?: |$))";   // words where "ו" isn't "and"

  function verbOf(part) {
    var p = part.replace(LEAD, ""), m;
    for (var i = 0; i < VERBS.length; i++) {
      m = (p + " ").match(VERBS[i][1]);
      if (m) return { what: VERBS[i][0], rest: p.slice(m[0].length).trim() };
    }
    m = p.match(ENDS_GONE);
    return m ? { what: "gone", rest: m[1] } : null;
  }

  function number(word) { return word in NUMBERS ? NUMBERS[word] : parseFloat(word); }
  // "בעשרים", "ל5" -> 20, 5
  function gluedNumber(word) {
    var n = number(word);
    return isNaN(n) ? number(word.replace(/^(?:ב|ל|כ|תוך|עד)/, "")) : n;
  }

  function daysIn(s) {
    if (/מחרתיים|יומיים/.test(s)) return 2;
    if (/מחר/.test(s)) return 1;
    if (/היום/.test(s)) return 0;
    if (/שבועיים/.test(s)) return 14;
    if (/חודשיים/.test(s)) return 60;
    var m = s.match(/(\S+) (ימים|יום|שבועות|חודשים)(?: |$)/);
    if (m) return gluedNumber(m[1]) * { "ימים": 1, "יום": 1, "שבועות": 7, "חודשים": 30 }[m[2]];
    return /שבוע/.test(s) ? 7 : /חודש/.test(s) ? 30 : /יום/.test(s) ? 1 : NaN;
  }

  function known(name) { return FW.app.findProduct(name) || FW.app.findItem(name); }
  // "העגבניות", "בחלב", "מהביצים" -> without the glued letters, but only if that gives a product we know
  function bare(name) {
    if (!name || known(name)) return name;
    var m = name.match(/^(?:[בלמשו]?ה|[בלמ])(.{2,})$/);
    return m && known(m[1]) ? m[1] : name;
  }

  // "2 בקבוקי חלב במקפיא שפגים בעוד 5 ימים" -> { name, n, unit, days, place, all }
  function parseItem(s) {
    var o = {}, m;
    m = (" " + s).match(/ (?:ש|עם |ב|ו)?(?:תוקף|תוקפו|תוקפה|תוקפם|פג|פגה|פגים|פגות|יפוג|יפוגו|תפוג|תקף|תקפה|תקפים|תקפות|טוב|טובה|טובים|טובות)(?= ).*$/);
    if (m) {
      var days = daysIn(m[0]);
      if (days >= 0) { o.days = Math.round(days); s = (" " + s).slice(0, m.index).trim(); }
    }
    if (/(?:מקפיא|פריזר)/.test(s)) o.place = "freezer"; else if (/(?:^| )[בלמ]ה?מקרר/.test(s)) o.place = "fridge";
    s = (" " + s + " ").replace(/ (?:[בלמ]|מה|אל ה|מתוך ה)(?:מקפיא|פריזר|מקרר|רשימה|רשימת (?:ה)?קניות|סופר|סופרמרקט|חנות|מכולת|שוק)(?: שלי| שלנו)?(?= )/g, " ")
      .replace(/ +/g, " ").trim().replace(/(?: (?:בבקשה|היום|אתמול|עכשיו|שוב|גם|לי|לנו|תודה|לפח))+$/, "");

    s = s.replace(/^את (?:כל |שאר |יתר )?(?:ה(?=.{2}))?/, function (all) { if (/כל|שאר|יתר/.test(all)) o.all = true; return ""; });
    if (/^(?:כל|שאר|יתר) /.test(s)) { o.all = true; s = s.replace(/^\S+ ה?/, ""); }
    if (/ ה?אחרו(?:ן|נה|נים|נות)$/.test(s)) { o.all = true; s = s.replace(/ \S+$/, ""); }
    s = s.replace(/^(?:קצת|כמה|עוד|מעט) /, "");

    m = s.match(/^(חצי תריסר|אחת עשרה|אחד עשר|שתים עשרה|שתיים עשרה|שנים עשר|חמש עשרה|חמישה עשר) (.+)$/);
    if (m) {
      o.n = /תריסר/.test(m[1]) ? 6 : /^אח/.test(m[1]) ? 11 : /^ש/.test(m[1]) ? 12 : 15;
      s = m[2];
    } else {
      m = s.match(/^ב?(\d+(?:\.\d+)?|[א-ת]+) (.+)$/);
      if (m && (/\d/.test(m[1]) || m[1] in NUMBERS)) { o.n = number(m[1]); s = m[2]; }
    }
    m = (s + " ").match(/^(?:(מל|מיליליטר|מיליליטרים)|(ליטר|ליטרים|ל')|(גרם|גרמים|גר'?|ג')|(קילו|קג|קילוגרם|קילוגרמים))(?: (\d+\.\d+))? (?:של )?/);
    if (m && s.length > m[0].length) {
      o.unit = m[1] || m[2] ? "ml" : "g";
      o.n = (o.n || Number(m[5]) || 1) * (m[2] || m[4] ? 1000 : 1);
      s = s.slice(m[0].length);
    }
    s = s.replace(/^(?:בקבוק|בקבוקי|בקבוקים|קרטון|קרטוני|קרטונים|חבילה|חבילת|חבילות|שקית|שקיות|קופסה|קופסת|קופסאות|פחית|פחיות|צנצנת|צנצנות|כיכר|כיכרות|ככר|ככרות|צרור|גביע|גביעי|גביעים|כוס|כוסות|פרוסה|פרוסת|פרוסות|יחידה|יחידות) (?:של )?/, "");
    m = s.match(/^(.+) (?:אחד|אחת)$/);
    if (m) { o.n = o.n || 1; s = m[1]; }
    o.name = bare(s.replace(/^(?:של|את) /, "").trim());
    return o;
  }

  function clean(name) { return FW.i18n.fold(name).replace(/ \(.*/, "").replace(/"/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function pattern(name) { return new RegExp("(^| )[והבלמשכ]{0,3}" + clean(name) + "(?= |$)"); }

  function minutes(t) {
    if (/רבע שעה/.test(t)) return 15;
    if (/חצי שעה/.test(t)) return 30;
    var m = t.match(/(\S+) דק/);
    if (m) return gluedNumber(m[1]) || 0;
    return /(?:^| )ב?שעה(?: |$)/.test(t) ? 60 : 0;
  }

  function understand(text, mentioned) {
    var t = FW.i18n.fold(text).replace(/["!?]/g, "").replace(/(\d),(?=\d{3})/g, "$1")
      .replace(/(^| )([ובלמהשכ])[\u05BE–-](?=\S)/g, "$1$2").replace(/[\u05BE–]/g, " ")        // "ו־6" -> "ו6"
      .replace(/(\d)(מל|ליטר|גרם|קג|קילו)(?= |$)/g, "$1 $2")
      .replace(/(\d+) (ליטר|קילו) וחצי/g, function (all, n, unit) { return n + ".5 " + unit; })
      .replace(/(ליטר|קילו) וחצי/g, "$1 1.5").replace(/שום דבר/g, "כלום")
      .replace(/\s+/g, " ").trim().replace(/[.,]+$/, "");
    if (!t) return { do: "help" };
    var parts = t.split(new RegExp("\\s*(?:[.,;](?!\\d)|&)\\s*(?:ו(?=[א-ת\\d]{2}))?| (?:וגם|ואז|ועוד|פלוס) | " + STARTS_WITH_VAV + "ו(?=[א-ת]{2}|\\d)")).filter(Boolean);
    var verb = parts.length ? verbOf(parts[0]) : null, m;

    if (/רשימ(?:ה|ת)/.test(t)) {
      if (!verb || (verb.what !== "shop" && verb.what !== "add")) return { do: "list" };
      parts[0] = "לקנות " + verb.rest;
      verb = verbOf(parts[0]);
    }
    if (/(?:^| )ו?(?:לא|אל)(?= |$)/.test(t) &&
      (verb || /קני|קנו|לקנות|תקנ|הוס|להוסיף|תוסי|סיימ|גמר|זרק|זרוק|השתמש|אכל|שתי|מחק|מחוק|הסר|הסיר|תסיר/.test(t))) return { do: "none" };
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

    if (/(?:^| )(?:[שהו]?(?:פג|פגה|פגים|פגות|יפוג|יפוגו)|לפוג|ה?תוקף|מתקלקל|מתקלקלים|להתקלקל|יתקלקל)(?= |$)/.test(t) ||
      /להשתמש .*(?:קודם|בקרוב|מהר|ראשון)/.test(t)) return { do: "expiring" };

    m = t.match(/(?:מתכון (?:של |עבור |ל)|איך (?:מכינים|עושים|מבשלים|להכין|לעשות|לבשל|אפשר להכין|אני (?:מכין|מכינה|עושה)) )(?:את )?(.+)/);
    if (m && !/^(?:ארוחת|ארוחה|היום|הערב|ערב|צהריים|בוקר|הבשל|משהו)/.test(m[1])) return { do: "recipe", name: m[1].replace(/^ה(?=.{3})/, "") };

    if (/לבשל|מבשלים|להכין|מכינים|לאכול|אוכלים|מתכו|ארוח|רעב|צמחוני|טבעוני|גלוטן/.test(t)) {
      var no = [];
      var rest = t.replace(/(?:^| )(?:בלי|ללא) (?!גלוטן)(\S+)/g, function (all, word) { no.push(word); return " "; });
      return { do: "suggest", vegan: /טבעוני/.test(t), gluten_free: /גלוטן/.test(t), max_minutes: minutes(t),
        vegetarian: /צמחוני/.test(t) || no.indexOf("בשר") !== -1, ready_only: /מוכן|מוכנים|חסר/.test(t),
        using: mentioned(rest), without: mentioned(no.join(" ")) };
    }

    if (/לקנות|קניות/.test(t)) return { do: "list" };
    if (/^(?:מה|תראה|תראי|הראה|הצג|להציג|להראות)(?: .*)? (?:יש|במקרר|במקפיא|בפריזר|המקרר|נשאר)(?: |$)/.test(t)) return { do: "fridge" };

    m = t.replace(LEAD, "").match(/^(?:חיפוש(?: של)?|חפש|חפשי|תחפש|תחפשי|תחפשו|לחפש|מצא|תמצא|תמצאי|למצוא|איפה(?: יש)?|(?:האם )?יש(?: לי| לנו| עוד)*|כמה|הצג|להציג|הראה|תראה לי|תראי לי) (.+)/);
    var term = m ? parseItem(m[1].replace(/ (?:יש|נשאר|נשארה|נשארו|נמצא|נמצאת|נמצאים|נמצאות)(?: .*)?$/, "")).name
      : mentioned(t).length && t.split(" ").length < 5 ? parseItem(t.replace(LEAD, "")).name : "";
    return term ? { do: "search", name: term } : { do: "unknown" };
  }

  return { understand: understand, pattern: pattern, names: Object.keys(FW.LANGS.he.aliases) };
})();
