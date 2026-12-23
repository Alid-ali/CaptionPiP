const test = require('node:test');
const assert = require('node:assert/strict');
const { install } = require('../content.js');

test('returns settings to a MAIN world request', async () => {
  let messageHandler;
  const posted = [];
  const window = {
    addEventListener: (type, handler) => {
      if (type === 'message') messageHandler = handler;
    },
    postMessage: (message) => posted.push(message),
  };
  const settings = {
    size: 7,
    color: '#ffffff',
    background: '#000000',
    position: 'top',
  };

  install(window, { storage: { local: {} } }, {
    loadSettings: async () => settings,
    saveSettings: async () => {},
  });

  await messageHandler({
    source: window,
    data: { type: 'captionpip:settings-request', nonce: 'test-nonce' },
  });

  assert.deepEqual(posted, [{
    type: 'captionpip:settings',
    nonce: 'test-nonce',
    settings,
  }]);
});

test('saves settings requested by the MAIN world', async () => {
  let messageHandler;
  const window = {
    addEventListener: (type, handler) => {
      if (type === 'message') messageHandler = handler;
    },
  };
  let saved;
  const chrome = { storage: { local: {} } };

  install(window, chrome, {
    loadSettings: async () => ({}),
    saveSettings: async (storage, settings) => {
      saved = { storage, settings };
    },
  });

  const settings = {
    size: 6,
    color: '#ffffff',
    background: '#112233',
    position: 'bottom',
  };
  await messageHandler({
    source: window,
    data: { type: 'captionpip:settings-save', settings },
  });

  assert.deepEqual(saved, {
    storage: chrome.storage,
    settings,
  });
});

test('reports storage failures to the MAIN world', async () => {
  let messageHandler;
  const posted = [];
  const window = {
    addEventListener: (type, handler) => {
      if (type === 'message') messageHandler = handler;
    },
    postMessage: (message) => posted.push(message),
  };

  install(window, { storage: { local: {} } }, {
    loadSettings: async () => {
      throw new Error('settings unavailable');
    },
    saveSettings: async () => {},
  });

  await messageHandler({
    source: window,
    data: { type: 'captionpip:settings-request', nonce: 'failed-request' },
  });

  assert.deepEqual(posted, [{
    type: 'captionpip:settings-error',
    nonce: 'failed-request',
    message: 'settings unavailable',
  }]);
});
