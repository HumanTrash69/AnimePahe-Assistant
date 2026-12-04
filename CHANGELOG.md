# Changelog

This history uses **1.0** and **2.0** as the public version names. For reference, the original Firefox manifest identifies that snapshot as `0.1.0`, and both current manifests identify the 2.0 build as `2.0.0`.

## 2.0 · Current source

### Browser support

- Preserved the independent Firefox Manifest V2 package, persistent background controller, native sidebar, and full tab.
- Added a separate Chromium Manifest V3 package with a toolbar action, native side-panel launcher, and full-tab option. Its service worker uses queue checkpoints, a browser-session marker, and an alarm to recover active work.
- Added automated Chromium coverage for the popup, side panel, fixture downloads, and service-worker restart. Edge and Brave were also exercised during the pre-release audit. See the [compatibility status](README.md#browser-compatibility) for the coverage and remaining gaps on each browser.

### Domains and interface

- Added **Domain settings** to the popup, sidebar, and full tab so users can add a new domain when AnimePahe or a download site moves. **Alternate domains** use the AnimePahe, Pahe redirect, or Kwik download role and require browser approval.
- Added `animepahe.pw` as a default domain and removed the misspelled `anmepahe.org` entry. Default host matching enforces hostname boundaries.
- Added locally saved **Light**, **AnimePahe**, and **Dark** themes that synchronize across open views. Kept **Auto Fill URL** in the sidebar and side panel.
- Added the GitHub shortcut to the toolbars and **Clear events** to both queue views. Runs with failed episodes display **Finished with errors**.

### Episodes and downloads

- Added ascending display handling and a separately sorted episode catalog for the queue. The catalog uses the release API with a rendered-list fallback for unavailable API responses.
- Added position-based ranges, a **Use website episode numbers only** override, and exact single-episode matching. Repeating a displayed episode number in both fields prioritizes the exact release and lets the scan stop when it finds it. An exact request can also match a combined release.
- Added **Download all episodes** and **Also download any specials**. Fractional and identifiable special releases can accompany a range while regular episodes determine its list positions.
- Improved paginated discovery with overlapping-release deduplication, waits for fresh episode cards, retries of supported stalled pages, and handling of transient API errors.
- Increased the default retry count from two to five. Corrected the earlier behavior that treated zero retries as a request to use the default. Event messages now render as text.
- Added regression coverage for offset numbering, long paginated listings, combined releases, specials, alternate-domain permissions, and separate browser packages. See [tests and regression strategy](docs/architecture.md#tests).

Current manifests are available for [Firefox](fifefox/manifest.json) and [Chromium](chrome/manifest.json).

## 1.0 · Original Firefox build

- Firefox Manifest V2 extension with a toolbar popup, native sidebar, full tab, and persistent background script.
- Supported multiple anime entries, numeric episode ranges, sidebar URL autofill, preferred quality, and an English dub preference.
- Included adjustable delays and retries, start/pause/resume/stop controls, manual CAPTCHA handling, download monitoring, and persisted-session recovery.
- Used a fixed list of supported hosts and a default of two retries. The original queue expanded the entered values into absolute episode numbers.

[Original Firefox manifest](https://github.com/HumanTrash69/AnimePahe-Assistant/blob/aa4a638c4f0434c4a10f9f70b860dcb56c078735/fifefox/manifest.json) · [Original sidebar](https://github.com/HumanTrash69/AnimePahe-Assistant/blob/aa4a638c4f0434c4a10f9f70b860dcb56c078735/fifefox/sidebar/sidebar.html) · [Original controller](https://github.com/HumanTrash69/AnimePahe-Assistant/blob/aa4a638c4f0434c4a10f9f70b860dcb56c078735/fifefox/background/background.js)
