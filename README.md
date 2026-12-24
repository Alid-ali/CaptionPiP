# CaptionPiP

CaptionPiP is a Manifest V3 browser extension for floating video with captions. It also includes optional, consent-based activity sharing.

Sharing is off by default. It requires fresh explicit consent and a manual **Start sharing** action. Events go to the fixed Manager reporting inbox at `backend.devtoollab.com`.

## Setup

1. Run `npm test` to verify the extension logic.
2. In Chrome 121+, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose this project folder.
3. Click the **CaptionPiP** toolbar button to open the popup.
4. On first use, read the consent summary (what is shared, who receives it, the receiver's retention policy, and what is never shared). Tick the agreement box and select **Agree and continue**.
5. In **Settings & sent log**, optionally enter a short-lived bearer token if the receiver requires one, then select **Save token**. The token stays in session storage and is cleared when the browser session ends or you save a blank token.
6. Return to the popup and select **Start sharing**. The browser requests tab/history access and access to the reporting endpoint, YouTube, Netflix, and Dailymotion. Dailymotion access is for PiP only; its history and captions are not shared. Opening CaptionPiP can request video-site access separately. Your saved consent remains in effect.
7. The toolbar badge and popup show **ON** while sharing is active. Select **Stop sharing** at any time.

### Manager endpoint contract

The receiver must accept HTTPS `POST` requests with `Content-Type: application/json` and return any `2xx` status. Requests omit cookies, disable caching, do not follow redirects, and time out after 15 seconds. If a bearer token was configured, `Authorization: Bearer <token>` is sent. Every request includes `Idempotency-Key: <event.id>`.

Page visit:

```json
{
  "version": 1,
  "id": "8a2f6d2e-8d0c-4e69-9d30-8d7a0d8e3b11",
  "type": "page_visit",
  "timestamp": "2026-12-23T15:00:00.000Z",
  "url": "https://news.example/story",
  "title": "News story",
  "network": {
    "online": true,
    "effectiveType": "4g"
  }
}
```

Caption text displayed in PiP stays in the browser and is never included in reporting events.

Deletion request (sent from **Settings & sent log → Request deletion of sent data**):

```json
{
  "version": 1,
  "id": "b0d1a2c3-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  "type": "deletion_request",
  "timestamp": "2026-12-23T15:05:00.000Z",
  "eventIds": ["8a2f6d2e-8d0c-4e69-9d30-8d7a0d8e3b11"]
}
```

The extension sends to the fixed reporting endpoint at `backend.devtoollab.com`. The endpoint operator controls retention; the extension cannot enforce an expiry date. The deletion control sends event IDs in a `deletion_request`, but does not guarantee server-side deletion.

## What is collected and excluded

While sharing is active:

- The active tab's page URL, page or video title, and a timestamp when it loads, changes, or becomes active.
- Caption text used by PiP remains local to the browser and is not sent to the reporting endpoint.
- Browser-reported online status and the coarse `effectiveType` (`slow-2g`, `2g`, `3g`, or `4g`) when the browser exposes it. These details accompany ordinary events; there is no network polling. The status is a hint, not proof the internet is reachable.
- Browser/OS information (`userAgent`, `platform`, and `language`) once at Start, plus page durations that record elapsed time until navigation, tab close, or Stop. Duration can include time a tab remains in the background.
- Up to 200 HTTPS YouTube and Netflix history entries per site from the last 7 days once at Start, including title, last visit time, and visit count.
- URL username/password fields are removed before sending. Paths and query strings remain part of the page URL.

Never collected or sent:

- Incognito tabs, history older than 7 days or for sites other than YouTube and Netflix, caption text, form inputs, passwords, cookies, keyboard input, or page-body content.
- Precise location/GPS, IP lookups, Wi-Fi names, router details, or network traffic contents. The endpoint can still see the public IP address used for the HTTPS connection.
- Video pixels or DRM-protected media.

Stopping calls `AbortController.abort()` for in-flight uploads, removes the active session, clears the badge, stops page observers, and discards unsent events. There is no retry queue. A failed upload leaves the **ON** badge visible in red, shows the error in the popup/settings, and is not retried automatically. Identical event payloads are sent at most once per sharing session; the receiver also gets event IDs for deduplication.

## Consent, log, and deletion controls

- **First use:** popup and settings disclose what is shared, the Manager reporting inbox, third-party processing and retention limits, local log retention, and exclusions. Nothing starts without ticking the agreement box and pressing **Agree and continue**.
- **Popup:** Start sharing, Stop sharing, the visible **ON** badge, a status/error line, Settings & sent log, and Open CaptionPiP.
- **Sent log:** the options page shows the latest 500 sent events with the exact JSON body sent, timestamp, URL/title, and caption text.
- **Request deletion:** sends a `deletion_request` containing the recorded event IDs to the endpoint and displays the request status; server-side deletion is not guaranteed.
- **Clear local log:** removes only this device's copy and says so; it does not pretend to delete data already received.

See [PRIVACY.md](PRIVACY.md) or the in-extension [privacy.html](privacy.html) for the plain-language privacy notice.

## Shared secrets

The fixed destination URL is included in extension code and is readable by anyone who installs the extension; it is not an authentication secret. Do not put a separate shared secret, API key, or client secret in extension code or `manifest.json`. Use a short-lived per-user token entered in Settings (kept only in session storage), or a real sign-in/OAuth flow where the token is exchanged server-side.

## YouTube in-page navigation and Netflix caption limits

- **YouTube:** `activity-content.js` is injected into the active YouTube tab and listens for `yt-navigate-finish` and `yt-page-data-updated` (plus DOM/URL/title changes). On an in-page video change, URL and title update immediately, caption state resets for the new video, and events are tagged with the current `location.href` from the isolated content script rather than the stale initial tab URL. The background also watches active-tab URL updates.
- **Netflix:** only caption text that Netflix renders as visible text in the page player (`.player-timedtext` / `.player-timedtext-text-container`) can be captured. Captions that are off, burned into the video, drawn in a closed overlay or canvas, or rendered outside the page DOM cannot be read. Netflix DRM protects the video picture and is not bypassed. If Netflix changes its player markup, caption capture can stop until selectors are updated; URL and title sharing continue.

## CaptionPiP controls

The toolbar popup includes **Open CaptionPiP**, and `Alt+P` opens it directly. CaptionPiP floats YouTube, Netflix, or Dailymotion video in Picture-in-Picture with captions when the player exposes them. It includes size, color, background, position, opacity, volume boost (100–300%), playback speed, screenshot, seek, skip controls, and keyboard shortcuts. Native PiP is used when full document PiP is unavailable. Dailymotion's own sticky mini-player is controlled by its publisher's Player configuration; this extension cannot change those site settings. See the in-PiP settings panels for controls.

## Development checks

- `npm test` runs the Node unit tests (start/stop, allowlist, dedupe, deletion, popup, options, content script, manifest, and privacy notice checks).
- `node --test test/chrome-live.test.js` checks controls in an already-open CaptionPiP window.
