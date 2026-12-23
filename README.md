# CaptionPiP

CaptionPiP floats YouTube or Netflix video in a Picture-in-Picture window and copies enabled player captions into an adjustable overlay.

## Install for development

1. Run `npm install`.
2. In Chrome 121+, open `chrome://extensions`, enable **Developer mode**, then select **Load unpacked** and choose this project folder.
3. In Firefox 153+, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, then choose `manifest.json`.
4. Open a YouTube or Netflix video, turn captions on in the player, then click the CaptionPiP toolbar button or press **Alt+P**. CaptionPiP opens Full mode directly when the browser allows it.

After reloading or updating the extension, refresh open YouTube or Netflix tabs before launching PiP.

Full mode uses Document Picture-in-Picture and provides CaptionPiP's controls. It requires a browser that supports the Document Picture-in-Picture API. Browsers without that API cannot open PiP. If a browser requires a page gesture, CaptionPiP shows a small **Open Full PiP** button. The PiP document title is blank so the source URL is not used as its window title.

## Controls

- Full mode caption settings: text size, text color, background color, and top/bottom position. Settings are stored locally.
- Video opacity: adjusts only the video; the caption overlay stays visible. The setting is stored locally.
- Volume boost: 100–300% for the current PiP session. Boosting uses Web Audio and may be unavailable for DRM-protected or cross-origin media.
- Playback speed: click the speed button to cycle through 1x, 1.25x, 1.5x, 2x, 2.5x, 3x, and 5x.
- Screenshot: saves the current video frame as a PNG. Protected or cross-origin media may block capture.
- Seek bar: drag the red timeline to jump to any point in the video.
- Skip controls: jump back or forward 10 seconds.
- YouTube previous/next: follow the active YouTube playlist; unavailable when the player has no playlist.
- Skip ad: moves YouTube's real skip control into PiP while it is available, then restores it to the player.
- PiP controls: move the pointer over the window to reveal them; they hide when the pointer leaves.
- Full mode requests a 640 × 360 window; the browser may adjust its size.
- Closing PiP returns the video to its original page. The extension follows video changes such as ads or the next episode.

Default keyboard shortcuts:

| Action | Key |
| --- | --- |
| Play/pause | Space |
| Seek backward/forward | Left/right arrow |
| Volume down/up | Down/up arrow |
| Mute | M |
| Screenshot | S |
| Playback speed | V |

Open **Caption settings → Keyboard shortcuts** to assign a different supported key. Shortcuts do not use modifiers; duplicate assignments are rejected. Press Escape to cancel recording a shortcut.

## Development checks

- `npm test` runs the unit tests.
- `npx web-ext lint` checks the extension manifest and package.
- `node --test test/chrome-live.test.js` checks controls in an already-open CaptionPiP window.
