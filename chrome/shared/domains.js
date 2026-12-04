/* global ANIMEPAHE_ASSISTANT, browser */
(function initDomains(globalScope) {
  "use strict";

  if (globalScope.ANIMEPAHE_DOMAINS) {
    return;
  }

  var APP = ANIMEPAHE_ASSISTANT;
  var storageKey = APP.STORAGE_KEYS.CUSTOM_DOMAINS;
  var labels = Object.freeze({
    ANIMEPAHE: "AnimePahe",
    PAHE: "Pahe redirect",
    KWIK: "Kwik download"
  });

  function parseWebUrl(value) {
    try {
      var url = new URL(value);
      if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
        return url;
      }
    } catch (error) {
      // The caller handles invalid URLs.
    }
    return null;
  }

  function matchesHost(host, root) {
    return host === root || host.endsWith("." + root);
  }

  function builtinKind(url) {
    if (!url) {
      return "";
    }
    return Object.keys(APP.HOST_RULES).find(function(kind) {
      return APP.HOST_RULES[kind].some(function(root) {
        return matchesHost(url.hostname, root);
      });
    }) || "";
  }

  function customOrigin(value) {
    var input = typeof value === "string" ? value.trim() : "";
    var url = parseWebUrl(input);
    var dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    if (!/^https?:\/\/[^/?#\s]/i.test(input) || input.includes("\\") || !url
      || url.port || url.hostname.length > 253 || !dnsName.test(url.hostname)) {
      throw new Error("Enter a domain name or an HTTP(S) URL with no custom port or credentials.");
    }
    return url.origin;
  }

  function permissionFor(origin) {
    return { origins: [customOrigin(origin) + "/*"] };
  }

  function isKind(kind) {
    return Object.prototype.hasOwnProperty.call(labels, kind);
  }

  function customKind(entry) {
    // Entries saved before website roles were introduced were all AnimePahe sites.
    return entry.kind === undefined ? "ANIMEPAHE" : entry.kind;
  }

  async function readCustom() {
    var stored = (await browser.storage.local.get(storageKey))[storageKey];
    if (stored === undefined) {
      return [];
    }
    if (!Array.isArray(stored)) {
      throw new Error("The saved domain settings could not be read.");
    }
    return stored;
  }

  async function requireCustomAccess(url) {
    var entries = await readCustom();
    var entry = entries.find(function(item) { return item && item.origin === url.origin; });
    if (!entry || entry.enabled !== true) {
      throw new Error("Enable " + url.origin + " in Domain settings to use it.");
    }
    if (!await browser.permissions.contains(permissionFor(entry.origin))) {
      throw new Error("Allow access to " + url.origin + " in Domain settings.");
    }
    var kind = customKind(entry);
    if (!isKind(kind)) {
      throw new Error("Choose a supported website type for " + url.origin + ".");
    }
    return kind;
  }

  globalScope.ANIMEPAHE_DOMAINS = Object.freeze({
    labels: labels,
    isKind: isKind,
    customKind: customKind,
    parseWebUrl: parseWebUrl,
    builtinKind: builtinKind,
    customOrigin: customOrigin,
    permissionFor: permissionFor,
    readCustom: readCustom,
    requireCustomAccess: requireCustomAccess
  });
})(globalThis);
