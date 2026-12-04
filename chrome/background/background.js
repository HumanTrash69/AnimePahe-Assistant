/* global browser, ANIMEPAHE_ASSISTANT, ANIMEPAHE_DOMAINS, ANIMEPAHE_EPISODES */
(function backgroundController() {
  "use strict";

  var APP = ANIMEPAHE_ASSISTANT;
  var DOMAINS = ANIMEPAHE_DOMAINS;

  if (!APP) {
    throw new Error("Missing shared constants.");
  }

  function PauseSignal(message) {
    this.name = "PauseSignal";
    this.message = message || "Paused";
  }
  PauseSignal.prototype = Object.create(Error.prototype);

  function StopSignal(message) {
    this.name = "StopSignal";
    this.message = message || "Stopped";
  }
  StopSignal.prototype = Object.create(Error.prototype);

  var state = {
    automation: createDefaultAutomationState(),
    recentAnime: []
  };

  var processingPromise = null;
  var claimedDownloadIds = {};
  var domainChanges = Promise.resolve();
  var contentFiles = browser.runtime.getManifest().content_scripts[0].js;
  var queueAlarm = "animepahe-queue-recovery";
  var sessionKey = "animepahe_chrome_session";

  function createDefaultAutomationState() {
    return {
      status: APP.STATUS.IDLE,
      waitReason: null,
      config: null,
      queue: [],
      totalCount: 0,
      completed: [],
      failed: [],
      current: null,
      logs: [],
      startedAt: null,
      updatedAt: nowIso()
    };
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function deepCopy(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function sleep(ms) {
    return new Promise(function(resolve) {
      setTimeout(resolve, ms);
    });
  }

  function randomBetween(min, max) {
    var low = Math.max(0, Number(min) || 0);
    var high = Math.max(low, Number(max) || low);
    return Math.floor(Math.random() * (high - low + 1)) + low;
  }

  function addLog(level, message) {
    var entry = {
      at: nowIso(),
      level: level,
      message: message
    };
    state.automation.logs.unshift(entry);
    if (state.automation.logs.length > APP.LIMITS.MAX_LOG_ITEMS) {
      state.automation.logs.length = APP.LIMITS.MAX_LOG_ITEMS;
    }
  }

  function toErrorMessage(error) {
    if (!error) {
      return "Unknown error";
    }
    if (typeof error === "string") {
      return error;
    }
    if (error.message) {
      return error.message;
    }
    return String(error);
  }

  function sanitizeUrl(input) {
    if (!input || typeof input !== "string") {
      return "";
    }
    try {
      return new URL(input.trim()).toString();
    } catch (error) {
      return "";
    }
  }

  function sanitizeJobEntry(entry, index) {
    var animeUrl = sanitizeUrl(entry && entry.animeUrl);
    var animeTitle = (entry && entry.animeTitle ? String(entry.animeTitle) : "").trim();
    var downloadAll = entry && entry.downloadAll === true;
    var episodeFrom = downloadAll ? 1 : Number(entry && entry.episodeFrom);
    var episodeTo = downloadAll ? 1 : Number(entry && entry.episodeTo);
    var preferEnglishDub = !!(entry && entry.preferEnglishDub);

    if (!animeUrl) {
      throw new Error("AnimePahe URL is required for queue item #" + (index + 1) + ".");
    }
    if (!Number.isSafeInteger(episodeFrom) || !Number.isSafeInteger(episodeTo) || episodeFrom <= 0 || episodeTo <= 0) {
      throw new Error("Episode range must be positive integers for queue item #" + (index + 1) + ".");
    }
    if (episodeFrom > episodeTo) {
      throw new Error("Episode start must be <= episode end for queue item #" + (index + 1) + ".");
    }

    return {
      animeUrl: animeUrl,
      animeTitle: animeTitle,
      episodeFrom: episodeFrom,
      episodeTo: episodeTo,
      downloadAll: downloadAll,
      includeSpecials: entry.includeSpecials !== false,
      websiteNumbers: entry.websiteNumbers === true,
      preferEnglishDub: preferEnglishDub
    };
  }

  function sanitizeStartPayload(payload) {
    var minDelayMs = Number(payload && payload.minDelayMs);
    var maxDelayMs = Number(payload && payload.maxDelayMs);
    var maxRetries = Number(payload && payload.maxRetries);
    var preferredQuality = (payload && payload.preferredQuality ? String(payload.preferredQuality) : APP.DEFAULTS.PREFERRED_QUALITY).trim();
    var rawJobs = Array.isArray(payload && payload.jobs) ? payload.jobs : [payload];
    var jobs = [];

    rawJobs.forEach(function(entry, index) {
      var item = sanitizeJobEntry(entry, index);
      jobs.push(item);
    });

    if (!jobs.length) {
      throw new Error("Queue is empty. Add at least one anime.");
    }

    if (!Number.isFinite(minDelayMs) || minDelayMs < 200) {
      minDelayMs = APP.DEFAULTS.MIN_DELAY_MS;
    }
    if (!Number.isFinite(maxDelayMs) || maxDelayMs < minDelayMs) {
      maxDelayMs = Math.max(minDelayMs, APP.DEFAULTS.MAX_DELAY_MS);
    }
    if (!Number.isFinite(maxRetries) || maxRetries < 0) {
      maxRetries = APP.DEFAULTS.MAX_RETRIES;
    }

    return {
      jobs: jobs,
      minDelayMs: Math.floor(minDelayMs),
      maxDelayMs: Math.floor(maxDelayMs),
      maxRetries: Math.floor(maxRetries),
      preferredQuality: preferredQuality || APP.DEFAULTS.PREFERRED_QUALITY
    };
  }

  function isPaheWinUrl(url) {
    return DOMAINS.builtinKind(DOMAINS.parseWebUrl(url)) === "PAHE";
  }

  function extractFirstKwikUrl(htmlText) {
    var text = String(htmlText || "");
    var regex = /https?:\/\/(?:www\.)?kwik\.[a-z0-9.-]+\/[fd]\/[A-Za-z0-9]+/ig;
    var match = regex.exec(text);
    if (!match || !match[0]) {
      return "";
    }
    return sanitizeUrl(match[0]);
  }

  async function resolvePaheRedirectToKwik(paheUrl) {
    var normalized = sanitizeUrl(paheUrl);
    if (!normalized || !isPaheWinUrl(normalized)) {
      return "";
    }

    var abortController = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timeoutId = null;
    if (abortController) {
      timeoutId = setTimeout(function() {
        abortController.abort();
      }, 10000);
    }

    try {
      var response = await fetch(normalized, {
        method: "GET",
        cache: "no-store",
        redirect: "follow",
        signal: abortController ? abortController.signal : undefined
      });
      if (!response || !response.ok) {
        return "";
      }
      var htmlText = await response.text();
      return extractFirstKwikUrl(htmlText);
    } catch (error) {
      return "";
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }

  function normalizeLoadedState(loaded) {
    if (!loaded || typeof loaded !== "object") {
      return {
        automation: createDefaultAutomationState(),
        recentAnime: []
      };
    }

    var automation = loaded.automation && typeof loaded.automation === "object"
      ? loaded.automation
      : createDefaultAutomationState();

    var normalized = createDefaultAutomationState();
    normalized.status = automation.status || APP.STATUS.IDLE;
    normalized.waitReason = automation.waitReason || null;
    normalized.config = automation.config || null;
    normalized.queue = Array.isArray(automation.queue) ? automation.queue.slice() : [];
    normalized.totalCount = Number.isFinite(automation.totalCount) ? automation.totalCount : normalized.queue.length;
    normalized.completed = Array.isArray(automation.completed) ? automation.completed.slice() : [];
    normalized.failed = Array.isArray(automation.failed) ? automation.failed.slice() : [];
    normalized.current = automation.current || null;
    normalized.logs = Array.isArray(automation.logs) ? automation.logs.slice(0, APP.LIMITS.MAX_LOG_ITEMS) : [];
    normalized.startedAt = automation.startedAt || null;
    normalized.updatedAt = automation.updatedAt || nowIso();

    if (normalized.config && normalized.config.animeUrl) {
      var legacyAnimeUrl = sanitizeUrl(normalized.config.animeUrl);
      var legacyAnimeTitle = normalized.config.animeTitle ? String(normalized.config.animeTitle) : "";

      normalized.queue = normalized.queue.map(function(item) {
        if (typeof item === "number") {
          return {
            animeUrl: legacyAnimeUrl,
            animeTitle: legacyAnimeTitle,
            preferEnglishDub: false,
            episode: item
          };
        }
        if (item && typeof item === "object" && !Object.prototype.hasOwnProperty.call(item, "preferEnglishDub")) {
          item.preferEnglishDub = false;
        }
        return item;
      });

      if (normalized.current && !normalized.current.animeUrl) {
        normalized.current.animeUrl = legacyAnimeUrl;
      }
      if (normalized.current && !normalized.current.animeTitle && legacyAnimeTitle) {
        normalized.current.animeTitle = legacyAnimeTitle;
      }
      if (normalized.current && !Object.prototype.hasOwnProperty.call(normalized.current, "preferEnglishDub")) {
        normalized.current.preferEnglishDub = false;
      }
    }

    normalized.queue = normalized.queue.map(function(item) {
      if (item && typeof item === "object" && !Object.prototype.hasOwnProperty.call(item, "preferEnglishDub")) {
        item.preferEnglishDub = false;
      }
      return item;
    });
    if (normalized.current && !Object.prototype.hasOwnProperty.call(normalized.current, "preferEnglishDub")) {
      normalized.current.preferEnglishDub = false;
    }

    return {
      automation: normalized,
      recentAnime: Array.isArray(loaded.recentAnime) ? loaded.recentAnime.slice(0, 15) : []
    };
  }

  function pendingCount(task) {
    return task.fromPosition == null ? 1 : task.toPosition - task.fromPosition + 1;
  }

  function taskLabel(task) {
    if (task.downloadAll && task.fromPosition != null) return "All episodes";
    return task.fromPosition == null ? "Episode " + task.episode
      : "Range " + task.fromPosition + "–" + task.toPosition;
  }

  function clearCurrentTracking() {
    claimedDownloadIds = {};
  }

  function rememberAnime(config) {
    var next = state.recentAnime.slice();
    (config.jobs || []).forEach(function(job) {
      var entry = {
        title: job.animeTitle || "",
        url: job.animeUrl,
        lastUsedAt: nowIso()
      };
      next = next.filter(function(item) {
        return item.url !== entry.url;
      });
      next.unshift(entry);
    });
    state.recentAnime = next.slice(0, 15);
  }

  async function persistState() {
    state.automation.updatedAt = nowIso();
    await browser.storage.local.set((function() {
      var data = {};
      data[APP.STORAGE_KEYS.STATE] = state;
      return data;
    })());
  }

  async function broadcastState() {
    try {
      await browser.runtime.sendMessage({
        type: APP.MSG.STATE_UPDATE,
        state: deepCopy(state)
      });
    } catch (error) {
      // Sidebar may not be open.
    }
  }

  async function persistAndBroadcast() {
    await persistState();
    await broadcastState();
  }

  async function loadState() {
    var data = await browser.storage.local.get(APP.STORAGE_KEYS.STATE);
    var loaded = normalizeLoadedState(data[APP.STORAGE_KEYS.STATE]);
    state.automation = loaded.automation;
    state.recentAnime = loaded.recentAnime;
  }

  function assertRunnableOrThrow() {
    if (state.automation.status === APP.STATUS.PAUSED) {
      throw new PauseSignal("Paused");
    }
    if (state.automation.status === APP.STATUS.STOPPED || state.automation.status === APP.STATUS.COMPLETED || state.automation.status === APP.STATUS.IDLE) {
      throw new StopSignal("Not running");
    }
  }

  async function applyHumanDelay() {
    if (!state.automation.config) {
      return;
    }
    assertRunnableOrThrow();
    var delay = randomBetween(state.automation.config.minDelayMs, state.automation.config.maxDelayMs);
    await sleep(delay);
  }

  async function getTab(tabId) {
    try {
      return await browser.tabs.get(tabId);
    } catch (error) {
      return null;
    }
  }

  async function closeTab(tabId) {
    if (!tabId) {
      return;
    }
    try {
      await browser.tabs.remove(tabId);
    } catch (error) {
      // Ignore missing tabs.
    }
  }

  function ensureArray(value) {
    return Array.isArray(value) ? value : [];
  }

  async function closeTrackedTabs(current) {
    if (!current) {
      return;
    }
    var toClose = {};
    if (current.tabId) {
      toClose[current.tabId] = true;
    }
    ensureArray(current.extraTabIds).forEach(function(tabId) {
      toClose[tabId] = true;
    });
    var ids = Object.keys(toClose).map(function(tabId) { return Number(tabId); }).filter(Boolean);
    for (var index = 0; index < ids.length; index += 1) {
      await closeTab(ids[index]);
    }
  }

  async function openEpisodeTab(current, url) {
    var tab = current.tabId ? await getTab(current.tabId) : null;
    if (!tab) {
      tab = await browser.tabs.create({
        url: url,
        active: false
      });
      current.tabId = tab.id;
      current.extraTabIds = [];
      addLog("info", taskLabel(current) + ": opened tab " + tab.id + ".");
      await persistAndBroadcast();
      return tab;
    }
    return browser.tabs.update(tab.id, { url: url });
  }

  async function waitForTabComplete(tabId, timeoutMs, options) {
    var startedAt = Date.now();
    var allowIdle = !!(options && options.allowIdle);
    while (Date.now() - startedAt < timeoutMs) {
      if (!allowIdle) {
        assertRunnableOrThrow();
      }
      var tab = await getTab(tabId);
      if (!tab) {
        throw new Error("Automation tab was closed.");
      }
      if (tab.status === "complete") {
        return tab;
      }
      await sleep(400);
    }
    throw new Error("Timed out while waiting for tab load.");
  }

  async function safeSendToTab(tabId, actionPayload, options) {
    var startedAt = Date.now();
    var lastError = null;
    var timeoutMs = options && Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : APP.TIMEOUTS.CONTENT_ACTION_MS;
    var allowIdle = !!(options && options.allowIdle);
    while (Date.now() - startedAt < timeoutMs) {
      if (!allowIdle) {
        assertRunnableOrThrow();
      }
      var tab = await getTab(tabId);
      var url = DOMAINS.parseWebUrl(tab && tab.url);
      if (!tab) {
        throw new Error("Automation tab was closed.");
      }
      var customOrigin = "";
      var customKind = "";
      if (!DOMAINS.builtinKind(url)) {
        if (tab.status !== "complete") {
          await sleep(350);
          continue;
        }
        if (!url) {
          throw new Error("The tab did not load a supported website.");
        }
        customKind = await DOMAINS.requireCustomAccess(url);
        customOrigin = url.origin;
        try {
          await browser.scripting.executeScript({ target: { tabId: tabId }, files: contentFiles });
        } catch (error) {
          var latestTab = await getTab(tabId);
          if (latestTab && latestTab.url !== tab.url) {
            continue;
          }
          throw new Error("Could not load automation on " + customOrigin + ": " + toErrorMessage(error));
        }
      }
      if (!allowIdle) {
        assertRunnableOrThrow();
      }
      try {
        var response = await browser.tabs.sendMessage(tabId, Object.assign({
          type: APP.MSG.TAB_ACTION,
          customOrigin: customOrigin,
          customKind: customKind
        }, actionPayload));
        if (response && typeof response === "object") {
          return response;
        }
      } catch (error) {
        lastError = error;
      }
      await sleep(350);
    }
    throw new Error("Content script did not respond: " + toErrorMessage(lastError));
  }

  function isSiteDownload(item, customOrigins) {
    if ([item.url, item.finalUrl, item.referrer].some(function(value) {
      var url = DOMAINS.parseWebUrl(value);
      return url && customOrigins.has(url.origin);
    })) {
      return true;
    }
    var blob = ((item && item.url) || "") + " " + ((item && item.referrer) || "");
    blob = blob.toLowerCase();
    return blob.indexOf("animepahe") >= 0 || blob.indexOf("kwik") >= 0 || blob.indexOf("pahe.win") >= 0;
  }

  async function waitForDownloadStart(sinceMs, timeoutMs) {
    var startedAt = Date.now();
    var customOrigins = new Set((await DOMAINS.readCustom()).filter(function(entry) {
      return entry && entry.enabled === true;
    }).map(function(entry) { return entry.origin; }));
    while (Date.now() - startedAt < timeoutMs) {
      assertRunnableOrThrow();
      var items = await browser.downloads.search({
        orderBy: ["-startTime"],
        limit: 30
      });
      var fallbackId = null;
      for (var index = 0; index < items.length; index += 1) {
        var item = items[index];
        var started = item.startTime ? Date.parse(item.startTime) : 0;
        if (!item || !item.id || claimedDownloadIds[item.id]) {
          continue;
        }
        if (started >= (sinceMs - 4000)) {
          if (isSiteDownload(item, customOrigins)) {
            claimedDownloadIds[item.id] = true;
            return item.id;
          }
          if (!fallbackId) {
            fallbackId = item.id;
          }
        }
      }
      if (fallbackId) {
        claimedDownloadIds[fallbackId] = true;
        return fallbackId;
      }
      await sleep(900);
    }
    throw new Error("Download did not start in time.");
  }

  async function waitForDownloadComplete(downloadId, timeoutMs) {
    var startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      assertRunnableOrThrow();
      var results = await browser.downloads.search({
        id: downloadId
      });
      if (!results || !results.length) {
        throw new Error("Download not found.");
      }
      var item = results[0];
      if (item.state === "complete") {
        return item;
      }
      if (item.state === "interrupted") {
        throw new Error("Download interrupted.");
      }
      if (item.state === "canceled") {
        throw new Error("Download canceled.");
      }
      await sleep(1200);
    }
    throw new Error("Download did not complete in time.");
  }

  async function waitForPopupTab(openerTabId, clickedAtMs) {
    var startedAt = Date.now();
    while (Date.now() - startedAt < 5000) {
      assertRunnableOrThrow();
      var tabs = await browser.tabs.query({});
      for (var index = 0; index < tabs.length; index += 1) {
        var tab = tabs[index];
        if (!tab || tab.id === openerTabId) {
          continue;
        }
        if (tab.openerTabId === openerTabId && tab.lastAccessed && tab.lastAccessed >= (clickedAtMs - 2000)) {
          return tab.id;
        }
      }
      await sleep(250);
    }
    return null;
  }

  async function requireAnimePage(value) {
    var url = DOMAINS.parseWebUrl(value);
    if (!url) {
      throw new Error("Use an AnimePahe website URL.");
    }
    var kind = DOMAINS.builtinKind(url) || await DOMAINS.requireCustomAccess(url);
    if (kind !== "ANIMEPAHE") {
      throw new Error("Use an AnimePahe website URL. Pahe and Kwik addresses are for download steps.");
    }
    return url;
  }

  function deriveAnimeUrlFromPageUrl(url) {
    try {
      var parsed = new URL(String(url || ""));

      var matchAnime = parsed.pathname.match(/\/anime\/([^/?#]+)/i);
      if (matchAnime && matchAnime[1]) {
        return parsed.origin + "/anime/" + matchAnime[1];
      }

      var matchPlay = parsed.pathname.match(/\/play\/([^/?#]+)/i);
      if (matchPlay && matchPlay[1]) {
        return parsed.origin + "/anime/" + matchPlay[1];
      }
    } catch (error) {
      return "";
    }
    return "";
  }

  async function normalizeAnimeInfoResponse(response, fallbackUrl) {
    if (!response || typeof response !== "object" || response.status !== "ok") {
      throw new Error((response && response.reason) || "Unable to detect anime info from page.");
    }
    var animeUrl = sanitizeUrl(response.animeUrl) || sanitizeUrl(fallbackUrl);
    await requireAnimePage(animeUrl);
    var totalEpisodes = Number(response.totalEpisodes);
    return {
      ok: true,
      animeUrl: animeUrl,
      animeTitle: (response.animeTitle ? String(response.animeTitle) : "").trim(),
      totalEpisodes: Number.isInteger(totalEpisodes) && totalEpisodes > 0 ? totalEpisodes : null
    };
  }

  async function queryAnimeInfoFromTab(tabId, fallbackUrl, followPager) {
    var response = await safeSendToTab(tabId, {
      action: APP.ACTIONS.GET_ANIME_INFO,
      followPager: !!followPager
    }, {
      allowIdle: true,
      timeoutMs: 15000
    });
    return normalizeAnimeInfoResponse(response, fallbackUrl);
  }

  async function getActiveAnimeInfo() {
    var tabs = await browser.tabs.query({
      active: true,
      lastFocusedWindow: true
    });
    if (!tabs || !tabs.length) {
      tabs = await browser.tabs.query({
        active: true,
        currentWindow: true
      });
    }
    if (!tabs || !tabs.length) {
      throw new Error("No active tab found.");
    }
    var tab = tabs[0];
    if (!tab || !tab.id) {
      throw new Error("No active tab found.");
    }
    await requireAnimePage(tab.url);
    if (tab.status !== "complete") {
      await waitForTabComplete(tab.id, APP.TIMEOUTS.TAB_LOAD_MS, {
        allowIdle: true
      });
    }
    try {
      return await queryAnimeInfoFromTab(tab.id, tab.url);
    } catch (error) {
      var fallbackAnimeUrl = deriveAnimeUrlFromPageUrl(tab.url || "");
      if (fallbackAnimeUrl) {
        await requireAnimePage(fallbackAnimeUrl);
        return {
          ok: true,
          animeUrl: fallbackAnimeUrl,
          animeTitle: "",
          totalEpisodes: null
        };
      }
      throw error;
    }
  }

  async function getAnimeInfoFromUrl(targetUrl) {
    var animeUrl = sanitizeUrl(targetUrl);
    await requireAnimePage(animeUrl);
    var tempTab = null;
    try {
      tempTab = await browser.tabs.create({
        url: animeUrl,
        active: false
      });
      await waitForTabComplete(tempTab.id, APP.TIMEOUTS.TAB_LOAD_MS, {
        allowIdle: true
      });
      await sleep(600);
      return await queryAnimeInfoFromTab(tempTab.id, animeUrl, true);
    } finally {
      if (tempTab && tempTab.id) {
        await closeTab(tempTab.id);
      }
    }
  }

  async function pauseForCaptcha(reason) {
    state.automation.status = APP.STATUS.PAUSED;
    state.automation.waitReason = reason || "captcha";
    addLog("warn", "Paused for manual verification. Solve the challenge in the tab and press Resume.");
    await persistAndBroadcast();
    throw new PauseSignal("captcha");
  }

  async function stepOpenAnimePage(current) {
    var target = current.playUrl || deriveAnimeUrlFromPageUrl(current.animeUrl) || current.animeUrl;
    await openEpisodeTab(current, target);
    await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
    await applyHumanDelay();
    current.stage = current.playUrl ? APP.STAGES.OPEN_DOWNLOAD_LINK : APP.STAGES.SELECT_EPISODE;
    await persistAndBroadcast();
  }

  async function stepSelectEpisode(current) {
    if (!current.playUrl) {
      var response = await safeSendToTab(current.tabId, { action: APP.ACTIONS.LOCATE_EPISODE, range: {
        episode: current.episode, fromPosition: current.fromPosition, toPosition: current.toPosition,
        websiteNumbers: current.websiteNumbers, downloadAll: current.downloadAll, includeSpecials: current.includeSpecials
      } });
      if (current !== state.automation.current) throw new StopSignal("Queue changed");
      if (response.status !== "ok") {
        if (state.automation.status === APP.STATUS.PAUSED) {
          current.stage = APP.STAGES.OPEN_ANIME_PAGE;
          await persistAndBroadcast();
        }
        assertRunnableOrThrow();
        if (response.status === "captcha") await pauseForCaptcha(response.reason || "captcha_detected");
        throw new Error(response.reason || "Could not read the episode listing.");
      }
      if (response.skipped) addLog("warn", "Excluded " + response.skipped + " releases without a single clear episode number.");
      var selected = ANIMEPAHE_EPISODES.select(response.entries, current);
      var tasks = selected.map(function(entry) {
        return {
          animeUrl: current.animeUrl, animeTitle: current.animeTitle, preferEnglishDub: current.preferEnglishDub,
          episode: entry.episode ?? (entry.label || "Special"), session: entry.session, playUrl: entry.playUrl
        };
      });
      state.automation.totalCount += selected.length - pendingCount(current);
      Object.assign(current, tasks.shift());
      delete current.fromPosition;
      delete current.toPosition;
      state.automation.queue = tasks.concat(state.automation.queue);
      addLog("info", "Selected episode " + current.episode + " from the sorted listing.");
      // Persist the complete selection before navigating so recovery uses the same sessions.
      await persistAndBroadcast();
    }
    assertRunnableOrThrow();
    await browser.tabs.update(current.tabId, { url: current.playUrl });
    await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
    await applyHumanDelay();
    current.stage = APP.STAGES.OPEN_DOWNLOAD_LINK;
    await persistAndBroadcast();
  }

  async function stepOpenDownloadLink(current) {
    var response = await safeSendToTab(current.tabId, {
      action: APP.ACTIONS.OPEN_DOWNLOAD_LINK,
      preferredQuality: state.automation.config.preferredQuality,
      preferEnglishDub: !!current.preferEnglishDub
    });

    if (response.status === "captcha") {
      await pauseForCaptcha(response.reason || "captcha_detected");
    }
    if (response.status === "already_ready") {
      current.finalNavAttempts = 0;
      current.stage = APP.STAGES.FINAL_DOWNLOAD;
      await persistAndBroadcast();
      return;
    }
    if (response.status === "download_triggered") {
      current.downloadStartedAt = Number(response.clickedAt) || Date.now();
      current.stage = APP.STAGES.WAIT_DOWNLOAD;
      addLog("info", "Episode " + current.episode + ": download option clicked on AnimePahe. Waiting for browser download.");
      await persistAndBroadcast();
      return;
    }
    if (response.status === "navigating") {
      current.finalNavAttempts = 0;
      var clickedAt = Number(response.clickedAt) || Date.now();
      var selectedUrl = sanitizeUrl(response.selectedUrl || "");
      var bypassed = false;

      if (selectedUrl && isPaheWinUrl(selectedUrl)) {
        addLog("info", "Episode " + current.episode + ": trying direct pahe redirect bypass.");
        var kwikUrl = await resolvePaheRedirectToKwik(selectedUrl);
        if (kwikUrl) {
          bypassed = true;
          await browser.tabs.update(current.tabId, {
            url: kwikUrl
          });
          addLog("info", "Episode " + current.episode + ": bypass succeeded.");
        } else {
          addLog("warn", "Episode " + current.episode + ": bypass unavailable, using normal redirect flow.");
        }
      }

      if (!bypassed) {
        var popupTabId = await waitForPopupTab(current.tabId, clickedAt);
        if (popupTabId && popupTabId !== current.tabId) {
          current.extraTabIds = ensureArray(current.extraTabIds);
          current.extraTabIds.push(current.tabId);
          current.tabId = popupTabId;
        }
      }
      await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
      await applyHumanDelay();
      current.stage = APP.STAGES.FINAL_DOWNLOAD;
      await persistAndBroadcast();
      return;
    }
    throw new Error(response.reason || "Unable to open download page.");
  }

  async function stepFinalDownload(current) {
    var response = await safeSendToTab(current.tabId, {
      action: APP.ACTIONS.CLICK_FINAL_DOWNLOAD
    });

    if (response.status === "captcha") {
      await pauseForCaptcha(response.reason || "captcha_detected");
    }
    if (response.status === "download_triggered") {
      current.downloadStartedAt = Number(response.clickedAt) || Date.now();
      current.stage = APP.STAGES.WAIT_DOWNLOAD;
      addLog("info", "Episode " + current.episode + ": waiting for browser download.");
      await persistAndBroadcast();
      return;
    }
    if (response.status === "navigating") {
      current.finalNavAttempts = Number(current.finalNavAttempts) || 0;
      current.finalNavAttempts += 1;
      if (current.finalNavAttempts > APP.LIMITS.MAX_PAGE_NAVIGATION) {
        throw new Error("Exceeded final download navigation attempts.");
      }
      await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
      await applyHumanDelay();
      current.stage = APP.STAGES.FINAL_DOWNLOAD;
      addLog("info", "Episode " + current.episode + ": advanced download step (" + current.finalNavAttempts + ").");
      await persistAndBroadcast();
      return;
    }
    throw new Error(response.reason || "Unable to trigger final download.");
  }

  async function stepWaitDownload(current) {
    if (!current.downloadId) {
      current.downloadId = await waitForDownloadStart(
        Number(current.downloadStartedAt) || Date.now(),
        APP.TIMEOUTS.DOWNLOAD_START_MS
      );
      await persistAndBroadcast();
    }
    await waitForDownloadComplete(current.downloadId, APP.TIMEOUTS.DOWNLOAD_COMPLETE_MS);
    current.stage = APP.STAGES.CLEANUP;
    await persistAndBroadcast();
  }

  async function completeEpisode(current) {
    await closeTrackedTabs(current);
    state.automation.completed.push({
      animeUrl: current.animeUrl || "",
      animeTitle: current.animeTitle || "",
      episode: current.episode,
      downloadId: current.downloadId || null,
      completedAt: nowIso()
    });
    addLog("info", "Episode " + current.episode + " completed.");
    state.automation.current = null;
    await persistAndBroadcast();
  }

  async function executeCurrentEpisode() {
    while (state.automation.status === APP.STATUS.RUNNING && state.automation.current) {
      var current = state.automation.current;
      assertRunnableOrThrow();

      switch (current.stage) {
        case APP.STAGES.OPEN_ANIME_PAGE:
          await stepOpenAnimePage(current);
          break;
        case APP.STAGES.SELECT_EPISODE:
          await stepSelectEpisode(current);
          break;
        case APP.STAGES.OPEN_DOWNLOAD_LINK:
          await stepOpenDownloadLink(current);
          break;
        case APP.STAGES.FINAL_DOWNLOAD:
          await stepFinalDownload(current);
          break;
        case APP.STAGES.WAIT_DOWNLOAD:
          await stepWaitDownload(current);
          break;
        case APP.STAGES.CLEANUP:
          await completeEpisode(current);
          return;
        default:
          throw new Error("Unknown stage: " + current.stage);
      }
    }
  }

  async function handleEpisodeFailure(error) {
    var current = state.automation.current;
    if (!current) {
      return;
    }

    var message = toErrorMessage(error);
    var retries = Number(current.retries) || 0;
    var configuredRetries = state.automation.config && state.automation.config.maxRetries;
    var maxRetries = configuredRetries == null ? APP.DEFAULTS.MAX_RETRIES : Number(configuredRetries);

    if (retries < maxRetries) {
      current.retries = retries + 1;
      current.stage = APP.STAGES.OPEN_ANIME_PAGE;
      current.finalNavAttempts = 0;
      current.downloadId = null;
      current.downloadStartedAt = null;
      await closeTrackedTabs(current);
      current.tabId = null;
      current.extraTabIds = [];
      addLog("warn", taskLabel(current) + " failed (" + message + "). Retrying " + current.retries + "/" + maxRetries + ".");
      await persistAndBroadcast();
      var retryDelay = state.automation.config
        ? randomBetween(state.automation.config.minDelayMs, state.automation.config.maxDelayMs)
        : 1000;
      await sleep(retryDelay);
      return;
    }

    await closeTrackedTabs(current);
    state.automation.failed.push({
      animeUrl: current.animeUrl || "",
      animeTitle: current.animeTitle || "",
      episode: current.episode,
      count: pendingCount(current),
      failedAt: nowIso(),
      reason: message
    });
    addLog("error", taskLabel(current) + " failed permanently: " + message);
    state.automation.current = null;
    await persistAndBroadcast();
  }

  async function processQueue() {
    while (state.automation.status === APP.STATUS.RUNNING) {
      if (!state.automation.current) {
        var nextTask = state.automation.queue.shift();
        if (!nextTask || typeof nextTask !== "object" || (nextTask.fromPosition == null && !nextTask.playUrl && typeof nextTask.episode !== "number")) {
          state.automation.status = APP.STATUS.COMPLETED;
          state.automation.waitReason = null;
          addLog("info", "All queued episodes finished.");
          await persistAndBroadcast();
          return;
        }

        state.automation.current = Object.assign({}, nextTask, {
          stage: APP.STAGES.OPEN_ANIME_PAGE,
          retries: 0,
          finalNavAttempts: 0,
          tabId: null,
          extraTabIds: [],
          downloadId: null,
          downloadStartedAt: null,
          startedAt: nowIso()
        });
        addLog("info", taskLabel(nextTask) + " (" + (nextTask.animeTitle || nextTask.animeUrl) + ").");
        await persistAndBroadcast();
      }

      try {
        await executeCurrentEpisode();
      } catch (error) {
        if (error instanceof PauseSignal || error instanceof StopSignal) {
          return;
        }
        await handleEpisodeFailure(error);
      }
    }
  }

  async function armQueueAlarm() {
    if (!await browser.alarms.get(queueAlarm)) {
      await browser.alarms.create(queueAlarm, { periodInMinutes: 0.5 });
    }
  }

  async function ensureProcessing() {
    if (processingPromise) {
      return processingPromise;
    }
    if (state.automation.status !== APP.STATUS.RUNNING) {
      return;
    }
    // Most stages call browser APIs frequently. Keep the worker available
    // during long content-script actions or delays, only while a queue runs.
    var heartbeat = setInterval(function() {
      void browser.runtime.getPlatformInfo().catch(console.warn);
    }, 20000);
    processingPromise = (async function() {
      await armQueueAlarm();
      await processQueue();
    })().catch(async function(error) {
      console.error(APP.NAME + " queue error:", error);
      if (state.automation.status === APP.STATUS.RUNNING) {
        state.automation.status = APP.STATUS.PAUSED;
        state.automation.waitReason = "Queue interrupted. Press Resume to try again.";
        addLog("error", toErrorMessage(error));
        await persistAndBroadcast();
      }
    }).finally(function() {
      clearInterval(heartbeat);
      processingPromise = null;
      if (state.automation.status === APP.STATUS.RUNNING) {
        // Resume may arrive before the previous paused runner has unwound.
        void ensureProcessing();
      } else {
        void browser.alarms.clear(queueAlarm).catch(console.warn);
      }
    });
    return processingPromise;
  }

  async function startAutomation(payload) {
    var config = sanitizeStartPayload(payload);
    await Promise.all(config.jobs.map(function(job) {
      return requireAnimePage(job.animeUrl);
    }));
    await stopAutomation(false);
    if (processingPromise) {
      try {
        await processingPromise;
      } catch (error) {
        // Ignore stale worker errors from previous run.
      }
    }
    clearCurrentTracking();

    state.automation = createDefaultAutomationState();
    state.automation.status = APP.STATUS.RUNNING;
    state.automation.waitReason = null;
    state.automation.config = config;
    state.automation.queue = config.jobs.map(function(job) {
      return {
        animeUrl: job.animeUrl, animeTitle: job.animeTitle, preferEnglishDub: job.preferEnglishDub,
        downloadAll: job.downloadAll, includeSpecials: job.includeSpecials,
        fromPosition: job.episodeFrom, toPosition: job.episodeTo, websiteNumbers: job.websiteNumbers
      };
    });
    state.automation.totalCount = state.automation.queue.reduce(function(sum, task) { return sum + pendingCount(task); }, 0);
    state.automation.startedAt = nowIso();
    rememberAnime(config);
    addLog("info", "Queued " + state.automation.totalCount + " episodes from " + config.jobs.length + " anime entr" + (config.jobs.length === 1 ? "y" : "ies") + ".");
    await persistAndBroadcast();
    void ensureProcessing();
    return {
      ok: true
    };
  }

  async function pauseAutomation(reason) {
    if (state.automation.status !== APP.STATUS.RUNNING) {
      return {
        ok: true
      };
    }
    state.automation.status = APP.STATUS.PAUSED;
    state.automation.waitReason = reason || "paused_by_user";
    await browser.alarms.clear(queueAlarm);
    addLog("warn", "Automation paused.");
    await persistAndBroadcast();
    return {
      ok: true
    };
  }

  async function resumeAutomation() {
    if (state.automation.status !== APP.STATUS.PAUSED) {
      return {
        ok: true
      };
    }
    state.automation.status = APP.STATUS.RUNNING;
    state.automation.waitReason = null;
    addLog("info", "Automation resumed.");
    await persistAndBroadcast();
    await armQueueAlarm();
    void ensureProcessing();
    return {
      ok: true
    };
  }

  async function stopAutomation(logAction) {
    var shouldLog = logAction !== false;
    if (state.automation.current) {
      await closeTrackedTabs(state.automation.current);
    }
    if (shouldLog && state.automation.status !== APP.STATUS.IDLE) {
      addLog("warn", "Automation stopped.");
    }
    state.automation.status = APP.STATUS.STOPPED;
    await browser.alarms.clear(queueAlarm);
    state.automation.waitReason = null;
    state.automation.queue = [];
    state.automation.current = null;
    await persistAndBroadcast();
    return {
      ok: true
    };
  }

  async function changeCustomDomain(payload) {
    var operation = payload && payload.operation;
    var origin = DOMAINS.customOrigin(payload && payload.origin);
    var entries = await DOMAINS.readCustom();
    var index = entries.findIndex(function(entry) { return entry && entry.origin === origin; });
    var builtin = DOMAINS.builtinKind(DOMAINS.parseWebUrl(origin));
    var permission = DOMAINS.permissionFor(origin);

    if (operation === "add") {
      if (!DOMAINS.isKind(payload.kind)) {
        throw new Error("Choose an AnimePahe, Pahe, or Kwik website type.");
      }
      if (builtin || index !== -1) {
        throw new Error("This website is already listed.");
      }
    } else if (["enable", "disable", "remove"].includes(operation)) {
      if (index === -1) {
        throw new Error("This alternate domain is no longer listed.");
      }
    } else {
      throw new Error("Unknown domain settings action.");
    }

    if ((operation === "add" || operation === "enable") && !await browser.permissions.contains(permission)) {
      throw new Error("Chrome has not granted access to this website.");
    }

    if (operation === "add") {
      entries.push({ origin: origin, kind: payload.kind, enabled: true });
    } else if (operation === "remove") {
      entries.splice(index, 1);
    } else {
      entries[index] = Object.assign({}, entries[index], { enabled: operation === "enable" });
    }
    await browser.storage.local.set({ [APP.STORAGE_KEYS.CUSTOM_DOMAINS]: entries });

    if (operation === "remove" && !builtin) {
      try {
        await browser.permissions.remove(permission);
        if (await browser.permissions.contains(permission)) {
          return { ok: true, notice: "Website removed. Chrome still grants access through another permission." };
        }
      } catch (error) {
        return { ok: true, notice: "Website removed. Manage any remaining access in Chrome’s extension settings." };
      }
    }
    return { ok: true };
  }

  async function handleRuntimeMessage(message, sender) {
    if (!message || typeof message.type !== "string") {
      return undefined;
    }

    if (message.type === APP.MSG.GET_STATE) {
      return deepCopy(state);
    }
    if (message.type === APP.MSG.CLEAR_EVENTS) {
      if (!sender || !sender.url || !sender.url.startsWith(browser.runtime.getURL(""))) {
        throw new Error("Open the sidebar or full tab to clear events.");
      }
      state.automation.logs = [];
      await persistAndBroadcast();
      return { ok: true, state: deepCopy(state) };
    }
    if (message.type === APP.MSG.START_AUTOMATION) {
      return startAutomation(message.payload || {});
    }
    if (message.type === APP.MSG.PAUSE_AUTOMATION) {
      return pauseAutomation("paused_by_user");
    }
    if (message.type === APP.MSG.RESUME_AUTOMATION) {
      return resumeAutomation();
    }
    if (message.type === APP.MSG.STOP_AUTOMATION) {
      return stopAutomation(true);
    }
    if (message.type === APP.MSG.GET_ACTIVE_ANIME_INFO) {
      return getActiveAnimeInfo();
    }
    if (message.type === APP.MSG.GET_ANIME_INFO) {
      return getAnimeInfoFromUrl(message.payload && message.payload.url);
    }
    if (message.type === APP.MSG.CHANGE_CUSTOM_DOMAIN) {
      if (!sender || !sender.url || !sender.url.startsWith(browser.runtime.getURL(""))) {
        throw new Error("Open Domain settings to change the domain list.");
      }
      var change = domainChanges.then(function() { return changeCustomDomain(message.payload); });
      domainChanges = change.catch(function() {});
      return change;
    }
    return undefined;
  }

  async function recoverAfterRestart(newBrowserSession) {
    if (state.automation.status !== APP.STATUS.RUNNING && state.automation.status !== APP.STATUS.PAUSED) {
      return;
    }

    if (state.automation.current) {
      var current = state.automation.current;
      if (current.stage === APP.STAGES.SELECT_EPISODE && !current.playUrl) {
        current.stage = APP.STAGES.OPEN_ANIME_PAGE;
      }
      // Tab IDs are only valid within a browser session.
      if (newBrowserSession) {
        current.tabId = null;
        current.extraTabIds = [];
      } else if (current.tabId && !await getTab(current.tabId)) {
        current.tabId = null;
      }
      if (!current.tabId && current.stage !== APP.STAGES.WAIT_DOWNLOAD && current.stage !== APP.STAGES.CLEANUP) {
        current.stage = APP.STAGES.OPEN_ANIME_PAGE;
      }
    }

    state.automation.completed.forEach(function(item) {
      if (item.downloadId != null) {
        claimedDownloadIds[item.downloadId] = true;
      }
    });
    if (newBrowserSession || state.automation.status === APP.STATUS.RUNNING) {
      addLog("info", "Recovered persisted session.");
    }
    await persistAndBroadcast();
  }

  browser.runtime.onMessage.addListener(function(message, sender) {
    if (!message || !Object.hasOwn(APP.MSG, message.type) || message.type === APP.MSG.STATE_UPDATE || message.type === APP.MSG.TAB_ACTION) {
      return undefined;
    }
    return ready.then(function() {
      return handleRuntimeMessage(message, sender);
    }).catch(function(error) {
      return {
        ok: false,
        error: toErrorMessage(error)
      };
    });
  });

  // Optional hosts do not receive manifest content scripts on ordinary page visits.
  browser.tabs.onUpdated.addListener(function(tabId, change, tab) {
    if (change.status !== "complete") return;
    var url = DOMAINS.parseWebUrl(tab.url);
    if (!url || DOMAINS.builtinKind(url) || !/^\/anime\/[\w-]+\/?$/.test(url.pathname)) return;
    void DOMAINS.requireCustomAccess(url).then(async function(kind) {
      if (kind !== "ANIMEPAHE") return;
      await browser.scripting.executeScript({ target: { tabId }, files: ["shared/episodes.js"] });
      await browser.scripting.executeScript({
        target: { tabId }, args: [url.origin],
        func: function(origin) { if (location.origin === origin) globalThis.ANIMEPAHE_EPISODES?.showAscending(); }
      });
    }).catch(function() { /* Unconfigured host, revoked access, or tab closed. */ });
  });

  browser.tabs.onRemoved.addListener(function(tabId) {
    void ready.then(async function() {
      var current = state.automation.current;
      if (!current || current.tabId !== tabId) {
        return;
      }
      current.tabId = null;
      if (state.automation.status === APP.STATUS.RUNNING
        && current.stage !== APP.STAGES.WAIT_DOWNLOAD && current.stage !== APP.STAGES.CLEANUP) {
        current.stage = APP.STAGES.OPEN_ANIME_PAGE;
        addLog("warn", "Active automation tab closed. Re-opening episode flow.");
      }
      await persistAndBroadcast();
    }).catch(console.error);
  });

  function resumeOnWake() {
    void ready.then(ensureProcessing).catch(console.error);
  }

  // These listeners are registered synchronously so Chrome can wake the worker
  // even when no extension page is open.
  browser.runtime.onStartup.addListener(resumeOnWake);
  browser.alarms.onAlarm.addListener(function(alarm) {
    if (alarm.name === queueAlarm) {
      resumeOnWake();
    }
  });

  var ready = (async function init() {
    await loadState();
    var session = await browser.storage.session.get(sessionKey);
    var newBrowserSession = !session[sessionKey];
    if (state.automation.status === APP.STATUS.RUNNING || state.automation.status === APP.STATUS.PAUSED) {
      await recoverAfterRestart(newBrowserSession);
    }
    if (newBrowserSession) {
      await browser.storage.session.set({ [sessionKey]: true });
    }
    if (state.automation.status === APP.STATUS.RUNNING) {
      void ensureProcessing();
    } else {
      await browser.alarms.clear(queueAlarm);
    }
  })();
  void ready.catch(console.error);
})();
