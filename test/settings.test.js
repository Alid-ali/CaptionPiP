const test = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_SETTINGS,
  applySettings,
  applyVideoOpacity,
  getShortcutAction,
  loadSettings,
  normalizeSettings,
  requestSettings,
  waitForInitialSettings,
  saveSettings,
  sendSettings,
  updateShortcut,
} = require('../settings.js');

const DEFAULT_SHORTCUTS = {
  playPause: 'Space',
  seekBackward: 'ArrowLeft',
  seekForward: 'ArrowRight',
  volumeUp: 'ArrowUp',
  volumeDown: 'ArrowDown',
  mute: 'KeyM',
  screenshot: 'KeyS',
  speed: 'KeyV',
};

test('normalizes settings passed into the MAIN world', () => {
  assert.deepEqual(normalizeSettings({
    size: 20,
    color: 'red',
    background: '#123456',
    position: 'bottom',
    opacity: -10,
  }), {
    size: 12,
    color: '#fff',
    background: '#123456',
    position: 'bottom',
    opacity: 0,
    shortcuts: DEFAULT_SHORTCUTS,
  });
});

test('waits for settings from the service worker and normalizes them', async () => {
  let handler;
  const removed = [];
  const window = {
    addEventListener: (type, callback) => { handler = callback; },
    removeEventListener: (type, callback) => removed.push([type, callback]),
  };
  const pending = waitForInitialSettings(window);

  handler({
    detail: {
      settings: { size: 8, color: '#ffff00', background: '#000', position: 'top' },
      error: null,
    },
  });

  assert.deepEqual(await pending, {
    size: 8,
    color: '#ffff00',
    background: '#000',
    position: 'top',
    opacity: 100,
    shortcuts: DEFAULT_SHORTCUTS,
  });
  assert.equal(removed.length, 1);
});

test('rejects when the service worker cannot load settings', async () => {
  let handler;
  const window = {
    addEventListener: (type, callback) => { handler = callback; },
    removeEventListener: () => {},
  };
  const pending = waitForInitialSettings(window);

  handler({ detail: { error: 'storage unavailable' } });

  await assert.rejects(pending, /storage unavailable/);
});

test('loads saved caption settings from chrome.storage', async () => {
  const storage = {
    local: {
      get: async () => ({
        captionpipSettings: {
          size: 8,
          color: '#ffff00',
          background: '#000',
          position: 'top',
        },
      }),
    },
  };

  assert.deepEqual(await loadSettings(storage), {
    size: 8,
    color: '#ffff00',
    background: '#000',
    position: 'top',
    opacity: 100,
    shortcuts: DEFAULT_SHORTCUTS,
  });
});

test('saves caption settings to chrome.storage', async () => {
  let saved;
  const storage = {
    local: {
      set: async (value) => {
        saved = value;
      },
    },
  };

  await saveSettings(storage, {
    size: 6,
    color: '#ffffff',
    background: '#112233',
    position: 'bottom',
  });

  assert.deepEqual(saved, {
    captionpipSettings: {
      size: 6,
      color: '#ffffff',
      background: '#112233',
      position: 'bottom',
      opacity: 100,
      shortcuts: DEFAULT_SHORTCUTS,
    },
  });
});

test('uses defaults when saved settings are missing', async () => {
  const storage = {
    local: {
      get: async () => ({}),
    },
  };

  assert.deepEqual(await loadSettings(storage), DEFAULT_SETTINGS);
});

test('loads default opacity and editable PiP shortcuts', async () => {
  const settings = await loadSettings({ local: { get: async () => ({}) } });

  assert.equal(settings.opacity, 100);
  assert.deepEqual(settings.shortcuts, DEFAULT_SHORTCUTS);
});

test('falls back to default shortcuts when stored shortcut settings are malformed', async () => {
  const settings = await loadSettings({
    local: { get: async () => ({ captionpipSettings: { shortcuts: null } }) },
  });

  assert.deepEqual(settings.shortcuts, DEFAULT_SHORTCUTS);
});

test('clamps persisted video opacity to its supported range', async () => {
  const settings = await loadSettings({
    local: { get: async () => ({ captionpipSettings: { opacity: 140 } }) },
  });

  assert.equal(settings.opacity, 100);
});

test('replaces duplicate or reserved saved shortcuts with defaults', async () => {
  for (const shortcuts of [
    { playPause: 'KeyX', seekBackward: 'KeyX' },
    { playPause: 'Escape' },
  ]) {
    const settings = await loadSettings({
      local: { get: async () => ({ captionpipSettings: { shortcuts } }) },
    });

    assert.deepEqual(settings.shortcuts, DEFAULT_SHORTCUTS);
  }
});

