# CaptionPiP

CaptionPiP floats YouTube or Netflix video in a Chrome Picture-in-Picture window and copies enabled player captions into an adjustable overlay.

## Install for development

1. Run `npm install`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Select **Load unpacked** and choose this project folder.
4. Open a YouTube or Netflix video, turn captions on in the player, then click the CaptionPiP toolbar button or press **Alt+P**.

Chrome 121 or newer is required. The extension uses Chrome's Document Picture-in-Picture feature and does not support Firefox.
After reloading or updating the extension, refresh open YouTube or Netflix tabs before launching PiP.

## Controls

- Caption settings: text size, text color, background color, and top/bottom position. Settings are stored locally.
- Video opacity: adjusts only the video; the caption overlay stays visible. The setting is stored locally.
- Volume boost: 100–300% for the current PiP session. Boosting uses Web Audio and may be unavailable for DRM-protected or cross-origin media.
- Playback speed: click the speed button to cycle through 1x, 1.25x, 1.5x, 2x, 2.5x, 3x, and 5x.
- Screenshot: saves the current video frame as a PNG. Protected or cross-origin media may block capture.
- Seek bar: drag the red timeline to jump to any point in the video.
- Skip controls: jump back or forward 10 seconds.
- YouTube previous/next: follow the active YouTube playlist; unavailable when the player has no playlist.
- Skip ad: moves YouTube's real skip control into PiP while it is available, then restores it to the player.
- PiP controls: move the pointer over the window to reveal them; they hide when the pointer leaves.
- Window size: Chrome remembers the PiP window size between openings.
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
- `node --test test/chrome-live.test.js` checks controls in an already-open CaptionPiP window.
