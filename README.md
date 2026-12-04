# AnimePahe Assistant

![AnimePahe Assistant icon](fifefox/icons/icon-96.png)

**Desktop browser extension for queuing episode downloads from AnimePahe.**

Choose an anime, an episode range, and a preferred quality. AnimePahe Assistant reads the available releases, works through your queue in a browser tab, and displays progress and errors as it goes. Use it for downloads you are authorized to make.

## Contents

[Features](#features) · [Browser compatibility](#browser-compatibility) · [Screenshots](#screenshots) · [Installation](#installation) · [Getting started](#getting-started) · [Episode selection](#episode-selection) · [Domains and themes](#domains-and-themes) · [Troubleshooting](#troubleshooting-and-faq) · [Contributing](#reporting-bugs-and-contributing) · [License](#license)

[Changelog](CHANGELOG.md) · [Architecture](docs/architecture.md) · [Permissions and privacy](docs/permissions-and-privacy.md)

## Features

- **Queue multiple anime.** Set a separate range and English dub preference for each anime. The queue processes one release at a time.
- **Sort and select episodes.** The extension attempts to show AnimePahe's listing in ascending order and resolves the download queue separately. Ranges can use list positions or the episode numbers shown on the site.
- **Include specials or download the whole listing.** Decimal episodes such as 6.5 count as specials. They can be included without shifting the positions of regular episodes.
- **Control an active run.** Pause, resume, or stop the queue. The status area shows progress, and **Events** records retries and failures.
- **Use a sidebar or a full tab.** The sidebar includes **Auto Fill URL** for the currently selected AnimePahe tab. The full tab accepts pasted URLs.
- **Add an alternate domain when a site moves.** Add a new AnimePahe, Pahe, or Kwik domain in **Domain settings** without waiting for an extension update.
- **Choose a theme.** Pick **Light**, **AnimePahe**, or **Dark** for the extension interface.

## Browser compatibility

The current build is **2.0**. The status below reflects desktop testing and the final pre-release audit. Fixture tests exercise a local reproduction of the sites, and live site availability can vary.

| Browser | Package | Status |
| --- | --- | --- |
| Firefox | `fifefox/` | Native sidebar and full tab. Automated coverage on Firefox 161. The audit recorded an intermittent navigation failure during a download run and identified a restart recovery issue. |
| Chrome | `chrome/` | Native side panel and full tab. Chrome 158 completed the fixture suite with added diagnostics, including worker recovery. Other audit runs timed out at download checkpoints. The manifest declares Chrome 121 as the minimum, with full coverage at that minimum still pending. |
| Microsoft Edge | `chrome/` | The full tab, worker response, popup, and native panel were verified on Edge 142. End-to-end download verification remains incomplete. |
| Brave | `chrome/` | The audit verified the panel, worker recovery, and earlier fixture downloads on a Chromium 158-based build. The long-listing run timed out on episode 1000. |
| Opera, Opera GX, Vivaldi, and other Chromium forks | `chrome/` | Untested. Try the full tab if the package loads and the browser lacks the extension side panel API. Full operation also depends on the browser's worker, storage, and download APIs. |

## Screenshots

| View | Preview |
| --- | --- |
| Toolbar popup | **Screenshot placeholder** · Show the theme selector and the two launch options. |
| Sidebar or side panel | **Screenshot placeholder** · Show a queue entry, the controls, and progress. |
| Full tab | **Screenshot placeholder** · Show the queue and Events sections. |

## Installation

### Store listings

Verified store links are pending. The [GitHub Releases page](https://github.com/HumanTrash69/AnimePahe-Assistant/releases) is where packaged releases can be posted. Use the source installation steps below with a checkout that contains the current build for your browser.

| Store | Listing |
| --- | --- |
| Firefox Add-ons | **Pending** · Add the verified listing URL when available. |
| Chrome Web Store | **Pending** · Add the verified listing URL when available. |
| Microsoft Edge Add-ons | **Pending** · Add the verified listing URL when available. |

### Firefox temporary installation

1. Download or clone the repository and extract it if needed.
2. Open `about:debugging#/runtime/this-firefox` in desktop Firefox.
3. Select **Load Temporary Add-on** and open [`fifefox/manifest.json`](fifefox/manifest.json). The folder is spelled `fifefox` in the repository.
4. Open the extension from the toolbar and choose **Open in Sidebar** or **Open in Full Tab**.

Firefox removes the temporary installation at browser restart. A standard installation requires a signed package. [Firefox installation guide](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

### Chromium unpacked installation

1. Download or clone the repository and extract it if needed.
2. Open the browser's extension manager. In Chrome use `chrome://extensions`, in Edge use `edge://extensions`, and in Brave use `brave://extensions`.
3. Turn on **Developer mode**, select **Load unpacked**, and choose the [`chrome/`](chrome/) folder that contains `manifest.json`.
4. Open the extension from the toolbar. Choose **Open in Side Panel** where available or **Open in Full Tab**.

After updating the source files, reload the extension in the extension manager and refresh any open AnimePahe tabs. [Chrome unpacked installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) · [Edge sideloading guide](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/port-chrome-extension)

## Getting started

1. Open the sidebar, side panel, or full tab. Paste the anime's listing URL. In the sidebar or side panel, you can select the AnimePahe tab and use **Auto Fill URL**.
2. Enter **From Episode** and **To Episode**, or select **Download all episodes**. Use **Add another anime to queue** to include another series.
3. Choose **Preferred quality** and, for each anime, select **Download English dub if available** if you want to prefer it. Actual quality and audio depend on the releases available.
4. Select **Start**. Check **Status** and **Events** as the browser opens the required tabs and starts downloads.

### Run controls and download settings

| Control | What it does |
| --- | --- |
| **Preferred quality** | Prefers **1080p**, **720p**, or **360p** across the run. The default is **1080p**. |
| **Min delay / Max delay** | Set the delay between applicable automation steps in milliseconds. Defaults are **1,200** and **2,600**. Episode pagination has its own pacing. |
| **Retries per episode** | Defaults to **5** retries after the initial attempt. Enter **0** for a single attempt. |
| **Pause / Resume** | Suspend queue advances and continue the same run. A file already transferring can continue in the browser. |
| **Stop / Start** | **Stop** discards the pending queue and closes tracked automation tabs. **Start** creates a new run, including when a queue is paused. Manage active file transfers in the browser's Downloads view. |
| **Clear events** | Clears the event log while preserving the queue and results. |

When the extension detects a CAPTCHA, it pauses. Complete the verification in the automation tab and then select **Resume**. Running and paused queues are saved so the extension can attempt recovery. Chromium also checkpoints active downloads across service-worker restarts. Check both **Events** and the browser's Downloads view after an interruption. See [Queue recovery](docs/troubleshooting.md#queue-recovery).

## Episode selection

Enter positive whole numbers in the range fields. Use a range or **Download all episodes** to include a decimal release such as 6.5.

| Entry | How it is interpreted |
| --- | --- |
| Two different values | By default, positions in the ascending list of regular episodes take priority when both positions fit. If they do not fit, the extension looks for the given episode numbers. For a season listing episodes 13–26, positions `1–10` choose episodes 13–22. |
| The same value in both fields | The displayed episode number takes priority. If it is absent and the requested position exists, the default mode can use that position instead. An exact match stops the listing scan. |
| **Use website episode numbers only** | Use the displayed episode numbers directly. This resolves ambiguity when a multi-episode range could also be valid as positions. |
| **Download all episodes** | Disable the range fields and select available releases across the listing. The specials setting still applies. |

**Also download any specials** is on by default. Regular episodes determine the list positions. When the site provides enough information, a range can also include identifiable extras between the selected regular episodes or just after its final episode. For example, `1–12` can include episode 6.5 and still reach episode 12. A single exact match selects that release. Some listings combine two episode numbers into one file, and an exact search can select that file. Unclear or unplaceable releases can be omitted from a range.

## Domains and themes

**Default domains** come with the extension. If AnimePahe or one of its download sites moves to a new domain, you can add it under **Alternate domains** and keep using the extension without waiting for an update.

Open **Domain settings** from the popup, sidebar, or full tab. Choose the role, enter the new domain or URL, then select **Add and allow** and approve access in your browser. Bare domains use HTTPS. A redirect to a different alternate domain can require a separate entry.

| Role | Default domains |
| --- | --- |
| **AnimePahe** | `animepahe.pw`, `animepahe.si`, `animepahe.com`, `animepahe.org` |
| **Pahe redirect** | `pahe.win` |
| **Kwik download** | `kwik.cx` |

Use the role that matches the site's function. **Disable** keeps the entry for later use. **Remove** deletes it and attempts to revoke its grant. Adding a domain authorizes access for compatible pages. Site layout changes and outages can still interrupt automation.

The **Theme** picker changes the extension's appearance across its views. **Light** is the default, and your choice is saved locally.

## Troubleshooting and FAQ

- **AnimePahe is unavailable or Auto Fill cannot see it.** Open the listing directly, check the final URL after redirects, and confirm it uses a default domain or an enabled alternate domain with the AnimePahe role. You can paste the URL instead.
- **An episode appears complete, but there is no file.** Check the browser's Downloads view. The current download-matching fallback can associate another recent browser download with the run.
- **The wrong episodes were selected.** Check whether the values were treated as positions. Use **Use website episode numbers only** for an exact displayed range.

See the [troubleshooting guide](docs/troubleshooting.md) for CAPTCHA, missing releases, interrupted downloads, and recovery.

## Reporting bugs and contributing

Open a [GitHub issue](https://github.com/HumanTrash69/AnimePahe-Assistant/issues) with the extension version, browser and version, chosen range and options, steps to reproduce, and relevant lines from **Events**. Remove any credentials, personal information, or private URL parameters before posting.

For proposed changes, describe the expected behavior in an issue or pull request. Keep Firefox and Chromium differences explicit and include the tests run. See the [architecture and test guide](docs/architecture.md) and [permissions and privacy notes](docs/permissions-and-privacy.md).

## License

This repository currently has no license file. A license needs to be selected and added before offering the project under open-source terms. Public visibility on GitHub alone does not grant a software license.
