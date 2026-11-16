/* global browser, ANIMEPAHE_ASSISTANT */
(function sidebarUi() {
  "use strict";

  var APP = ANIMEPAHE_ASSISTANT;
  if (!APP) {
    return;
  }

  var elements = {
    entries: document.getElementById("anime-entries"),
    entryTemplate: document.getElementById("anime-entry-template"),
    animeUrlOptions: document.getElementById("anime-url-options"),
    openFullscreenBtn: document.getElementById("open-fullscreen-btn"),
    addAnimeEntryBtn: document.getElementById("add-anime-entry-btn"),
    preferredQuality: document.getElementById("preferred-quality"),
    minDelayMs: document.getElementById("min-delay-ms"),
    maxDelayMs: document.getElementById("max-delay-ms"),
    maxRetries: document.getElementById("max-retries"),
    startBtn: document.getElementById("start-btn"),
    pauseBtn: document.getElementById("pause-btn"),
    resumeBtn: document.getElementById("resume-btn"),
    stopBtn: document.getElementById("stop-btn"),
    statusPill: document.getElementById("status-pill"),
    progressText: document.getElementById("progress-text"),
    currentText: document.getElementById("current-text"),
    waitReasonText: document.getElementById("wait-reason-text"),
    queueCountText: document.getElementById("queue-count-text"),
    infoMessage: document.getElementById("info-message"),
    logList: document.getElementById("log-list")
  };

  var pollingInterval = null;
  var latestState = null;
  var entrySeq = 0;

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

  async function sendMessage(type, payload) {
    var response = await browser.runtime.sendMessage({
      type: type,
      payload: payload || {}
    });
    if (response && response.ok === false) {
      throw new Error(response.error || "Operation failed.");
    }
    return response;
  }

  function setInfo(message) {
    elements.infoMessage.textContent = message || "";
  }

  function stageToLabel(stage) {
    var map = {};
    map[APP.STAGES.OPEN_ANIME_PAGE] = "opening anime page";
    map[APP.STAGES.SELECT_EPISODE] = "selecting episode";
    map[APP.STAGES.OPEN_DOWNLOAD_LINK] = "opening download link";
    map[APP.STAGES.FINAL_DOWNLOAD] = "clicking final download";
    map[APP.STAGES.WAIT_DOWNLOAD] = "waiting for browser download";
    map[APP.STAGES.CLEANUP] = "cleanup";
    return map[stage] || stage || "none";
  }

  function renderRecentAnime(recentAnime) {
    elements.animeUrlOptions.innerHTML = "";
    (recentAnime || []).forEach(function(item) {
      var option = document.createElement("option");
      option.value = item.url;
      option.label = item.title || item.url;
      elements.animeUrlOptions.appendChild(option);
    });
  }

  function renderLogs(logs) {
    elements.logList.innerHTML = "";
    (logs || []).slice(0, 10).forEach(function(log) {
      var row = document.createElement("li");
      var levelClass = log.level === "warn" ? "log-warn" : (log.level === "error" ? "log-error" : "");
      var timestamp = log.at ? new Date(log.at).toLocaleTimeString() : "";
      row.className = levelClass;
      row.innerHTML = "<span class='log-time'>" + timestamp + "</span>" + (log.message || "");
      elements.logList.appendChild(row);
    });
  }

  function getAllEntryNodes() {
    return Array.from(elements.entries.querySelectorAll(".anime-entry"));
  }

  function refreshEntryButtons() {
    var entries = getAllEntryNodes();
    entries.forEach(function(entry, index) {
      var removeBtn = entry.querySelector(".remove-entry-btn");
      if (removeBtn) {
        removeBtn.style.display = index === 0 ? "none" : "inline-flex";
      }
    });
  }

  function appendAnimeEntry() {
    var fragment = elements.entryTemplate.content.cloneNode(true);
    var entry = fragment.querySelector(".anime-entry");
    entry.dataset.entryId = String(entrySeq += 1);
    elements.entries.appendChild(fragment);
    refreshEntryButtons();
    refreshStartAvailability();
  }

  function collectJobs(strictMode) {
    var jobs = [];
    getAllEntryNodes().forEach(function(entry, index) {
      var animeUrlInput = entry.querySelector(".anime-url-input");
      var fromInput = entry.querySelector(".episode-from-input");
      var toInput = entry.querySelector(".episode-to-input");
      var dubInput = entry.querySelector(".prefer-dub-input");

      var rawUrl = (animeUrlInput && animeUrlInput.value ? String(animeUrlInput.value) : "").trim();
      var animeUrl = sanitizeUrl(rawUrl);
      var episodeFrom = Number(fromInput && fromInput.value);
      var episodeTo = Number(toInput && toInput.value);
      var preferEnglishDub = !!(dubInput && dubInput.checked);

      if (!animeUrl) {
        if (strictMode && rawUrl) {
          throw new Error("Invalid AnimePahe URL for anime #" + (index + 1) + ".");
        }
        return;
      }
      jobs.push({
        animeUrl: animeUrl,
        episodeFrom: episodeFrom,
        episodeTo: episodeTo,
        preferEnglishDub: preferEnglishDub
      });
    });
    return jobs;
  }

  function validateJobsOrThrow(jobs) {
    if (!jobs.length) {
      throw new Error("Add at least one AnimePahe URL.");
    }
    jobs.forEach(function(job, index) {
      if (!Number.isInteger(job.episodeFrom) || !Number.isInteger(job.episodeTo) || job.episodeFrom <= 0 || job.episodeTo <= 0) {
        throw new Error("Episode range must be positive integers for anime #" + (index + 1) + ".");
      }
      if (job.episodeFrom > job.episodeTo) {
        throw new Error("From episode must be <= to episode for anime #" + (index + 1) + ".");
      }
    });
  }

  async function autofillEntryUrl(entryNode) {
    var animeUrlInput = entryNode.querySelector(".anime-url-input");
    if (!animeUrlInput) {
      return;
    }
    setInfo("Reading current AnimePahe tab...");
    var info = await sendMessage(APP.MSG.GET_ACTIVE_ANIME_INFO);
    var url = sanitizeUrl(info && info.animeUrl);
    if (!url) {
      throw new Error("Could not detect AnimePahe URL from active tab.");
    }
    animeUrlInput.value = url;
    setInfo("URL auto-filled.");
    refreshStartAvailability();
  }

  function renderControls(status) {
    var running = status === APP.STATUS.RUNNING;
    var paused = status === APP.STATUS.PAUSED;
    elements.startBtn.disabled = running || collectJobs(false).length === 0;
    elements.pauseBtn.disabled = !running;
    elements.resumeBtn.disabled = !paused;
    elements.stopBtn.disabled = !(running || paused);
    elements.addAnimeEntryBtn.disabled = running;

    getAllEntryNodes().forEach(function(entry) {
      var autoBtn = entry.querySelector(".auto-fill-url-btn");
      var removeBtn = entry.querySelector(".remove-entry-btn");
      if (autoBtn) {
        autoBtn.disabled = running;
      }
      if (removeBtn) {
        removeBtn.disabled = running;
      }
      Array.from(entry.querySelectorAll("input")).forEach(function(input) {
        input.disabled = running;
      });
    });
  }

  function renderState(state) {
    latestState = state;
    var automation = state.automation || {};
    var status = automation.status || APP.STATUS.IDLE;
    var completedCount = (automation.completed || []).length;
    var totalCount = Number(automation.totalCount) || 0;
    var queueCount = (automation.queue || []).length;
    var current = automation.current || null;

    elements.statusPill.textContent = status;
    elements.statusPill.className = "pill " + status;
    elements.progressText.textContent = completedCount + " / " + totalCount;
    elements.queueCountText.textContent = String(queueCount);
    elements.waitReasonText.textContent = automation.waitReason || "-";

    if (current) {
      elements.currentText.textContent = "Ep " + current.episode + " - " + stageToLabel(current.stage);
    } else {
      elements.currentText.textContent = "none";
    }

    renderControls(status);
    renderLogs(automation.logs || []);
    renderRecentAnime(state.recentAnime || []);
  }

  function refreshStartAvailability() {
    var status = latestState && latestState.automation && latestState.automation.status
      ? latestState.automation.status
      : APP.STATUS.IDLE;
    renderControls(status);
  }

  async function refreshState() {
    try {
      var current = await sendMessage(APP.MSG.GET_STATE);
      if (current) {
        renderState(current);
      }
    } catch (error) {
      setInfo("Unable to load state: " + toErrorMessage(error));
    }
  }

  function readStartPayload() {
    var jobs = collectJobs(true);
    validateJobsOrThrow(jobs);

    return {
      jobs: jobs,
      preferredQuality: elements.preferredQuality.value,
      minDelayMs: Number(elements.minDelayMs.value),
      maxDelayMs: Number(elements.maxDelayMs.value),
      maxRetries: Number(elements.maxRetries.value)
    };
  }

  async function onStart() {
    setInfo("Starting automation...");
    try {
      await sendMessage(APP.MSG.START_AUTOMATION, readStartPayload());
      setInfo("Automation started.");
      await refreshState();
    } catch (error) {
      setInfo("Start failed: " + toErrorMessage(error));
    }
  }

  async function onPause() {
    setInfo("Pausing...");
    try {
      await sendMessage(APP.MSG.PAUSE_AUTOMATION);
      setInfo("Paused.");
      await refreshState();
    } catch (error) {
      setInfo("Pause failed: " + toErrorMessage(error));
    }
  }

  async function onResume() {
    setInfo("Resuming...");
    try {
      await sendMessage(APP.MSG.RESUME_AUTOMATION);
      setInfo("Resumed.");
      await refreshState();
    } catch (error) {
      setInfo("Resume failed: " + toErrorMessage(error));
    }
  }

  async function onStop() {
    setInfo("Stopping...");
    try {
      await sendMessage(APP.MSG.STOP_AUTOMATION);
      setInfo("Stopped.");
      await refreshState();
    } catch (error) {
      setInfo("Stop failed: " + toErrorMessage(error));
    }
  }

  function bindEvents() {
    if (elements.openFullscreenBtn) {
      elements.openFullscreenBtn.addEventListener("click", function() {
        browser.tabs.create({
          url: browser.runtime.getURL("fullpage/index.html")
        }).catch(function(error) {
          setInfo("Failed to open full screen view: " + toErrorMessage(error));
        });
      });
    }

    elements.addAnimeEntryBtn.addEventListener("click", function() {
      appendAnimeEntry();
    });

    elements.entries.addEventListener("click", function(event) {
      var target = event.target;
      if (!target) {
        return;
      }

      if (target.classList.contains("remove-entry-btn")) {
        var entry = target.closest(".anime-entry");
        if (!entry) {
          return;
        }
        entry.remove();
        refreshEntryButtons();
        refreshStartAvailability();
        return;
      }

      if (target.classList.contains("auto-fill-url-btn")) {
        var autoEntry = target.closest(".anime-entry");
        if (!autoEntry) {
          return;
        }
        autofillEntryUrl(autoEntry).catch(function(error) {
          setInfo("Auto fill failed: " + toErrorMessage(error));
        });
      }
    });

    elements.entries.addEventListener("input", function() {
      refreshStartAvailability();
    });

    elements.startBtn.addEventListener("click", onStart);
    elements.pauseBtn.addEventListener("click", onPause);
    elements.resumeBtn.addEventListener("click", onResume);
    elements.stopBtn.addEventListener("click", onStop);

    browser.runtime.onMessage.addListener(function(message) {
      if (!message || message.type !== APP.MSG.STATE_UPDATE || !message.state) {
        return;
      }
      renderState(message.state);
    });
  }

  async function init() {
    appendAnimeEntry();
    bindEvents();
    refreshStartAvailability();
    await refreshState();
    pollingInterval = window.setInterval(refreshState, 2500);
  }

  window.addEventListener("unload", function() {
    if (pollingInterval) {
      window.clearInterval(pollingInterval);
      pollingInterval = null;
    }
  });

  init().catch(function(error) {
    setInfo("Sidebar init failed: " + toErrorMessage(error));
  });
})();
