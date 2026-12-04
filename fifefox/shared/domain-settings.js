/* global browser, ANIMEPAHE_ASSISTANT, ANIMEPAHE_DOMAINS */
(function domainSettings() {
  "use strict";

  var APP = ANIMEPAHE_ASSISTANT;
  var DOMAINS = ANIMEPAHE_DOMAINS;
  var section = document.getElementById("domain-settings");
  section.insertAdjacentHTML("beforeend", `
      <summary>Domain settings</summary>
      <p>If AnimePahe or one of its download sites moves to a new domain, add it here to keep using the extension without waiting for an update.</p>
      <form id="domain-add-form">
        <label for="domain-kind">Site</label>
        <select id="domain-kind" name="domainKind"></select>
        <label for="domain-input">Domain or URL</label>
        <input id="domain-input" type="text" inputmode="url" placeholder="example.com" spellcheck="false" autocomplete="off">
        <button type="submit">Add and allow</button>
      </form>
      <p id="domain-message" class="info-message" role="status"></p>
      <h2>Alternate domains</h2>
      <ul id="custom-domains" class="domain-list"></ul>
      <h2>Default domains</h2>
      <ul id="builtin-domains" class="domain-list"></ul>
  `);
  var form = document.getElementById("domain-add-form");
  var input = document.getElementById("domain-input");
  var kindSelect = document.getElementById("domain-kind");
  var customList = document.getElementById("custom-domains");
  var message = document.getElementById("domain-message");
  var entries = [];
  var refreshId = 0;
  var busy = false;
  var loaded = false;
  var addButton = form.querySelector("button");

  var builtinList = document.getElementById("builtin-domains");
  Object.entries(DOMAINS.labels).forEach(function(pair) {
    var kind = pair[0];
    var label = pair[1];
    var option = document.createElement("option");
    option.value = kind;
    option.textContent = label;
    kindSelect.appendChild(option);
    APP.HOST_RULES[kind].forEach(function(host) {
      var row = document.createElement("li");
      row.textContent = host + " · " + label;
      builtinList.appendChild(row);
    });
  });
  addButton.disabled = true;

  function button(label, origin, operation) {
    var element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.setAttribute("aria-label", label + " " + origin);
    element.disabled = busy;
    element.addEventListener("click", function() { void change(operation, origin); });
    return element;
  }

  async function refresh() {
    var id = ++refreshId;
    var saved = await DOMAINS.readCustom();
    var rows = await Promise.all(saved.map(async function(entry) {
      var row = document.createElement("li");
      var allowed = await browser.permissions.contains(DOMAINS.permissionFor(entry.origin));
      var status = entry.enabled ? (allowed ? "Enabled" : "Access needed") : "Disabled";
      var kind = DOMAINS.customKind(entry);
      var label = DOMAINS.isKind(kind) ? DOMAINS.labels[kind] : "Unknown website type";
      row.textContent = entry.origin + " · " + label + " · " + status;
      var actions = document.createElement("div");
      actions.className = "domain-actions";
      if (entry.enabled) {
        actions.appendChild(button("Disable", entry.origin, "disable"));
      }
      if (!entry.enabled || !allowed) {
        actions.appendChild(button(allowed ? "Enable" : "Allow access", entry.origin, "enable"));
      }
      actions.appendChild(button("Remove", entry.origin, "remove"));
      row.appendChild(actions);
      return row;
    }));
    if (id !== refreshId) {
      return;
    }
    if (!rows.length) {
      var empty = document.createElement("li");
      empty.textContent = "No alternate domains added.";
      rows.push(empty);
    }
    entries = saved;
    customList.replaceChildren.apply(customList, rows);
    loaded = true;
    addButton.disabled = busy;
  }

  function showError(error) {
    message.textContent = error && error.message ? error.message : String(error);
  }

  function inputOrigin(value) {
    var text = value.trim();
    if (!text) {
      throw new Error("Enter a domain or URL.");
    }
    return DOMAINS.customOrigin(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text);
  }

  async function change(operation, value) {
    if (busy || !loaded) {
      return;
    }
    busy = true;
    addButton.disabled = true;
    customList.querySelectorAll("button").forEach(function(element) { element.disabled = true; });
    try {
      var origin = operation === "add" ? inputOrigin(value) : DOMAINS.customOrigin(value);
      var kind = kindSelect.value;
      if (operation === "add" && (DOMAINS.builtinKind(DOMAINS.parseWebUrl(origin))
        || entries.some(function(entry) { return entry.origin === origin; }))) {
        throw new Error("This website is already listed.");
      }

      if (operation === "add" || operation === "enable") {
        // Invoke request directly from the user's gesture, before any asynchronous checks.
        if (!await browser.permissions.request(DOMAINS.permissionFor(origin))) {
          message.textContent = "Access was declined. Domain settings are unchanged.";
          return;
        }
      }

      var response = await browser.runtime.sendMessage({
        type: APP.MSG.CHANGE_CUSTOM_DOMAIN,
        payload: { operation: operation, origin: origin, kind: kind }
      });
      if (!response || !response.ok) {
        throw new Error((response && response.error) || "Could not save domain settings.");
      }
      if (operation === "add") {
        input.value = "";
      }
      message.textContent = response.notice || "Domain settings saved.";
    } catch (error) {
      showError(error);
    } finally {
      busy = false;
      addButton.disabled = false;
      customList.querySelectorAll("button").forEach(function(element) { element.disabled = false; });
      await refresh().catch(showError);
    }
  }

  function refreshIfOpen() {
    if (section.open) {
      void refresh().catch(showError);
    }
  }

  form.addEventListener("submit", function(event) {
    event.preventDefault();
    void change("add", input.value);
  });
  section.addEventListener("toggle", refreshIfOpen);
  browser.storage.onChanged.addListener(function(changes, area) {
    if (area === "local" && changes[APP.STORAGE_KEYS.CUSTOM_DOMAINS]) {
      refreshIfOpen();
    }
  });
  browser.permissions.onAdded.addListener(refreshIfOpen);
  browser.permissions.onRemoved.addListener(refreshIfOpen);
})();
