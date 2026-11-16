/* global browser, ANIMEPAHE_ASSISTANT */
(function backgroundController() {
  "use strict";

  var APP = ANIMEPAHE_ASSISTANT;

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
    var episodeFrom = Number(entry && entry.episodeFrom);
    var episodeTo = Number(entry && entry.episodeTo);
    var preferEnglishDub = !!(entry && entry.preferEnglishDub);

    if (!animeUrl) {
      throw new Error("AnimePahe URL is required for queue item #" + (index + 1) + ".");
    }
    if (!Number.isInteger(episodeFrom) || !Number.isInteger(episodeTo) || episodeFrom <= 0 || episodeTo <= 0) {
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
    return /^https?:\/\/([^/]+\.)?pahe\.win\//i.test(String(url || ""));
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

  function buildTaskQueue(jobs) {
    var queue = [];
    (jobs || []).forEach(function(job) {
      for (var episode = job.episodeFrom; episode <= job.episodeTo; episode += 1) {
        queue.push({
          animeUrl: job.animeUrl,
          animeTitle: job.animeTitle || "",
          preferEnglishDub: !!job.preferEnglishDub,
          episode: episode
        });
      }
    });
    return queue;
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

  async function ensureEpisodeTab(current) {
    var tab = current.tabId ? await getTab(current.tabId) : null;
    if (!tab) {
      tab = await browser.tabs.create({
        url: current.animeUrl,
        active: false
      });
      current.tabId = tab.id;
      current.extraTabIds = [];
      addLog("info", "Opened tab " + tab.id + " for episode " + current.episode + ".");
      await persistAndBroadcast();
      return tab;
    }
    return tab;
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
      try {
        var response = await browser.tabs.sendMessage(tabId, Object.assign({
          type: APP.MSG.TAB_ACTION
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

  function isSiteDownload(item) {
    var blob = ((item && item.url) || "") + " " + ((item && item.referrer) || "");
    blob = blob.toLowerCase();
    return blob.indexOf("animepahe") >= 0 || blob.indexOf("kwik") >= 0 || blob.indexOf("pahe.win") >= 0;
  }

  async function waitForDownloadStart(sinceMs, timeoutMs) {
    var startedAt = Date.now();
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
          if (isSiteDownload(item)) {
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

  function isAnimePaheUrl(url) {
    try {
      var parsed = new URL(String(url || ""));
      var host = parsed.hostname.toLowerCase();
      return APP.HOST_RULES.ANIMEPAHE.some(function(fragment) {
        return host.indexOf(fragment) >= 0;
      });
    } catch (error) {
      return false;
    }
  }

  function deriveAnimeUrlFromPageUrl(url) {
    try {
      var parsed = new URL(String(url || ""));
      if (!isAnimePaheUrl(parsed.toString())) {
        return "";
      }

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

  function normalizeAnimeInfoResponse(response, fallbackUrl) {
    if (!response || typeof response !== "object" || response.status !== "ok") {
      throw new Error((response && response.reason) || "Unable to detect anime info from page.");
    }
    var animeUrl = sanitizeUrl(response.animeUrl) || sanitizeUrl(fallbackUrl);
    if (!animeUrl || !isAnimePaheUrl(animeUrl)) {
      throw new Error("Detected URL is not an AnimePahe anime page.");
    }
    var totalEpisodes = Number(response.totalEpisodes);
    return {
      ok: true,
      animeUrl: animeUrl,
      animeTitle: (response.animeTitle ? String(response.animeTitle) : "").trim(),
      totalEpisodes: Number.isInteger(totalEpisodes) && totalEpisodes > 0 ? totalEpisodes : null
    };
  }

  async function queryAnimeInfoFromTab(tabId, fallbackUrl) {
    var response = await safeSendToTab(tabId, {
      action: APP.ACTIONS.GET_ANIME_INFO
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
    if (!isAnimePaheUrl(tab.url || "")) {
      throw new Error("Active tab is not an AnimePahe page.");
    }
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
    if (!animeUrl || !isAnimePaheUrl(animeUrl)) {
      throw new Error("AnimePahe URL is required.");
    }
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
      return queryAnimeInfoFromTab(tempTab.id, animeUrl);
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
    var tab = await ensureEpisodeTab(current);
    await browser.tabs.update(tab.id, {
      url: current.animeUrl
    });
    await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
    await applyHumanDelay();
    current.stage = APP.STAGES.SELECT_EPISODE;
    current.paginationAttempt = 0;
    addLog("info", "Episode " + current.episode + ": anime page loaded.");
    await persistAndBroadcast();
  }

  async function stepSelectEpisode(current) {
    var response = await safeSendToTab(current.tabId, {
      action: APP.ACTIONS.LOCATE_EPISODE,
      episode: current.episode,
      paginationAttempt: current.paginationAttempt || 0
    });

    if (response.status === "captcha") {
      await pauseForCaptcha(response.reason || "captcha_detected");
    }
    if (response.status === "already_on_episode") {
      current.stage = APP.STAGES.OPEN_DOWNLOAD_LINK;
      await persistAndBroadcast();
      return;
    }
    if (response.status === "navigating") {
      if (response.repeat) {
        current.paginationAttempt = (current.paginationAttempt || 0) + 1;
        if (current.paginationAttempt > APP.LIMITS.MAX_PAGE_NAVIGATION) {
          throw new Error("Exceeded pagination attempts while searching for episode.");
        }
        await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
        await applyHumanDelay();
        current.stage = APP.STAGES.SELECT_EPISODE;
      } else {
        await waitForTabComplete(current.tabId, APP.TIMEOUTS.TAB_LOAD_MS);
        await applyHumanDelay();
        current.stage = APP.STAGES.OPEN_DOWNLOAD_LINK;
      }
      await persistAndBroadcast();
      return;
    }
    throw new Error(response.reason || "Unable to locate target episode.");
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
    var maxRetries = (state.automation.config && Number(state.automation.config.maxRetries)) || APP.DEFAULTS.MAX_RETRIES;

    if (retries < maxRetries) {
      current.retries = retries + 1;
      current.stage = APP.STAGES.OPEN_ANIME_PAGE;
      current.paginationAttempt = 0;
      current.finalNavAttempts = 0;
      current.downloadId = null;
      current.downloadStartedAt = null;
      await closeTrackedTabs(current);
      current.tabId = null;
      current.extraTabIds = [];
      addLog("warn", "Episode " + current.episode + " failed (" + message + "). Retrying " + current.retries + "/" + maxRetries + ".");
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
      failedAt: nowIso(),
      reason: message
    });
    addLog("error", "Episode " + current.episode + " failed permanently: " + message);
    state.automation.current = null;
    await persistAndBroadcast();
  }

  async function processQueue() {
    while (state.automation.status === APP.STATUS.RUNNING) {
      if (!state.automation.current) {
        var nextTask = state.automation.queue.shift();
        if (!nextTask || typeof nextTask !== "object" || typeof nextTask.episode !== "number") {
          state.automation.status = APP.STATUS.COMPLETED;
          state.automation.waitReason = null;
          addLog("info", "All queued episodes finished.");
          await persistAndBroadcast();
          return;
        }

        state.automation.current = {
          animeUrl: nextTask.animeUrl,
          animeTitle: nextTask.animeTitle || "",
          preferEnglishDub: !!nextTask.preferEnglishDub,
          episode: nextTask.episode,
          stage: APP.STAGES.OPEN_ANIME_PAGE,
          retries: 0,
          paginationAttempt: 0,
          finalNavAttempts: 0,
          tabId: null,
          extraTabIds: [],
          downloadId: null,
          downloadStartedAt: null,
          startedAt: nowIso()
        };
        addLog("info", "Starting episode " + nextTask.episode + " (" + (nextTask.animeTitle || nextTask.animeUrl) + ").");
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

  async function ensureProcessing() {
    if (processingPromise) {
      return processingPromise;
    }
    processingPromise = processQueue().finally(function() {
      processingPromise = null;
    });
    return processingPromise;
  }

  async function startAutomation(payload) {
    var config = sanitizeStartPayload(payload);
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
    state.automation.queue = buildTaskQueue(config.jobs);
    state.automation.totalCount = state.automation.queue.length;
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
    state.automation.waitReason = null;
    state.automation.queue = [];
    state.automation.current = null;
    await persistAndBroadcast();
    return {
      ok: true
    };
  }

  async function handleRuntimeMessage(message) {
    if (!message || typeof message.type !== "string") {
      return undefined;
    }

    if (message.type === APP.MSG.GET_STATE) {
      return deepCopy(state);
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
    return undefined;
  }

  async function recoverAfterRestart() {
    if (state.automation.status !== APP.STATUS.RUNNING && state.automation.status !== APP.STATUS.PAUSED) {
      return;
    }

    if (state.automation.current) {
      var current = state.automation.current;
      if (current.tabId) {
        var existingTab = await getTab(current.tabId);
        if (!existingTab) {
          current.tabId = null;
          if (current.stage !== APP.STAGES.WAIT_DOWNLOAD) {
            current.stage = APP.STAGES.OPEN_ANIME_PAGE;
          }
        }
      }
    }

    addLog("info", "Recovered persisted session.");
    await persistAndBroadcast();
    if (state.automation.status === APP.STATUS.RUNNING) {
      void ensureProcessing();
    }
  }

  browser.runtime.onMessage.addListener(function(message) {
    return handleRuntimeMessage(message).catch(function(error) {
      return {
        ok: false,
        error: toErrorMessage(error)
      };
    });
  });

  browser.tabs.onRemoved.addListener(function(tabId) {
    var current = state.automation.current;
    if (!current || !tabId) {
      return;
    }
    if (current.tabId === tabId) {
      current.tabId = null;
      if (state.automation.status === APP.STATUS.RUNNING && current.stage !== APP.STAGES.WAIT_DOWNLOAD) {
        current.stage = APP.STAGES.OPEN_ANIME_PAGE;
        addLog("warn", "Active automation tab closed. Re-opening episode flow.");
        persistAndBroadcast().then(function() {
          ensureProcessing();
        });
      }
    }
  });

  (async function init() {
    await loadState();
    if (state.automation.status === APP.STATUS.RUNNING || state.automation.status === APP.STATUS.PAUSED) {
      await recoverAfterRestart();
    } else {
      await broadcastState();
    }
  })().catch(function(error) {
    console.error(APP.NAME + " init error:", error);
  });
})();
