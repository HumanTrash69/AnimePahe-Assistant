# Architecture

AnimePahe Assistant ships as two self-contained WebExtensions. Each package has its own manifest and background entry point. Both use the same episode catalog implementation and similar UI and content scripts.

## Contents

- [Project structure](#project-structure)
- [Manifests and browser entry points](#manifests-and-browser-entry-points)
- [Messaging and domain access](#messaging-and-domain-access)
- [Episode discovery and selection](#episode-discovery-and-selection)
- [Queue and download lifecycle](#queue-and-download-lifecycle)
- [Persistence and recovery](#persistence-and-recovery)
- [Tests](#tests)

## Project structure

| Location | Responsibility |
| --- | --- |
| [`fifefox/`](../fifefox/) | Firefox package. The directory name retains its original spelling. |
| [`chrome/`](../chrome/) | Chromium Manifest V3 package. |
| `background/` in each package | Queue state, tab orchestration, download tracking, and recovery. |
| `content/automation.js` in each package | Page inspection, episode discovery requests, and interaction with resolution and download controls. |
| `popup/`, `sidebar/`, `fullpage/` in each package | Toolbar launcher, queue panel, and queue tab. Both queue views load the package's `sidebar/sidebar.js`. |
| `shared/` in each package | Constants, browser API compatibility, domain registry and UI, themes, and an installed copy of the catalog. |
| [`shared/episodes.js`](../shared/episodes.js) | Source of truth for episode discovery, display sorting, and selection. |
| [`scripts/sync-episodes.cjs`](../scripts/sync-episodes.cjs) | Copies the catalog source into both packages. The catalog tests verify that those copies match. |
| [`tests/`](../tests/) | Catalog tests and browser integration suites. |

Each package can be loaded directly as shipped. If the shared catalog changes, run `node scripts/sync-episodes.cjs` from the repository root before testing either package. Other similar files are maintained in the two package directories.

## Manifests and browser entry points

| Component | Firefox | Chromium |
| --- | --- | --- |
| Manifest | [Manifest V2](../fifefox/manifest.json) | [Manifest V3](../chrome/manifest.json) |
| Background | Persistent background scripts listed in the manifest | [`chrome_worker.js`](../chrome/background/chrome_worker.js) imports packaged scripts and the controller |
| Launchers | `browser_action` and `sidebar_action` | `action` and `side_panel` |
| Host declarations | Default-domain patterns in `permissions` and requestable patterns in `optional_permissions` | `host_permissions` and `optional_host_permissions` |
| Browser API use | Native Firefox `browser` APIs | A `browser` facade over `chrome`, including a bridge for asynchronous message handlers |

The Chromium popup resolves the current window before the user clicks the panel button. Calling `sidePanel.open()` directly from the click preserves the user gesture. The full-tab button opens a separate extension page and remains available when panel opening is unavailable. Chromium startup still requires the worker, storage, and alarm APIs. See the [browser compatibility table](../README.md#browser-compatibility) for test results.

## Messaging and domain access

The queue views send `GET_STATE`, `START_AUTOMATION`, `PAUSE_AUTOMATION`, `RESUME_AUTOMATION`, `STOP_AUTOMATION`, and `CLEAR_EVENTS` through `runtime.sendMessage()`. The controller sends `STATE_UPDATE` after persisting changes. The sidebar's **Auto Fill URL** sends `GET_ACTIVE_ANIME_INFO`; the controller asks the active tab for metadata or derives a listing URL from a recognized anime or play URL as a fallback. Domain changes use `CHANGE_CUSTOM_DOMAIN`. The theme UI reads and writes its own storage key and listens for storage changes.

The background sends `TAB_ACTION` to the automation tab for episode discovery, metadata, opening a download option, or triggering the final step. The content script returns a status and data, a failure reason, or a CAPTCHA status. The background owns the queue and chooses the next action.

The manifest injects scripts at `document_idle` on the default AnimePahe, Pahe, and Kwik domains. On an alternate domain, the background checks the origin and its enabled role, confirms browser permission, then injects packaged scripts with `scripting.executeScript()`. It also runs the sorting helper on recognized anime listing URLs on alternate domains as the tabs finish loading. Role-specific handlers keep listing work on AnimePahe pages and redirect or final-download actions on the corresponding sites. See [Permissions and privacy](permissions-and-privacy.md).

## Episode discovery and selection

1. **Discover releases.** The catalog derives the anime session from the page URL and fetches the host's `/api` release listing with `sort=episode_asc`. It validates page numbers and release sessions. It retries selected transient failures and honors bounded `Retry-After` delays.
2. **Fall back to the listing.** If the release request fails on an anime listing page, the catalog reads rendered cards with same-origin play links. In an automation tab it can follow the site's pager, wait for changed card content, and retry a stalled page where the controls permit it. Active-tab metadata collection leaves the pager alone.
3. **Classify and sort.** Regular episodes have positive integer numbers and lack a special marker. Decimal numbers, recognizable special labels, and explicit metadata can identify extras. The parser recognizes combined episode numbers separately. The catalog retains the associated play URL and session, deduplicates repeated sessions, sorts by numeric episode, and detects conflicting records.
4. **Resolve the request.** A single repeated number prioritizes an exact displayed match, including a combined release that contains that number. An exact discovery stops on the matching page and returns that release. Otherwise, a range uses regular-episode positions if they fit, or matches displayed endpoints. **Use website episode numbers only** forces displayed-number matching. **Download all episodes** requests the full listing.
5. **Apply the specials preference.** For multi-episode ranges, regular episodes define the bounds. With specials enabled, identifiable extras can be included from the first selected episode up to the next regular episode after the range. An unnumbered extra needs usable ordering information for placement. Unclear entries may be omitted from a range, while Download all can include additional releases that have usable play links. Combined releases can remain part of Download all with specials off.

The **display order** is handled separately. Where AnimePahe exposes an ascending sort control, the script selects it. On an unpaginated list it can move existing cards into numeric order and watch for dynamically loaded rows. Download selection independently interprets and sorts the catalog.

## Queue and download lifecycle

**Start** validates the submitted jobs and replaces the previous run. A job starts as an unresolved anime and range. The first task for that job opens a background tab and resolves the selection, then the controller expands it into one task per selected release. It saves the selected session and play URL before attempting navigation. Jobs retain their submitted order, and releases within a resolved range follow the catalog order.

The queue runs one release at a time through `OPEN_ANIME_PAGE`, `SELECT_EPISODE` when resolution is needed, `OPEN_DOWNLOAD_LINK`, `FINAL_DOWNLOAD` when needed, `WAIT_DOWNLOAD`, and `CLEANUP`.

- The content script scores available quality and audio options, applies the preferences, and interacts with the page's download controls. Pahe and Kwik handlers manage intermediate and final steps. For a recognized Pahe redirect on a default domain, the background can fetch its HTML and extract a candidate Kwik link. Otherwise the controller continues through the website's normal navigation flow.
- Browser downloads are discovered through `downloads.search()`. The controller inspects recent records and prefers matches based on alternate domains that are enabled and text associated with default domains. It falls back to a recent unclaimed record when no match is found. This fallback can misattribute an unrelated download. Once the controller claims an ID, it polls that ID for completion, interruption, or timeout. Check the browser's Downloads view when confirming a file.
- On completion, the controller records the result and closes tracked automation tabs. A failure can reopen the task up to its retry budget. Once that budget is spent, it records the failure and advances. Zero retries permits the initial attempt only.

## Persistence and recovery

The controller saves the run state and recent anime in `storage.local` at checkpoints. That includes unresolved jobs, resolved tasks, the active stage, known download IDs, results, and a bounded event log. The queue form is built when a view opens. Saved run configuration describes that run, while the theme and alternate domains have their own persistent settings.

**Pause** preserves the active task. Detected CAPTCHA challenges put the queue in the paused state for manual verification. **Resume** continues the run, while **Stop** clears pending work and closes tracked tabs. Browser file transfers are managed separately. **Clear events** affects the event log.

The Firefox controller reloads the saved state when its background initializes and checks saved tab IDs. A saved ID can refer to a different tab after a browser restart, so a recovered Firefox run warrants checking the browser tabs before interacting with it.

Chromium keeps a marker in `storage.session` to distinguish a worker restart from a new browser session. It clears stale tab IDs on a new session, retains saved download checkpoints, and registers startup and alarm handlers so an active run can recover with its UI closed. While processing, it uses a 30-second recovery alarm and a periodic browser API call. Pausing or finishing removes the running alarm and the worker clears its heartbeat when the runner exits. A paused run awaits **Resume** after recovery.

## Tests

Run the suites from the repository root with Node.js. The catalog suite exercises the shared episode logic in a VM with fixture release responses. The integration suites launch isolated browser profiles and serve local fixture sites on loopback port 80, so run them serially with that port available.

```sh
node --test tests/episode-order.test.cjs
node --test --test-concurrency=1 tests/chrome-extension.test.cjs tests/firefox-domains.test.cjs
```

- [Catalog tests](../tests/episode-order.test.cjs) cover package synchronization, offset numbering, exact and positional matches, combined releases, specials, duplicate handling, and long paginated API listings.
- [Firefox integration](../tests/firefox-domains.test.cjs) uses GeckoDriver to exercise native views, themes, optional permission approval and denial, and fixture downloads on default and alternate domains. Put GeckoDriver on `PATH` or set `GECKODRIVER`. Set `FIREFOX_BINARY` if needed.
- [Chromium integration](../tests/chrome-extension.test.cjs) uses DevTools to install the unpacked build, exercise the popup and side panel, test delayed and stalled pagination, and stop the worker mid-download to verify recovery. Set `CHROME_BINARY` if needed. The alternate-domain success test uses a separate fixture installation with a pre-granted origin, so native Chromium permission prompts need a separate test.

The fixture suites exercise known website structures. A release check should also cover native permission dialogs, profile restart, overlapping unrelated browser downloads, and the long-list workflow on each advertised browser. The Chromium integration harness uses newer popup and panel test APIs than the production manifest's Chrome 121 floor. See [current compatibility](../README.md#browser-compatibility) for audit results.

[Back to the README](../README.md)
