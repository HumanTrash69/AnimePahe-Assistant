# Permissions and privacy

This page describes data handling in the Firefox and Chromium source packages.

## Contents

- [Browser permissions](#browser-permissions)
- [Website access](#website-access)
- [Information stored locally](#information-stored-locally)
- [Network requests and external services](#network-requests-and-external-services)
- [User controls](#user-controls)

## Browser permissions

| Permission | Package | Purpose |
| --- | --- | --- |
| `storage` | Both | Saves the theme, alternate domains, recent anime, run state, and event log. Chromium also stores its session marker. |
| `tabs` | Both | Reads tab URLs and load state for **Auto Fill URL**, domain and redirect checks, and tracked automation tabs. The browser grants access to tab metadata. |
| `downloads` | Both | Searches recent browser download records to detect the transfer started by the website and polls the selected download ID until it completes or fails. This permission can expose unrelated download records to the extension during a search. |
| `scripting` | Both | Injects packaged scripts on enabled alternate domains after verifying browser permission. Default domains receive the content scripts declared in the manifest. |
| `sidePanel` | Chromium | Opens the extension's native side panel. Firefox declares a native `sidebar_action` in its manifest. |
| `alarms` | Chromium | Wakes the service worker to resume active queue processing when the extension views are closed. |

See the [Firefox manifest](../fifefox/manifest.json) and [Chromium manifest](../chrome/manifest.json) for the declarations.

## Website access

The packages declare HTTP and HTTPS access for the default domains and their subdomains. AnimePahe listings use `animepahe.pw`, `animepahe.si`, `animepahe.com`, and `animepahe.org`. Redirect and download steps use `pahe.win` and `kwik.cx`.

Both manifests also declare broad **optional** HTTP(S) host patterns so the browser can approve alternate domains. The extension requests an individual scheme and host when you choose **Add and allow** or enable an alternate domain. The browser grant applies to matching pages on that host. The extension also checks for the configured origin and an enabled role before using the site.

- **Decline** leaves the domain registry unchanged.
- **Disable** prevents the extension from using the alternate domain and leaves the browser grant in place.
- **Remove** deletes the alternate domain and attempts to revoke its grant. The browser can retain access granted through another permission.

## Information stored locally

| Data | Storage and use |
| --- | --- |
| Theme | The selected **Light**, **AnimePahe**, or **Dark** option in browser extension storage. |
| Alternate domains | Origin, role, and enabled state in extension storage. The browser manages the corresponding access grants. |
| Recent anime | Up to 15 entries with a saved URL, title field, and last-used timestamp, used for suggestions. |
| Run state | Submitted job configuration, ranges, selected release sessions and play URLs, status, active tab and download IDs, progress, results, retry counters, and timestamps. |
| Events | Up to 120 entries with status, failure, or operational details. Error messages can contain URLs or domain names. |
| Chromium session marker | A value in `storage.session` used to distinguish a worker restart from a new browser session. |

The persistent data above uses `storage.local`. The source contains no `storage.sync` usage. Downloaded files are handled by the browser's download manager and follow its file-saving settings.

## Network requests and external services

The extension and browser contact AnimePahe and any sites used by the download flow. The episode catalog sends the anime session, pagination, and sort parameters to the current site's release API. Its API fetch uses same-origin credentials, so your browser may send that site's existing cookies. The download workflow opens play pages and follows website redirects. The background can fetch a Pahe redirect page on a default domain and extract a candidate Kwik link from its response. Approved alternate domains can participate in the same workflow.

The GitHub toolbar link opens the project repository when clicked. Those sites receive requests from your browser and handle them under their own policies. Website scripts can perform their own network activity as pages load.

The reviewed source contains no analytics SDK, telemetry endpoint, developer-operated backend, or automatic upload of queue state or event logs. It does not call the browser cookies API or bundle a remote script loader. These statements describe the extension code. The browser, visited sites, and other installed software can have their own data practices.

## User controls

Use **Clear events** to remove the persisted event log. Queue state, results, recent URL suggestions, theme, domain settings, and browser download history remain separate. Starting another run replaces the prior run state. To manage site access, use **Domain settings** and the browser's extension permissions page. The browser manages the files already saved on your device.

[Back to the README](../README.md) · [Troubleshooting](troubleshooting.md)
