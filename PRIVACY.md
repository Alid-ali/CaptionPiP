# CaptionPiP privacy notice

Last updated: December 24, 2026

## What is shared

Sharing is off until you explicitly agree and press **Start sharing**. While it is on, the extension records the active tab you visit: the page URL, page or video title, and a timestamp. Events include browser-reported online status and a broad connection class (such as 2G, 3G, or 4G) when available. These details accompany ordinary events; the extension does not poll for network changes. The online signal may not prove internet access. Caption text used to show subtitles in Picture-in-Picture stays in the browser and is not sent to the reporting endpoint.

At Start, it sends browser and OS information (user agent, platform, and language) and up to 200 HTTPS YouTube and Netflix history entries per site from the last 7 days, including each entry's title, last visit time, and visit count. The browser requests tab/history access and access to the reporting endpoint, YouTube, Netflix, and Dailymotion when you press Start sharing. Dailymotion access is for PiP only; its history is not shared, and PiP subtitle text stays in the browser. Opening CaptionPiP can request video-site access separately. Your saved agreement remains in effect. Page durations measure elapsed time until navigation away, tab close, or Stop; elapsed time can include time a tab remains in the background.

## What is never shared

The extension does not send caption text, precise location, GPS, IP lookups, Wi-Fi names, router details, or network traffic contents in event data. It excludes incognito tabs and does not send history older than 7 days or for sites other than YouTube and Netflix. It does not collect form inputs, passwords, cookies, keyboard input, or other page content. Page activity comes only from the active tab; the history sweep is limited to the entries described above. It never reads video pixels. The reporting endpoint can still see the public IP address used for the HTTPS connection.

## Who receives it

The fixed recipient is the Manager reporting inbox at `backend.devtoollab.com`. Events are transmitted over HTTPS. The endpoint operator may access submitted events. The extension code has no other reporting destination.

## How long it is kept

- The endpoint operator controls retention; the extension cannot impose an expiry date or verify server-side deletion.
- This device: the latest 500 sent events stay in extension storage until you clear the log or remove the extension.
- Optional bearer token: session storage only, cleared when the browser session ends or you save a blank token.

## Your controls

- **Agree first:** no sharing starts until you tick the agreement box and continue.
- **Stop sharing:** clears the ON badge, aborts in-flight uploads, and discards anything unsent immediately. Nothing is queued. Closing the browser also stops sharing.
- **Sent log:** Settings shows the exact JSON sent for recent events.
- **Delete:** **Request deletion of sent data** sends a deletion request (`deletion_request`) for the recorded event IDs to the endpoint, but does not guarantee server-side deletion. **Clear local log** removes only the local copy.
- **Withdraw:** stop sharing, clear the optional token, clear the log, and remove the extension if desired.

## YouTube and Netflix limits

- **YouTube:** in-page navigation is detected without reload. URL and title are reported for the new video; subtitle text used in PiP is not sent.
- **Netflix:** subtitle text rendered as visible DOM text can be displayed in PiP, but is not sent as reporting data. Captions that are off, burned into the video, drawn in a closed overlay or canvas, rendered outside the page DOM, or lost to a Netflix player change may not appear in PiP. DRM is not bypassed. Page URL and title sharing still works.

## Picture-in-Picture support

CaptionPiP supports YouTube, Netflix, and Dailymotion video. It targets Dailymotion player frames when embedded on another site and uses browser-native PiP for Dailymotion. Some Dailymotion player configurations disable browser PiP, and some browser/player combinations do not expose caption tracks.

## Secrets

The fixed destination URL is included in extension code and is readable by anyone who installs the extension; it is not an authentication secret. Do not embed a separate shared secret or API key in extension code. Use a short-lived per-user token entered in Settings (session-only) or a sign-in flow with server-side token exchange.

## Network errors

Failed uploads are not retried or queued; the failure is shown in the popup and the badge changes color while the ON badge stays visible. Every request includes a unique event ID and an `Idempotency-Key` header for receiver-side deduplication.
