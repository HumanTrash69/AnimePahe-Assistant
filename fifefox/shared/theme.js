/* global browser, ANIMEPAHE_ASSISTANT */
(function extensionTheme() {
  "use strict";

  var storageKey = ANIMEPAHE_ASSISTANT.STORAGE_KEYS.THEME;
  var preferred = "light";
  var saved = "light";
  var select = null;
  var message = null;
  var receivedChange = false;
  var saving = false;

  function normalize(value) {
    return ["light", "animepahe", "dark"].includes(value) ? value : "light";
  }

  function apply(value) {
    preferred = normalize(value);
    document.documentElement.dataset.theme = preferred;
    if (select) {
      select.value = preferred;
    }
  }

  browser.storage.onChanged.addListener(function(changes, area) {
    if (area === "local" && changes[storageKey]) {
      receivedChange = true;
      saved = normalize(changes[storageKey].newValue);
      apply(saved);
    }
  });

  var ready = browser.storage.local.get(storageKey).then(function(result) {
    if (!receivedChange) {
      saved = normalize(result[storageKey]);
      apply(saved);
    }
  }).catch(function(error) {
    console.warn("Could not load theme preference:", error);
    if (!receivedChange) {
      apply("light");
    }
  });

  document.addEventListener("DOMContentLoaded", async function() {
    select = document.getElementById("theme-select");
    message = document.getElementById("theme-message");
    await ready;
    select.value = preferred;
    select.disabled = false;

    select.addEventListener("change", async function() {
      if (saving) {
        return;
      }
      saving = true;
      select.disabled = true;
      message.textContent = "";
      var value = normalize(select.value);
      apply(value);
      try {
        await browser.storage.local.set({ [storageKey]: value });
      } catch (error) {
        apply(saved);
        message.textContent = "Could not save the theme.";
      } finally {
        saving = false;
        select.disabled = false;
      }
    });
  }, { once: true });
})();
