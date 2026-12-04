# Troubleshooting

Start with **Status**, **Events**, and the browser's Downloads view. Together they show whether the queue is finding episodes, waiting for the website, or tracking a browser transfer.

## Contents

- [AnimePahe is not detected](#animepahe-is-not-detected)
- [A domain is unsupported or unavailable](#a-domain-is-unsupported-or-unavailable)
- [Permission was denied or revoked](#permission-was-denied-or-revoked)
- [Downloads fail or appear to finish without a file](#downloads-fail-or-appear-to-finish-without-a-file)
- [CAPTCHA interruptions](#captcha-interruptions)
- [Queue recovery](#queue-recovery)
- [Episodes are missing or different from what I entered](#episodes-are-missing-or-different-from-what-i-entered)
- [The sidebar or side panel does not open](#the-sidebar-or-side-panel-does-not-open)
- [Reporting a problem](#reporting-a-problem)

## AnimePahe is not detected

1. Open the anime's listing directly and wait for the episode cards to appear.
2. Check the final address after redirects. Use the anime listing URL with an `/anime/…` path.
3. In the sidebar or side panel, make the AnimePahe tab active before selecting **Auto Fill URL**. In the full tab, paste the listing URL.
4. If you updated or reloaded the extension, refresh the AnimePahe tab before trying again.

If the final domain is new, follow the next section.

## A domain is unsupported or unavailable

Open the site in a normal browser tab first. If the page itself is unavailable, wait for it to recover or use a trusted compatible domain. Domain settings grant the extension access for a site role. The site still needs to present a compatible listing, redirect, or download page.

If the site has moved, add its new address as an **Alternate domain** without waiting for an extension update. Open **Domain settings**, choose the matching role (**AnimePahe**, **Pahe redirect**, or **Kwik download**), enter the address, and select **Add and allow**. A redirect to a different alternate domain may need its own entry. A bare domain defaults to HTTPS. Enter an explicit HTTP URL only if that is the scheme you intend to authorize.

An API error such as HTTP 403 can lead to a scan of the rendered episode cards. On long series, this may take several pages. Repeated stalls or an error naming an episode page are useful details for a bug report.

## Permission was denied or revoked

- If you declined the prompt, try **Add and allow** again after checking the domain and role.
- If the site is listed but disabled, choose **Enable** and review any prompt. Also check the browser's extension settings for site access restrictions.
- Verify the exact scheme and hostname. A grant for one alternate domain does not enable a different origin reached by a redirect.
- The extension accepts a domain or HTTP(S) URL without credentials or a custom port. If the site already appears under **Default domains** or **Alternate domains**, use the existing entry.

See [Website access](permissions-and-privacy.md#website-access) for how disable and remove affect grants.

## Downloads fail or appear to finish without a file

1. Open the browser's Downloads view. Look for a save prompt, blocked or interrupted transfer, or completed file in the browser's configured download folder.
2. Look in **Events** for the first error on the episode. Check that the anime listing works and that the Pahe or Kwik step opens on a supported site.
3. Try one episode with the same quality and audio settings to narrow down the failure. Quality and English dub are preferences and depend on the options exposed by the site.
4. If another file was downloading at the same time, verify the actual episode file. The extension can mistake a recent unrelated transfer for the episode when it has no stronger match.
5. Check **Retries per episode**. The default is five retries after the first attempt. A value of zero makes the original error easier to reproduce.

The min and max delay settings control pauses during automation. The episode scanner uses separate pacing, so changing those settings is unlikely to resolve a stalled listing page by itself.

## CAPTCHA interruptions

When **Status** shows that the queue is paused for verification, select the automation tab and complete the website's challenge yourself. Keep that tab open and choose **Resume** after the site finishes verification. If the same check returns, verify that the current tab has reached the expected site before resuming again.

## Queue recovery

- **The view was closed.** Reopen the popup and then the panel or full tab. The background controls the run and saves checkpoints. A closed interface does not itself stop the queue.
- **The browser or worker restarted.** Reopen the extension, inspect **Status** and **Events**, then choose **Resume** if the queue is paused. A running queue can attempt to resume automatically. Confirm the current episode and browser download before starting a replacement run.
- **The Firefox add-on is missing after restart.** The temporary Firefox install expires when the browser restarts. Load the package again before checking saved state. Recovery is best-effort. Because Firefox can retain tab IDs from the previous session, verify the tabs and any unsaved work before resuming or stopping a recovered run.
- **You want to replace the run.** **Stop** clears pending work and closes tracked tabs. **Start** creates a fresh run. Check the browser's Downloads view for any file still transferring, since the extension does not cancel it through the download API.

## Episodes are missing or different from what I entered

- For a single episode, enter its displayed number in both fields, such as `1000–1000`. With the default mode, an absent displayed number can fall back to the same regular-episode position when that position exists. Select **Use website episode numbers only** when you want exact displayed numbers.
- With two different values, position ranges normally take priority when both positions fit. For a season starting at episode 171, positions `5–7` select episodes 175–177 if the numbered releases are consecutive.
- **Also download any specials** includes identifiable extras when the listing provides enough information. Decimal episodes such as 6.5 do not shift regular-episode positions. Unnumbered releases with unclear placement can be omitted. **Download all episodes** includes more of the usable listing and still follows the specials setting.
- A combined release can contain the exact episode you entered. Check the site's listing if the browser saves a file that represents two episodes.

See the [episode selection table](../README.md#episode-selection) for the full rules.

## The sidebar or side panel does not open

Use **Open in Full Tab** from the toolbar popup. Chromium browsers need to expose the extension side-panel API for the native panel to open. See [Browser compatibility](../README.md#browser-compatibility) for the tested browsers and the current coverage.

## Reporting a problem

Open a [GitHub issue](https://github.com/HumanTrash69/AnimePahe-Assistant/issues) with your browser and version, the installed extension version, the AnimePahe domain, the range and selected options, and the relevant **Events** lines. Include the last page reached if the listing scan stalled. Remove any credentials, private URL parameters, or personal information before posting.

[Back to the README](../README.md) · [Permissions and privacy](permissions-and-privacy.md)
