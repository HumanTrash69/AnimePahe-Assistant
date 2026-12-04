/* Shared by the content script and the background queue in both packages. */
(function episodeCatalog(scope) {
  "use strict";
  if (scope.ANIMEPAHE_EPISODES) return;

  function animeSession(url) {
    return new URL(url).pathname.match(/^\/(?:anime|play)\/([\w-]+)(?:\/|$)/)?.[1];
  }

  function numberOf(value) {
    const raw = String(value ?? "").trim();
    const text = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw) ? raw.replace(/,/g, "") : raw;
    if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
    const number = Number(text);
    return number > 0 && number <= Number.MAX_SAFE_INTEGER ? number : null;
  }

  function sorted(entries) {
    const byNumber = new Map();
    const bySession = new Map();
    for (const entry of entries) {
      const prior = byNumber.get(entry.episode);
      const sameSession = bySession.get(entry.session);
      if ((!isSpecial(entry) && prior && prior.session !== entry.session)
        || (sameSession && sameSession.episode !== entry.episode)) {
        throw new Error("Conflicting episode numbers or sessions in this listing. Refresh the anime page and try again.");
      }
      if (!isSpecial(entry)) byNumber.set(entry.episode, entry);
      if (!sameSession || (isSpecial(entry) && !isSpecial(sameSession))) bySession.set(entry.session, entry);
    }
    return [...bySession.values()].sort((a, b) => order(a) - order(b) || Number(isSpecial(a)) - Number(isSpecial(b)));
  }

  function order(entry) {
    return entry.episode ?? entry.after ?? Infinity;
  }

  function isSpecial(entry) {
    return entry.special === true || !Number.isInteger(entry.episode);
  }

  function singleEpisode(task) {
    if (!task || task.downloadAll) return null;
    if (task.fromPosition == null) return task.episode ?? null;
    return task.fromPosition === task.toPosition ? task.fromPosition : null;
  }

  function exactEpisode(entries, task) {
    const episode = singleEpisode(task);
    if (episode === null) return null;
    const matches = entries.filter(entry => entry.episode === episode);
    const main = matches.filter(entry => !isSpecial(entry));
    if (main.length) return sorted(main)[0];
    if (task.includeSpecials !== false && matches.length === 1) return matches[0];
    const combined = entries.find(entry => entry.combined
      && entry.firstEpisode <= episode && episode <= entry.lastEpisode);
    return combined ? { ...combined, episode } : null;
  }

  const specialLabel = /\b(?:specials?|ova|oad|bonus episode|recap)\b/i;

  // Only use a neighbouring main release to place an unnumbered special when
  // the site's traversal is ascending. Keep unplaced extras for Download all.
  function placeExtras(entries, ascending) {
    let after = 0;
    for (const entry of entries) {
      if (!isSpecial(entry)) after = entry.episode;
      else if (entry.episode === null && ascending) entry.after = after;
    }
  }

  function select(entries, task) {
    const match = exactEpisode(entries, task);
    if (match) return [match];
    const catalog = sorted(entries);
    // Tasks saved before positional ranges were introduced contain absolute numbers.
    if (task.fromPosition == null) {
      const release = catalog.find(entry => entry.episode === task.episode);
      if (!release) throw new Error("Episode link not found for episode " + task.episode + ".");
      return [release];
    }
    const main = catalog.filter(entry => !isSpecial(entry));
    const available = task.includeSpecials === false ? catalog.filter(entry => !isSpecial(entry) || entry.combined) : catalog;
    if (task.downloadAll) {
      if (!available.length) throw new Error("No matching releases found.");
      return available;
    }
    const from = task.fromPosition;
    const to = task.toPosition;
    const positional = !task.websiteNumbers && to <= main.length;
    const first = positional ? main[from - 1] : main.find(entry => entry.episode === from);
    const last = positional ? main[to - 1] : main.find(entry => entry.episode === to);
    if (first && last) {
      const next = main[main.indexOf(last) + 1];
      return available.filter(entry => order(entry) >= first.episode && order(entry) < (next?.episode ?? Infinity));
    }
    throw new Error("Choose two listed episode numbers" + (task.websiteNumbers ? "." :
      " or two positions from 1 to " + main.length + ".") + " Requested " + from + "–" + to + ".");
  }

  function ascending(entries) {
    const seen = new Set();
    let previous = -Infinity;
    for (const entry of entries) {
      if (entry.episode === null || seen.has(entry.session)) continue;
      if (entry.episode < previous) return false;
      previous = entry.episode;
      seen.add(entry.session);
    }
    return true;
  }

  function rangeCovered(entries, task) {
    if (!task || task.downloadAll || !task.toPosition || !ascending(entries)) return false;
    const main = sorted(entries).filter(entry => !isSpecial(entry));
    // One following main episode closes the interval for trailing specials.
    return task.websiteNumbers
      ? main.some(entry => entry.episode === task.toPosition) && main.at(-1).episode > task.toPosition
      : main.length > task.toPosition;
  }

  function domRows() {
    const anime = animeSession(location.href);
    const rows = new Map();
    const listing = document.querySelector(".episode-list-wrapper .episode-list, .episode-list") || document;
    for (const link of listing.querySelectorAll("a[href*='/play/']")) {
      const url = new URL(link.href);
      const path = url.pathname.match(/^\/play\/([\w-]+)\/([\w-]+)\/?$/);
      if (url.origin !== location.origin || !path || path[1] !== anime) continue;
      const numbered = link.closest("[data-episode]");
      const row = link.closest(".episode-wrap") || numbered || link;
      if (rows.has(row)) continue;
      const badge = row.querySelector(".episode-number");
      const label = badge?.textContent || link.textContent;
      const pattern = badge ? /(?:^|\s)Ep(?:isode)?\.?\s*([\d,]+(?:\.\d+)?)$/i : /^Ep(?:isode)?\.?\s*([\d,]+(?:\.\d+)?)$/i;
      const labelNumber = numberOf(label.trim().match(pattern)?.[1] ?? label);
      const episode = (badge ? labelNumber : null) ?? numberOf(numbered?.dataset.episode)
        ?? numberOf(badge?.dataset.episode) ?? labelNumber;
      url.hash = "";
      const special = specialLabel.test(label) || row.matches("[data-special='1'], [data-special='true']");
      const interval = label.trim().match(/(?:^|\bEp(?:isode)?\.?\s*)([\d,]+)\s*[-–]\s*([\d,]+)$/i);
      rows.set(row, {
        episode: interval ? null : episode, special, combined: !!interval,
        firstEpisode: numberOf(interval?.[1]), lastEpisode: numberOf(interval?.[2]),
        label: label.trim(), session: path[2], playUrl: url.href
      });
    }
    return rows;
  }

  const pager = ".pagination .page-link, .pagination a, a[rel='next'], a[rel='prev']";
  let observing = false;
  function showAscending() {
    if (observing || !/^\/anime\/[\w-]+\/?$/.test(location.pathname)) return;
    observing = true;
    let selectedNativeOrder = false;
    let timer;
    function arrange() {
      const group = document.querySelector(".episode-bar .btn-group-toggle");
      if (group) {
        const controls = [...group.querySelectorAll("label, button, a")];
        const asc = controls.find(el => /^asc(?:ending)?$/i.test(el.textContent.trim()));
        if (asc && !selectedNativeOrder && group.querySelector(".active, :checked") && domRows().size) {
          selectedNativeOrder = true;
          if (!asc.matches(".active") && !asc.querySelector(":checked")) asc.click();
        }
        return;
      }
      if (document.querySelector(pager)) return;
      // Move existing sibling cards only within their own slots. Other nodes and
      // handlers remain in place, including site controls.
      const groups = new Map();
      for (const [node, entry] of domRows()) {
        if (entry.episode === null && !entry.special) continue;
        const parent = node.parentNode;
        if (!groups.has(parent)) groups.set(parent, []);
        groups.get(parent).push({ node, ...entry });
      }
      for (const items of groups.values()) {
        const ordered = items.slice();
        if (!ascending(ordered) && ascending(ordered.slice().reverse())) ordered.reverse();
        placeExtras(ordered, ascending(ordered));
        ordered.sort((a, b) => order(a) - order(b));
        if (ordered.every((item, i) => item === items[i])) continue;
        const slots = items.map(({ node }) => {
          const slot = document.createComment("");
          node.replaceWith(slot);
          return slot;
        });
        slots.forEach((slot, i) => slot.replaceWith(ordered[i].node));
      }
    }
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(arrange, 50);
    }).observe(document.documentElement, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["href", "data-episode", "class", "checked"]
    });
    arrange();
  }

  async function readPage(anime, page) {
    const url = new URL("/api", location.origin);
    url.search = new URLSearchParams({ m: "release", id: anime, sort: "episode_asc", page });
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await fetch(url, {
          credentials: "same-origin", redirect: "error",
          headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
          signal: AbortSignal.timeout(15000)
        });
      } catch (error) {
        if (attempt >= 2) throw error;
      }
      if (response?.ok) {
        const data = await response.json();
        if (!Array.isArray(data.data) || Number(data.current_page) !== page
          || !Number.isSafeInteger(Number(data.last_page)) || Number(data.last_page) < page) {
          throw new Error("Unexpected episode pagination on page " + page + ".");
        }
        return data;
      }
      if (response && (attempt >= 2 || ![408, 429, 500, 502, 503, 504].includes(response.status))) {
        throw new Error("Episode listing returned HTTP " + response.status + ".");
      }
      const retryAfter = response?.headers?.get("Retry-After");
      const waitMs = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
      if (waitMs > 60000) throw new Error("Episode listing returned HTTP " + response.status + " and asked for a longer retry delay.");
      await new Promise(resolve => setTimeout(resolve, Math.max((attempt + 1) * 1000, waitMs || 0)));
    }
  }

  function pageNumber(control) {
    if (!control) return null;
    const hrefPage = control.getAttribute("href")?.match(/[?&]page=(\d+)(?:[&#]|$)/)?.[1];
    const text = control.dataset.page || control.closest("[data-page]")?.dataset.page || hrefPage
      || control.textContent.trim().match(/^\d+\b/)?.[0];
    const page = Number(text);
    return Number.isSafeInteger(page) && page > 0 ? page : null;
  }

  function pagination() {
    const nav = document.querySelector(".episode-list-wrapper .pagination") || document.querySelector(".pagination");
    const current = nav?.querySelector("[aria-current='page'], .page-item.active .page-link") || nav?.querySelector(".active");
    const controls = nav ? [...nav.querySelectorAll(".page-link, a, button")]
      : [...document.querySelectorAll("a[rel='next'], a[rel='prev']")];
    return { current: pageNumber(current), controls };
  }

  function enabledControl(control) {
    return !control.closest(".disabled, :disabled, [aria-disabled='true'], .active, [aria-current='page']");
  }

  function adjacentControl({ controls }, page, offset) {
    const enabled = controls.filter(enabledControl);
    return enabled.find(el => pageNumber(el) === page + offset) || enabled.find(el => {
      if (pageNumber(el)) return false;
      const label = [el.rel, el.getAttribute("aria-label"), el.title, el.textContent].join(" ");
      return offset === 1
        ? !/\blast\b/i.test(label) && /\bnext\b|[›→]/i.test(label)
        : !/\bfirst\b/i.test(label) && /\bprev(?:ious)?\b|[‹←]/i.test(label);
    });
  }

  function renderedPage(page, previous, lastKnown = 1, task) {
    return new Promise((resolve, reject) => {
      let lastSnapshot;
      let settle;
      function cleanup() {
        observer.disconnect();
        clearTimeout(deadline);
        clearTimeout(settle);
      }
      function check(settled = false) {
        const nav = pagination();
        if (nav.current !== page && (nav.current || previous?.nav.current)) return;
        if (document.querySelector(".episode-list[aria-busy='true']")) return;
        const rows = [...domRows().values()];
        if (!rows.length) return;
        const snapshot = JSON.stringify(rows);
        if (previous) {
          // Ignore a change to the page number while the old cards are still on screen.
          if (snapshot === previous.snapshot) return;
        } else {
          if (snapshot !== lastSnapshot) {
            lastSnapshot = snapshot;
            clearTimeout(settle);
            settle = null;
            settled = false;
          }
          if (!settled) {
            settle ||= setTimeout(() => { settle = null; check(true); }, 250);
            return;
          }
        }
        // Cards and the pager can be replaced separately. A known later page
        // means a temporarily missing Next control cannot be the end.
        const lastPage = Math.max(lastKnown, ...nav.controls.map(control => pageNumber(control) || 0));
        const next = adjacentControl(nav, page, 1);
        let match;
        try {
          match = exactEpisode(rows, task);
        } catch (error) {
          cleanup();
          reject(error);
          return;
        }
        if (lastPage > page && !next && !match) return;
        cleanup();
        resolve({ rows, snapshot, nav, next, lastPage, match });
      }
      const observer = new MutationObserver(() => check());
      const deadline = setTimeout(() => {
        cleanup();
        reject(new Error(previous ? "Episode page " + page + " did not load new cards."
          : "Episode link not found. The first episode page did not finish loading."));
      }, previous ? 15000 : 5000);
      // Wait on the site's actual updates. Background tabs throttle timer polls
      // heavily enough to make repeated polling slow on long listings.
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      check();
    });
  }

  async function domCatalog(followPager, task) {
    if ((pagination().current || 1) !== 1) throw new Error("Episode discovery must start on the first page.");
    const entries = [];
    let skipped = 0;
    let previous;
    let lastKnown = 1;
    let lastClick = 0;
    const seen = new Set();
    for (let page = 1; ; page++) {
      let rendered;
      try {
        rendered = await renderedPage(page, previous, lastKnown, task);
      } catch (error) {
        if (!previous) throw error;
        const nav = pagination();
        let retry;
        if (nav.current === page - 1) retry = adjacentControl(nav, page - 1, 1);
        else if (nav.current === page) {
          const back = adjacentControl(nav, page, -1);
          if (back) {
            back.click();
            const prior = await renderedPage(page - 1, null);
            retry = prior.next;
          }
        }
        if (!retry && previous.next?.isConnected && enabledControl(previous.next)) retry = previous.next;
        if (!retry) throw error;
        lastClick = Date.now();
        retry.click();
        rendered = await renderedPage(page, previous, lastKnown, task);
      }
      const { rows, snapshot, nav, match } = rendered;
      if (match) return { entries: [match], skipped: 0 };
      lastKnown = rendered.lastPage;
      if (!nav.current) {
        if (seen.has(snapshot)) throw new Error("The episode pager repeated an earlier page.");
        seen.add(snapshot);
      }
      for (const row of rows) {
        if (!task?.downloadAll && (row.combined || (row.episode === null && !row.special))) skipped++;
        else entries.push(row);
      }
      const sortLabel = document.querySelector(".episode-bar .btn-group-toggle .active")?.textContent.trim() || "";
      const descending = /^desc/i.test(sortLabel);
      // A site without a sort control may show ascending cards within a page
      // while serving the pages newest-first. Verify the order across a boundary.
      const covered = !descending && (/^asc/i.test(sortLabel) || page > 1) && rangeCovered(entries, task);
      const next = covered ? null : rendered.next;
      if (!next) {
        const sequence = descending || !ascending(entries) ? entries.slice().reverse() : entries;
        placeExtras(sequence, ascending(sequence));
        return { entries: sorted(entries), skipped };
      }
      if (!followPager) throw new Error("More episode pages are available.");
      previous = rendered;
      const pause = 500 - (Date.now() - lastClick);
      if (pause > 0) await new Promise(resolve => setTimeout(resolve, pause));
      lastClick = Date.now();
      next.click();
    }
  }

  async function readCatalog({ followPager = false, task } = {}) {
    const anime = animeSession(location.href);
    if (!anime) throw new Error("Open an AnimePahe anime page to read its episode list.");
    const entries = [];
    let skipped = 0;
    let last = 1;
    for (let page = 1; page <= last; page++) {
      let data;
      try {
        data = await readPage(anime, page);
      } catch (error) {
        if (!/^\/anime\//.test(location.pathname)) throw error;
        // Start again at the first rendered page. Never combine a partial API
        // result with cards from a possibly different sort order.
        try {
          return await domCatalog(followPager, task);
        } catch (fallbackError) {
          throw new Error(fallbackError.message + " Release API page " + page + ": " + error.message);
        }
      }
      if (page === 1) last = Number(data.last_page);
      if (Number(data.last_page) !== last || (!data.data.length && last > 1)) {
        throw new Error("The episode listing changed during pagination. Try again.");
      }
      const pageEntries = [];
      for (const release of data.data) {
        const episode = numberOf(release?.episode);
        const label = String(release?.title || release?.episode || "");
        const special = [true, 1, "1"].includes(release?.special) || specialLabel.test(release?.episode)
          || /^(?:special|ova|oad|bonus episode|recap)(?:\s+\d+(?:\.\d+)?|:.*)?$/i.test(label.trim());
        const combined = numberOf(release?.episode2) !== null;
        if (!task?.downloadAll && ((episode === null && !special) || (combined && singleEpisode(task) === null))) {
          skipped++;
          continue;
        }
        if (typeof release.session !== "string" || !/^[\w-]+$/.test(release.session)) {
          throw new Error("Missing or invalid play session for episode " + episode + ".");
        }
        pageEntries.push({ episode: combined ? null : episode, special, combined, firstEpisode: episode,
          lastEpisode: numberOf(release.episode2), label: combined ? episode + "–" + release.episode2 : label,
          session: release.session, playUrl: location.origin + "/play/" + anime + "/" + release.session });
      }
      const match = exactEpisode(pageEntries, task);
      if (match) return { entries: [match], skipped: 0 };
      entries.push(...pageEntries);
      if (page < last && rangeCovered(entries, task)) break;
    }
    placeExtras(entries, ascending(entries));
    return { entries: sorted(entries), skipped };
  }

  scope.ANIMEPAHE_EPISODES = Object.freeze({ readCatalog, select, showAscending });
})(globalThis);
