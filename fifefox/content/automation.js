/* global browser, ANIMEPAHE_ASSISTANT */
(function contentAutomation() {
  "use strict";

  var APP = ANIMEPAHE_ASSISTANT;

  if (!APP) {
    return;
  }

  var cosmeticStyleId = "animepahe-assistant-cosmetic-style";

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

  function normalizeText(value) {
    return (value || "").replace(/\s+/g, " ").trim();
  }

  function isVisible(element) {
    if (!element) {
      return false;
    }
    var style = window.getComputedStyle(element);
    if (!style) {
      return false;
    }
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    if (element.offsetWidth <= 0 && element.offsetHeight <= 0) {
      return false;
    }
    return true;
  }

  function isDisabled(element) {
    return !!(element.disabled || element.getAttribute("aria-disabled") === "true" || /\bdisabled\b/i.test(element.className || ""));
  }

  function isAnimePaheHost() {
    var host = location.hostname.toLowerCase();
    return APP.HOST_RULES.ANIMEPAHE.some(function(fragment) {
      return host.indexOf(fragment) >= 0;
    });
  }

  function isKwikHost() {
    var host = location.hostname.toLowerCase();
    return APP.HOST_RULES.KWIK.some(function(fragment) {
      return host.indexOf(fragment) >= 0;
    });
  }

  function isPaheWinHost() {
    return location.hostname.toLowerCase().indexOf("pahe.win") >= 0;
  }

  function isPlayPage() {
    return /\/play\//i.test(location.pathname);
  }

  function normalizeAbsoluteUrl(urlLike) {
    try {
      var url = new URL(String(urlLike || ""), location.href);
      url.hash = "";
      url.search = "";
      return url.toString();
    } catch (error) {
      return "";
    }
  }

  function detectAnimePageUrl() {
    var candidates = [];

    var playMatch = location.pathname.match(/\/play\/([^/?#]+)/i);
    if (playMatch && playMatch[1]) {
      candidates.push(location.origin + "/anime/" + playMatch[1]);
    }

    if (/\/anime\//i.test(location.pathname)) {
      candidates.push(location.href);
    }

    var canonical = document.querySelector("link[rel='canonical']");
    if (canonical && canonical.href) {
      candidates.push(canonical.href);
    }

    Array.from(document.querySelectorAll("a[href*='/anime/']")).forEach(function(link) {
      var href = link.getAttribute("href") || link.href || "";
      if (href) {
        candidates.push(href);
      }
    });

    for (var index = 0; index < candidates.length; index += 1) {
      var normalized = normalizeAbsoluteUrl(candidates[index]);
      if (normalized && /\/anime\//i.test(normalized)) {
        return normalized;
      }
    }
    return "";
  }

  function detectAnimeTitle() {
    var selectors = [
      "h1",
      ".title",
      ".anime-title",
      "h2"
    ];
    for (var index = 0; index < selectors.length; index += 1) {
      var node = document.querySelector(selectors[index]);
      var text = normalizeText(node && node.textContent ? node.textContent : "");
      if (text && text.length > 1 && text.length < 180) {
        return text;
      }
    }
    var title = normalizeText(document.title || "");
    if (!title) {
      return "";
    }
    return title.split("::")[0].split("|")[0].trim();
  }

  function detectTotalEpisodes() {
    var maxEpisode = 0;

    function pushEpisode(value) {
      var num = Number(value);
      if (Number.isInteger(num) && num > maxEpisode) {
        maxEpisode = num;
      }
    }

    var selectors = [
      "[data-episode]",
      "#scrollArea .dropdown-item",
      ".episode-menu .dropdown-item",
      "a[href*='/play/']",
      ".dropdown-item"
    ];

    selectors.forEach(function(selector) {
      Array.from(document.querySelectorAll(selector)).forEach(function(element) {
        var dataEpisode = element.getAttribute("data-episode");
        if (dataEpisode) {
          pushEpisode(dataEpisode);
        }
        var text = normalizeText(element.textContent || "");
        var match = text.match(/episode\s*([0-9]+)/i) || text.match(/^([0-9]+)$/);
        if (match && match[1]) {
          pushEpisode(match[1]);
        }
      });
    });

    return maxEpisode > 0 ? maxEpisode : null;
  }

  function detectCaptcha() {
    var bodyText = (document.body ? document.body.innerText : "").toLowerCase();
    if (bodyText.indexOf("verify you are human") >= 0 || bodyText.indexOf("captcha") >= 0 || bodyText.indexOf("cloudflare") >= 0) {
      return true;
    }
    var selectors = [
      "iframe[src*='captcha']",
      ".g-recaptcha",
      "#cf-challenge-running",
      "#challenge-running",
      "form#challenge-form"
    ];
    return selectors.some(function(selector) {
      return !!document.querySelector(selector);
    });
  }

  function applyCosmeticHiding() {
    if (document.getElementById(cosmeticStyleId)) {
      return;
    }
    var style = document.createElement("style");
    style.id = cosmeticStyleId;
    style.textContent = [
      "iframe[src*='ads'],",
      "div[id*='ads'],",
      "div[class*='ads'],",
      ".advert,",
      ".ad-overlay,",
      ".popup-overlay {",
      "  display: none !important;",
      "  visibility: hidden !important;",
      "}"
    ].join("\n");
    document.documentElement.appendChild(style);
  }

  async function waitForDocumentReady(timeoutMs) {
    var startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
      if (document.readyState === "interactive" || document.readyState === "complete") {
        return true;
      }
      await sleep(100);
    }
    return false;
  }

  function episodeRegex(episodeNumber) {
    return new RegExp("(^|\\D)" + String(episodeNumber) + "(\\D|$)");
  }

  function chooseBest(candidates) {
    if (!candidates.length) {
      return null;
    }
    candidates.sort(function(a, b) {
      return b.score - a.score;
    });
    return candidates[0].element;
  }

  function findEpisodeLink(episodeNumber) {
    var regex = episodeRegex(episodeNumber);
    var direct = document.querySelector("[data-episode='" + episodeNumber + "'] a[href], a[data-episode='" + episodeNumber + "']");
    if (direct && isVisible(direct)) {
      return direct;
    }

    var links = Array.from(document.querySelectorAll("a[href]"));
    var scored = [];

    links.forEach(function(link) {
      if (!isVisible(link)) {
        return;
      }
      var href = link.getAttribute("href") || "";
      if (!href || href.indexOf("javascript:") === 0) {
        return;
      }

      var text = normalizeText(link.textContent || "");
      var score = 0;

      if (regex.test(text)) {
        score += 8;
      }
      if (/episode|ep\.?/i.test(text)) {
        score += 2;
      }
      if (/\/play\//i.test(href)) {
        score += 7;
      }
      if (regex.test(href)) {
        score += 2;
      }
      if (/next|prev|previous/i.test(text)) {
        score -= 4;
      }

      if (score >= 8) {
        scored.push({
          element: link,
          score: score
        });
      }
    });

    return chooseBest(scored);
  }

  function findNextPaginationLink() {
    var selectors = [
      "a[rel='next']",
      ".pagination a.next",
      ".pagination a[aria-label*='Next']",
      "a[aria-label='Next']",
      "a.next"
    ];
    for (var index = 0; index < selectors.length; index += 1) {
      var candidate = document.querySelector(selectors[index]);
      if (!candidate) {
        continue;
      }
      if (!isVisible(candidate)) {
        continue;
      }
      if (isDisabled(candidate)) {
        continue;
      }
      return candidate;
    }
    return null;
  }

  function extractQualityTarget(preferredQuality) {
    var match = String(preferredQuality || "").toLowerCase().match(/([0-9]{3,4})\s*p?/);
    return match ? Number(match[1]) : null;
  }

  function extractQualityFromText(text) {
    var match = String(text || "").toLowerCase().match(/([0-9]{3,4})\s*p/);
    if (!match) {
      return null;
    }
    var value = Number(match[1]);
    return Number.isFinite(value) ? value : null;
  }

  function extractQualityFromElement(element) {
    if (!element) {
      return null;
    }
    var dataResolution = Number(element.getAttribute("data-resolution"));
    if (Number.isFinite(dataResolution) && dataResolution > 0) {
      return dataResolution;
    }
    return extractQualityFromText(normalizeText(element.textContent || ""));
  }

  function qualityClosenessScore(candidate, target) {
    if (!Number.isFinite(candidate) || !Number.isFinite(target)) {
      return 0;
    }
    var distance = Math.abs(candidate - target);
    return Math.max(0, 300 - distance);
  }

  function isEnglishLabel(text) {
    return /\beng\b|english|dub/.test(String(text || "").toLowerCase());
  }

  function isJapaneseLabel(text) {
    return /\bjpn\b|sub(?!mit)/.test(String(text || "").toLowerCase());
  }

  function applyAudioPreference(records, preferEnglishDub) {
    if (!records.length) {
      return records;
    }
    var hasEnglish = records.some(function(item) {
      return item.isEnglish;
    });
    var hasNonEnglish = records.some(function(item) {
      return !item.isEnglish;
    });

    if (preferEnglishDub && hasEnglish) {
      return records.filter(function(item) {
        return item.isEnglish;
      });
    }
    if (!preferEnglishDub && hasNonEnglish) {
      return records.filter(function(item) {
        return !item.isEnglish;
      });
    }
    return records;
  }

  function findDownloadLink(preferredQuality, preferEnglishDub) {
    var links = Array.from(document.querySelectorAll("a[href]"));
    var preferredTarget = extractQualityTarget(preferredQuality);
    var records = [];

    links.forEach(function(link) {
      if (!isVisible(link)) {
        return;
      }

      var href = (link.getAttribute("href") || "").toLowerCase();
      if (!href || href.indexOf("javascript:") === 0) {
        return;
      }
      var text = normalizeText(link.textContent || "").toLowerCase();
      var score = 0;
      var quality = extractQualityFromText(text);
      var isEnglish = isEnglishLabel(text);

      if (href.indexOf("kwik") >= 0) {
        score += 8;
      }
      if (text.indexOf("download") >= 0) {
        score += 6;
      }
      if (Number.isFinite(quality)) {
        score += 4;
      }
      score += qualityClosenessScore(quality, preferredTarget);
      if (/\/play\//i.test(href)) {
        score -= 8;
      }
      if (/^#/.test(href)) {
        score -= 10;
      }
      if (isEnglish) {
        score += preferEnglishDub ? 12 : -4;
      } else if (isJapaneseLabel(text)) {
        score += preferEnglishDub ? 0 : 8;
      }

      if (score >= 8) {
        records.push({
          element: link,
          score: score,
          isEnglish: isEnglish
        });
      }
    });

    return chooseBest(applyAudioPreference(records, !!preferEnglishDub));
  }

  function isDirectDownloadOption(element) {
    if (!element) {
      return false;
    }
    var href = (element.getAttribute("href") || "").toLowerCase();
    return !!(element.hasAttribute("download") || /\.(mp4|mkv|avi|mov|wmv|m4v)(\?|$)/i.test(href));
  }

  function findResolutionOption(preferredQuality, preferEnglishDub) {
    var preferredTarget = extractQualityTarget(preferredQuality);
    var options = Array.from(document.querySelectorAll("#resolutionMenu .dropdown-item[data-resolution]"));
    if (!options.length) {
      return null;
    }

    var records = [];
    options.forEach(function(option) {
      if (isDisabled(option)) {
        return;
      }
      var resolution = extractQualityFromElement(option);
      var audio = String(option.getAttribute("data-audio") || "").toLowerCase();
      var text = normalizeText(option.textContent || "").toLowerCase();
      var isEnglish = audio === "eng" || isEnglishLabel(text);
      var score = 0;

      score += qualityClosenessScore(resolution, preferredTarget);
      score += 12;

      if (isEnglish) {
        score += preferEnglishDub ? 20 : -5;
      } else {
        score += preferEnglishDub ? 0 : 12;
      }
      if (/\bactive\b/i.test(option.className || "")) {
        score += 1;
      }

      if (score > 0) {
        records.push({
          element: option,
          score: score,
          isEnglish: isEnglish
        });
      }
    });

    return chooseBest(applyAudioPreference(records, !!preferEnglishDub));
  }

  function findPlayPageDownloadOption(preferredQuality, preferEnglishDub) {
    var preferredTarget = extractQualityTarget(preferredQuality);
    var options = Array.from(document.querySelectorAll("#pickDownload a.dropdown-item[href]"));
    if (!options.length) {
      return null;
    }

    var records = [];
    options.forEach(function(option) {
      if (isDisabled(option)) {
        return;
      }
      var href = (option.getAttribute("href") || "").toLowerCase();
      if (!href || href.indexOf("javascript:") === 0) {
        return;
      }
      var text = normalizeText(option.textContent || "").toLowerCase();
      var quality = extractQualityFromText(text);
      var isEnglish = isEnglishLabel(text);
      var score = 0;

      score += qualityClosenessScore(quality, preferredTarget);
      score += 8;

      if (text.indexOf("direct") >= 0) {
        score += 5;
      }
      if (href.indexOf("pahe.win") >= 0 || href.indexOf("kwik") >= 0) {
        score += 3;
      }
      if (isEnglish) {
        score += preferEnglishDub ? 20 : -5;
      } else {
        score += preferEnglishDub ? 0 : 12;
      }

      if (score > 0) {
        records.push({
          element: option,
          score: score,
          isEnglish: isEnglish
        });
      }
    });

    return chooseBest(applyAudioPreference(records, !!preferEnglishDub));
  }

  function findFinalDownloadButton() {
    var selectors = [
      "a#downloadButton",
      "button#downloadButton",
      "a[href*='download']",
      "button[data-action*='download']",
      "a[download]",
      "button"
    ];
    var scored = [];

    selectors.forEach(function(selector) {
      Array.from(document.querySelectorAll(selector)).forEach(function(element) {
        if (!isVisible(element) || isDisabled(element)) {
          return;
        }
        var text = normalizeText(element.textContent || "").toLowerCase();
        var href = (element.getAttribute("href") || "").toLowerCase();
        var score = 0;
        if (text.indexOf("download") >= 0) {
          score += 8;
        }
        if (href.indexOf("download") >= 0) {
          score += 5;
        }
        if (element.id && element.id.toLowerCase().indexOf("download") >= 0) {
          score += 6;
        }
        if (score >= 8) {
          scored.push({
            element: element,
            score: score
          });
        }
      });
    });

    return chooseBest(scored);
  }

  function hasWaitLabel(text) {
    return /\bwait\b|\bseconds?\b|\bsec\b/.test(text || "");
  }

  function isActionableHttpHref(href) {
    var value = String(href || "").trim();
    if (!value || value.indexOf("#") === 0 || /^javascript:/i.test(value)) {
      return false;
    }
    try {
      var url = new URL(value, location.href);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch (error) {
      return false;
    }
  }

  function isPaheContinueReadyLink(element) {
    if (!element) {
      return false;
    }
    var href = String(element.getAttribute("href") || "").trim();
    var text = normalizeText(element.textContent || element.value || "").toLowerCase();
    if (!isActionableHttpHref(href)) {
      return false;
    }
    if (hasWaitLabel(text)) {
      return false;
    }
    try {
      var url = new URL(href, location.href);
      if (url.hostname.indexOf("kwik.") >= 0) {
        return true;
      }
      if (/\/f\//i.test(url.pathname) || /\/d\//i.test(url.pathname)) {
        return true;
      }
      return /continue|get link|proceed|skip/i.test(text);
    } catch (error) {
      return false;
    }
  }

  function findPaheDirectContinueLink() {
    var selectors = [
      "a.redirect[href*='kwik.cx/']",
      "a.redirect[href*='/f/']",
      "a.btn.redirect[href]",
      "a[href*='kwik.cx/f/']"
    ];

    for (var index = 0; index < selectors.length; index += 1) {
      var link = document.querySelector(selectors[index]);
      if (link && isVisible(link) && !isDisabled(link) && isPaheContinueReadyLink(link)) {
        return link;
      }
    }
    return null;
  }

  function findPaheContinueButton() {
    var direct = findPaheDirectContinueLink();
    if (direct) {
      return direct;
    }

    var candidates = Array.from(document.querySelectorAll("a[href], button, input[type='submit']"));
    var scored = [];

    candidates.forEach(function(element) {
      if (!isVisible(element) || isDisabled(element)) {
        return;
      }

      var text = normalizeText(element.textContent || element.value || "").toLowerCase();
      var href = (element.getAttribute("href") || "").toLowerCase();
      var idClass = ((element.id || "") + " " + (element.className || "")).toLowerCase();
      var score = 0;

      if (element.tagName === "A" && !isPaheContinueReadyLink(element)) {
        return;
      }

      if (hasWaitLabel(text)) {
        score -= 8;
      }
      if (/continue|get link|proceed|skip/i.test(text)) {
        score += 13;
      }
      if (/download/i.test(text)) {
        score += 4;
      }
      if (/continue|redirect|skip|download/i.test(idClass)) {
        score += 6;
      }
      if (href.indexOf("kwik") >= 0 || href.indexOf("/d/") >= 0 || href.indexOf("pahe.win") >= 0) {
        score += 6;
      }
      if (element.tagName === "INPUT") {
        score += 2;
      }
      if (element.tagName === "A" && isPaheContinueReadyLink(element)) {
        score += 8;
      }

      if (score >= 10) {
        scored.push({
          element: element,
          score: score
        });
      }
    });

    return chooseBest(scored);
  }

  function findKwikDownloadButton() {
    var specificSelectors = [
      "form[action*='/d/'] button[type='submit']",
      "form[action*='/d/'] input[type='submit']",
      "form[action*='/d/'] button",
      "a.button[href*='/d/']",
      "a[href*='/d/'][class*='button']"
    ];

    for (var index = 0; index < specificSelectors.length; index += 1) {
      var direct = document.querySelector(specificSelectors[index]);
      if (direct && isVisible(direct) && !isDisabled(direct)) {
        return direct;
      }
    }

    var candidates = Array.from(document.querySelectorAll("button, a[href], input[type='submit']"));
    var scored = [];
    candidates.forEach(function(element) {
      if (!isVisible(element) || isDisabled(element)) {
        return;
      }
      var text = normalizeText(element.textContent || element.value || "").toLowerCase();
      var href = (element.getAttribute("href") || "").toLowerCase();
      var score = 0;

      if (/download/i.test(text)) {
        score += 10;
      }
      if (/continue|get link|proceed/i.test(text)) {
        score += 4;
      }
      if (href.indexOf("/d/") >= 0 || href.indexOf("download") >= 0) {
        score += 6;
      }
      if (hasWaitLabel(text)) {
        score -= 5;
      }

      if (score >= 10) {
        scored.push({
          element: element,
          score: score
        });
      }
    });

    return chooseBest(scored);
  }

  async function waitForElement(getElement, timeoutMs) {
    var immediate = getElement();
    if (immediate) {
      return immediate;
    }

    return new Promise(function(resolve) {
      var finished = false;
      var timer = null;
      var interval = null;
      var observer = null;

      function finish(element) {
        if (finished) {
          return;
        }
        finished = true;
        if (timer) {
          clearTimeout(timer);
        }
        if (interval) {
          clearInterval(interval);
        }
        if (observer) {
          observer.disconnect();
        }
        resolve(element || null);
      }

      observer = new MutationObserver(function() {
        var found = getElement();
        if (found) {
          finish(found);
        }
      });

      observer.observe(document.documentElement || document.body, {
        childList: true,
        subtree: true,
        attributes: true
      });

      interval = setInterval(function() {
        var found = getElement();
        if (found) {
          finish(found);
        }
      }, 300);

      timer = setTimeout(function() {
        finish(null);
      }, timeoutMs);
    });
  }

  async function clickElementLikeHuman(element) {
    if (!element) {
      return false;
    }
    element.scrollIntoView({
      behavior: "smooth",
      block: "center"
    });
    await sleep(randomBetween(200, 650));

    ["mouseover", "mousedown", "mouseup", "click"].forEach(function(type) {
      element.dispatchEvent(new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window
      }));
    });

    try {
      element.click();
      return true;
    } catch (error) {
      return false;
    }
  }

  async function clickThenFallbackNavigate(linkElement) {
    if (!linkElement) {
      return false;
    }

    var beforeUrl = location.href;
    var href = linkElement.href || linkElement.getAttribute("href") || "";

    await clickElementLikeHuman(linkElement);
    await sleep(800);

    if (location.href !== beforeUrl) {
      return true;
    }
    if (isActionableHttpHref(href)) {
      window.location.assign(new URL(href, location.href).toString());
      return true;
    }
    return false;
  }

  function preferSameTabNavigation(link) {
    if (!link) {
      return;
    }
    if (link.target && link.target.toLowerCase() === "_blank") {
      link.target = "_self";
    }
  }

  async function handleLocateEpisode(payload) {
    await waitForDocumentReady(30000);
    applyCosmeticHiding();

    if (detectCaptcha()) {
      return {
        status: "captcha",
        reason: "captcha_or_human_check_detected"
      };
    }
    if (isPlayPage()) {
      return {
        status: "already_on_episode"
      };
    }
    if (!isAnimePaheHost()) {
      return {
        status: "failed",
        reason: "Current tab is not an AnimePahe page."
      };
    }

    var episode = Number(payload.episode);
    var link = findEpisodeLink(episode);
    if (link) {
      preferSameTabNavigation(link);
      await clickElementLikeHuman(link);
      return {
        status: "navigating",
        repeat: false
      };
    }

    var paginationAttempt = Number(payload.paginationAttempt) || 0;
    if (paginationAttempt < APP.LIMITS.MAX_PAGE_NAVIGATION) {
      var nextLink = findNextPaginationLink();
      if (nextLink) {
        await clickElementLikeHuman(nextLink);
        return {
          status: "navigating",
          repeat: true
        };
      }
    }

    return {
      status: "failed",
      reason: "Episode link not found. Site structure may have changed."
    };
  }

  async function handleOpenDownloadLink(payload) {
    await waitForDocumentReady(30000);
    applyCosmeticHiding();

    if (detectCaptcha()) {
      return {
        status: "captcha",
        reason: "captcha_or_human_check_detected"
      };
    }

    if (isKwikHost()) {
      return {
        status: "already_ready"
      };
    }

    if (isAnimePaheHost() && isPlayPage()) {
      var resolutionOption = await waitForElement(function() {
        return findResolutionOption(payload.preferredQuality, payload.preferEnglishDub);
      }, 10000);

      if (resolutionOption) {
        await clickElementLikeHuman(resolutionOption);
        await sleep(randomBetween(350, 900));
      }

      var playDownloadOption = await waitForElement(function() {
        return findPlayPageDownloadOption(payload.preferredQuality, payload.preferEnglishDub);
      }, 12000);

      if (playDownloadOption) {
        preferSameTabNavigation(playDownloadOption);
        var playDownloadHref = playDownloadOption.href || playDownloadOption.getAttribute("href") || "";
        await clickElementLikeHuman(playDownloadOption);
        if (isDirectDownloadOption(playDownloadOption)) {
          return {
            status: "download_triggered",
            clickedAt: Date.now(),
            selectedUrl: playDownloadHref
          };
        }
        return {
          status: "navigating",
          clickedAt: Date.now(),
          selectedUrl: playDownloadHref
        };
      }
    }

    var link = findDownloadLink(payload.preferredQuality, payload.preferEnglishDub);
    if (!link) {
      return {
        status: "failed",
        reason: "No download link was found on this page."
      };
    }

    preferSameTabNavigation(link);
    var linkHref = link.href || link.getAttribute("href") || "";
    await clickElementLikeHuman(link);
    return {
      status: "navigating",
      clickedAt: Date.now(),
      selectedUrl: linkHref
    };
  }

  async function handleClickFinalDownload() {
    await waitForDocumentReady(30000);
    applyCosmeticHiding();

    if (detectCaptcha()) {
      return {
        status: "captcha",
        reason: "captcha_or_human_check_detected"
      };
    }

    if (isPaheWinHost()) {
      var continueButton = await waitForElement(function() {
        return findPaheContinueButton();
      }, 90000);
      if (!continueButton) {
        return {
          status: "failed",
          reason: "Continue button not found on pahe.win."
        };
      }

      preferSameTabNavigation(continueButton);
      if (continueButton.tagName === "A") {
        await clickThenFallbackNavigate(continueButton);
      } else {
        await clickElementLikeHuman(continueButton);
      }
      return {
        status: "navigating",
        clickedAt: Date.now()
      };
    }

    if (isKwikHost()) {
      var kwikButton = await waitForElement(function() {
        return findKwikDownloadButton();
      }, 90000);
      if (!kwikButton) {
        return {
          status: "failed",
          reason: "Download button not found on kwik page."
        };
      }

      await clickElementLikeHuman(kwikButton);
      return {
        status: "download_triggered",
        clickedAt: Date.now()
      };
    }

    var button = await waitForElement(findFinalDownloadButton, 70000);
    if (!button) {
      return {
        status: "failed",
        reason: "Final download button not found."
      };
    }

    if (isDisabled(button)) {
      button = await waitForElement(function() {
        var candidate = findFinalDownloadButton();
        return candidate && !isDisabled(candidate) ? candidate : null;
      }, 70000);
    }

    if (!button) {
      return {
        status: "failed",
        reason: "Final download button stayed disabled."
      };
    }

    await clickElementLikeHuman(button);
    return {
      status: "download_triggered",
      clickedAt: Date.now()
    };
  }

  async function handleGetAnimeInfo() {
    await waitForDocumentReady(30000);

    if (!isAnimePaheHost()) {
      return {
        status: "failed",
        reason: "Current page is not AnimePahe."
      };
    }

    var animeUrl = detectAnimePageUrl();
    if (!animeUrl) {
      return {
        status: "failed",
        reason: "Unable to detect AnimePahe anime URL from this page."
      };
    }

    return {
      status: "ok",
      animeUrl: animeUrl,
      animeTitle: detectAnimeTitle(),
      totalEpisodes: detectTotalEpisodes()
    };
  }

  async function handleAction(message) {
    if (!message || message.type !== APP.MSG.TAB_ACTION) {
      return undefined;
    }

    if (message.action === APP.ACTIONS.LOCATE_EPISODE) {
      return handleLocateEpisode(message);
    }
    if (message.action === APP.ACTIONS.OPEN_DOWNLOAD_LINK) {
      return handleOpenDownloadLink(message);
    }
    if (message.action === APP.ACTIONS.CLICK_FINAL_DOWNLOAD) {
      return handleClickFinalDownload();
    }
    if (message.action === APP.ACTIONS.GET_ANIME_INFO) {
      return handleGetAnimeInfo();
    }

    return {
      status: "failed",
      reason: "Unknown action."
    };
  }

  browser.runtime.onMessage.addListener(function(message) {
    return handleAction(message).catch(function(error) {
      return {
        status: "failed",
        reason: error && error.message ? error.message : String(error)
      };
    });
  });
})();
