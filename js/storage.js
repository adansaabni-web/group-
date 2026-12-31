/* FridgeWise local storage (spec §11: v1 keeps data on the device). */

window.FW = window.FW || {};

FW.storage = (function () {
  var KEY = "fridgewise.v1";

  function empty() {
    return { items: [], lastUpdated: null };
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return empty();
      var data = JSON.parse(raw);
      if (!data || !Array.isArray(data.items)) return empty();
      return data;
    } catch (e) {
      return empty();
    }
  }

  // keepDate: for changes that say nothing about what is in the fridge
  function save(state, keepDate) {
    if (!keepDate) state.lastUpdated = new Date().toISOString();
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      if (FW.account) FW.account.changed();   // js/account.js saves it to the server
      return true;
    } catch (e) {
      return false;
    }
  }

  return { load: load, save: save };
})();
