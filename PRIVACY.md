# Work Activity Share privacy notice

Last updated: December 23, 2026

## What is shared

Sharing is off until you explicitly agree and press **Start sharing**. While it is on, the extension records the active tab you visit: the page URL, page or video title, and a timestamp. On YouTube or Netflix it also records visible caption lines displayed by the page player. Events include browser-reported online status and a broad connection class (such as 2G, 3G, or 4G) when available. These details accompany ordinary events; the extension does not poll for network changes. The online signal may not prove internet access.

## What is never shared

The extension does not add precise location, GPS, IP lookups, Wi-Fi names, router details, or network traffic contents to event data. It does not collect incognito activity, browsing history from before you press Start, form inputs, passwords, cookies, keyboard input, background-tab pages, or other page content. It never reads video pixels. The reporting endpoint can still see the public IP address used for the HTTPS connection.

## Who receives it

Only the HTTPS reporting endpoint you configure in Settings, normally your manager's or organization's receiver. The extension developer receives nothing.

## How long it is kept

- Receiving endpoint: no more than 90 days; the endpoint operator must honor this retention limit and deletion requests.
- This device: the latest 500 sent events stay in extension storage until you clear the log or remove the extension.
- Optional bearer token: session storage only, cleared when the browser session ends or you save a blank token.

## Your controls

- **Agree first:** no sharing starts until you tick the agreement box and continue.
- **Stop sharing:** clears the ON badge, aborts in-flight uploads, and discards anything unsent immediately. Nothing is queued. Closing the browser also stops sharing.
- **Sent log:** Settings shows the exact JSON sent for recent events.
- **Delete:** **Request deletion of sent data** sends a `deletion_request` for the recorded event IDs to your endpoint. **Clear local log** removes only the local copy.
- **Withdraw:** clear endpoint/token, clear the log, and remove the extension if desired.

## YouTube and Netflix limits

- **YouTube:** in-page navigation is detected without reload; URL, title, and caption state reset for the new video. Identical events are suppressed within one sharing session.
- **Netflix:** only caption text rendered as visible DOM text in the page player can be read. Captions that are off, burned into the video, drawn in a closed overlay or canvas, rendered outside the page DOM, or lost to a Netflix player/selector change cannot be captured. DRM is not bypassed. Page URL and title sharing still works.

## Secrets

Do not embed a shared secret or API key in extension code; extension files are readable by anyone who installs the extension. Use a short-lived per-user token entered in Settings (session-only) or a sign-in flow with server-side token exchange.

## Network errors

Failed uploads are not retried or queued; the failure is shown in the popup and the badge changes color while the ON badge stays visible. Every request includes a unique event ID and an `Idempotency-Key` header for receiver-side deduplication.
