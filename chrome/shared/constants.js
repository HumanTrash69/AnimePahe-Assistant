(function initAssistantConstants(globalScope) {
  "use strict";

  if (globalScope.ANIMEPAHE_ASSISTANT) {
    return;
  }

  var APP = {
    NAME: "AnimePahe Assistant",
    STORAGE_KEYS: {
      THEME: "animepahe_assistant_theme_v1",
      STATE: "animepahe_assistant_state_v1",
      CUSTOM_DOMAINS: "animepahe_assistant_custom_domains_v1"
    },
    STATUS: {
      IDLE: "idle",
      RUNNING: "running",
      PAUSED: "paused",
      STOPPED: "stopped",
      COMPLETED: "completed",
      FAILED: "failed"
    },
    STAGES: {
      OPEN_ANIME_PAGE: "open_anime_page",
      SELECT_EPISODE: "select_episode",
      OPEN_DOWNLOAD_LINK: "open_download_link",
      FINAL_DOWNLOAD: "final_download",
      WAIT_DOWNLOAD: "wait_download",
      CLEANUP: "cleanup"
    },
    MSG: {
      GET_STATE: "GET_STATE",
      CLEAR_EVENTS: "CLEAR_EVENTS",
      START_AUTOMATION: "START_AUTOMATION",
      PAUSE_AUTOMATION: "PAUSE_AUTOMATION",
      RESUME_AUTOMATION: "RESUME_AUTOMATION",
      STOP_AUTOMATION: "STOP_AUTOMATION",
      GET_ACTIVE_ANIME_INFO: "GET_ACTIVE_ANIME_INFO",
      GET_ANIME_INFO: "GET_ANIME_INFO",
      CHANGE_CUSTOM_DOMAIN: "CHANGE_CUSTOM_DOMAIN",
      STATE_UPDATE: "STATE_UPDATE",
      TAB_ACTION: "TAB_ACTION"
    },
    ACTIONS: {
      LOCATE_EPISODE: "LOCATE_EPISODE",
      OPEN_DOWNLOAD_LINK: "OPEN_DOWNLOAD_LINK",
      CLICK_FINAL_DOWNLOAD: "CLICK_FINAL_DOWNLOAD",
      GET_ANIME_INFO: "GET_ANIME_INFO"
    },
    HOST_RULES: {
      ANIMEPAHE: ["animepahe.pw", "animepahe.si", "animepahe.com", "animepahe.org"],
      KWIK: ["kwik.cx"],
      PAHE: ["pahe.win"]
    },
    DEFAULTS: {
      MIN_DELAY_MS: 1200,
      MAX_DELAY_MS: 2600,
      MAX_RETRIES: 5,
      PREFERRED_QUALITY: "1080p"
    },
    LIMITS: {
      MAX_LOG_ITEMS: 120,
      MAX_PAGE_NAVIGATION: 10
    },
    TIMEOUTS: {
      TAB_LOAD_MS: 90000,
      CONTENT_ACTION_MS: 45000,
      DOWNLOAD_START_MS: 120000,
      DOWNLOAD_COMPLETE_MS: 2700000
    }
  };

  globalScope.ANIMEPAHE_ASSISTANT = Object.freeze(APP);
})(typeof window !== "undefined" ? window : self);
