/* FridgeWise settings sheet: accessibility (IS 5568 / WCAG 2.0 AA). The language buttons in it belong to js/i18n.js.
   Settings are classes on <html> (a11y-big, a11y-contrast, a11y-still, a11y-links),
   saved on this device under "fridgewise.a11y". */
(function () {
  var KEY = "fridgewise.a11y";
  var OPTIONS = ["big", "contrast", "still", "links"];
  var settings = {};

  try { settings = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { settings = {}; }

  function apply() {
    var root = document.documentElement;
    OPTIONS.forEach(function (k) {
      root.classList.toggle("a11y-" + k, !!settings[k]);
      var b = document.querySelector('[data-a11y="' + k + '"]');
      if (b) b.setAttribute("aria-checked", settings[k] ? "true" : "false");
    });
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
  }

  apply();

  var dialog = document.getElementById("a11y-dialog");
  if (!dialog) return;

  document.getElementById("a11y-btn").addEventListener("click", function () { dialog.showModal(); });
  document.getElementById("a11y-close").addEventListener("click", function () { dialog.close(); });
  dialog.addEventListener("click", function (e) {
    if (e.target === dialog) { dialog.close(); return; }
    var b = e.target.closest("[data-a11y]");
    if (!b) return;
    var k = b.getAttribute("data-a11y");
    settings[k] = !settings[k];
    save();
    apply();
  });
  document.getElementById("a11y-reset").addEventListener("click", function () {
    settings = {};
    save();
    apply();
  });
})();