test('dispatches only unmodified, non-repeating shortcuts outside controls', () => {
  assert.equal(typeof getShortcutAction, 'function');
  assert.equal(getShortcutAction(DEFAULT_SHORTCUTS, { code: 'Space' }, false), 'playPause');
  for (const event of [
    { code: 'Space', repeat: true },
    { code: 'Space', ctrlKey: true },
    { code: 'Space', altKey: true },
    { code: 'Space', shiftKey: true },
    { code: 'Space', metaKey: true },
  ]) {
    assert.equal(getShortcutAction(DEFAULT_SHORTCUTS, event, false), null);
  }
  assert.equal(getShortcutAction(DEFAULT_SHORTCUTS, { code: 'Space' }, true), null);
});

test('updates shortcuts only for unused supported keys', () => {
  assert.equal(typeof updateShortcut, 'function');
  assert.equal(updateShortcut(DEFAULT_SHORTCUTS, 'playPause', { code: 'Escape' }), null);
  assert.equal(updateShortcut(DEFAULT_SHORTCUTS, 'playPause', { code: 'KeyM' }), null);
  assert.equal(updateShortcut(DEFAULT_SHORTCUTS, 'playPause', { code: 'KeyQ', shiftKey: true }), null);
  assert.equal(updateShortcut(DEFAULT_SHORTCUTS, 'playPause', { code: 'KeyQ', repeat: true }), null);
  assert.deepEqual(updateShortcut(DEFAULT_SHORTCUTS, 'playPause', { code: 'KeyQ' }), {
    ...DEFAULT_SHORTCUTS,
    playPause: 'KeyQ',
  });
});

test('clamps font size and validates caption position', async () => {
  let saved;
  const storage = {
    local: {
      set: async (value) => {
        saved = value;
      },
    },
  };

  await saveSettings(storage, {
    size: 99,
    color: '#fff',
    background: '#000',
    position: 'middle',
  });

  assert.equal(saved.captionpipSettings.size, 12);
  assert.equal(saved.captionpipSettings.position, 'bottom');
});

test('applies caption settings to the overlay', () => {
  const overlay = { style: {} };

  applySettings(overlay, {
    size: 7,
    color: '#ffffff',
    background: '#112233',
    position: 'top',
  });

  assert.deepEqual(overlay.style, {
    fontSize: '7vmin',
    color: '#ffffff',
    backgroundColor: '#112233',
    top: '52px',
    bottom: 'auto',
  });
});

test('applies video opacity as a normalized CSS value', () => {
  const video = { style: {} };

  assert.equal(typeof applyVideoOpacity, 'function');
  applyVideoOpacity(video, 35);

  assert.equal(video.style.opacity, '0.35');
});

test('requests settings through the isolated-world bridge', async () => {
  let handler;
  const posted = [];
  const window = {
    addEventListener: (type, callback) => {
      if (type === 'message') handler = callback;
    },
    removeEventListener: () => {},
    postMessage: (message) => posted.push(message),
  };

  const pending = requestSettings(window);
  const request = posted[0];
  handler({
    source: window,
    data: {
      type: 'captionpip:settings',
      nonce: request.nonce,
      settings: { size: 8 },
    },
  });

  assert.equal(request.type, 'captionpip:settings-request');
  assert.deepEqual(await pending, {
    size: 8,
    color: '#fff',
    background: '#000',
    position: 'bottom',
    opacity: 100,
    shortcuts: DEFAULT_SHORTCUTS,
  });
});

test('sends settings through the isolated-world bridge', () => {
  const posted = [];
  const window = {
    postMessage: (message) => posted.push(message),
  };
  const settings = { size: 6 };

  sendSettings(window, settings);

  assert.deepEqual(posted, [{
    type: 'captionpip:settings-save',
    settings: {
      size: 6,
      color: '#fff',
      background: '#000',
      position: 'bottom',
      opacity: 100,
      shortcuts: DEFAULT_SHORTCUTS,
    },
  }]);
});

test('rejects when the isolated-world bridge reports a storage error', async () => {
  let handler;
  const window = {
    addEventListener: (type, callback) => {
      if (type === 'message') handler = callback;
    },
    removeEventListener: () => {},
    postMessage: (message) => {
      queueMicrotask(() => handler({
        source: window,
        data: {
          type: 'captionpip:settings-error',
          nonce: message.nonce,
          message: 'settings unavailable',
        },
      }));
    },
  };

  await assert.rejects(requestSettings(window), /settings unavailable/);
});
