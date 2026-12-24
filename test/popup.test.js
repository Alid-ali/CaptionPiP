const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const reporting = require('../reporting.js');

const flush = async (turns = 3) => {
  for (let index = 0; index < turns; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const createPopup = async ({
  initial = {},
  permissionsGranted = true,
  startError = '',
} = {}) => {
  const ids = [
    'consent-panel', 'sharing-panel', 'consent-checkbox', 'consent-agree',
    'consent-status', 'consent-recipient', 'on-badge', 'sharing-status',
    'start-sharing', 'stop-sharing', 'open-options', 'open-pip',
  ];
  const elements = new Map();
  for (const id of ids) {
    const classes = new Set();
    elements.set(id, {
      id,
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      textContent: '',
      classes,
      listeners: {},
      classList: {
        toggle(name, force) {
          if (force) classes.add(name);
          else classes.delete(name);
        },
        contains: (name) => classes.has(name),
      },
      addEventListener(type, handler) {
        this.listeners[type] = handler;
      },
      async fire(type) {
        if (this.listeners[type]) return this.listeners[type]({ type, target: this });
      },
    });
  }

  const state = {
    active: false,
    uploadError: '',
    endpoint: reporting.DESTINATION_URL,
    consent: { current: false, agreedAt: '' },
    log: [],
    deletion: null,
    hasToken: false,
    ...initial,
  };
  const messages = [];
  const permissionCalls = [];
  const permissionOrder = [];
  let openedOptions = 0;
  let closed = 0;
  const chrome = {
    permissions: {
      request: async (request) => {
        permissionCalls.push(JSON.parse(JSON.stringify(request)));
        permissionOrder.push('permission');
        return permissionsGranted;
      },
    },
    runtime: {
      sendMessage: async (message) => {
        messages.push(JSON.parse(JSON.stringify(message)));
        if (message.type === 'reporting:state') return JSON.parse(JSON.stringify(state));
        if (message.type === 'reporting:consent-agree') {
          if (message.version !== reporting.CONSENT_VERSION) return { error: 'Consent version is out of date.' };
          state.consent = { current: true, agreedAt: '2026-12-23T00:00:00.000Z' };
          return { consented: true };
        }
        if (message.type === 'reporting:start') {
          permissionOrder.push('start');
          if (startError) return { error: startError };
          if (!state.consent.current) return { error: 'Agree to the consent notice before starting sharing.' };
          state.active = true;
          state.uploadError = '';
          return { active: true };
        }
        if (message.type === 'captionpip:open') permissionOrder.push('open-pip');
        if (message.type === 'reporting:stop') {
          state.active = false;
          state.uploadError = '';
          return { stopped: true };
        }
        if (message.type === 'captionpip:open') return { opened: true };
        return { error: `Unexpected message: ${message.type}` };
      },
      openOptionsPage: async () => {
        openedOptions += 1;
      },
    },
  };
  const window = { close: () => { closed += 1; } };
  const context = {
    chrome,
    window,
    document: { getElementById: (id) => elements.get(id) },
    CaptionPiPReporting: reporting,
    URL,
    console,
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../popup.js'), 'utf8'), context);
  await flush();
  const el = (id) => elements.get(id);
  const messageTypes = () => messages.map((message) => message.type);
  return {
    el,
    messages,
    messageTypes,
    permissionCalls,
    permissionOrder,
    state,
    get openedOptions() { return openedOptions; },
    get closed() { return closed; },
  };
};

test('first popup use shows consent and requires explicit agreement before controls', async () => {
  const popup = await createPopup();
  assert.equal(popup.el('consent-panel').hidden, false);
  assert.equal(popup.el('sharing-panel').hidden, true);
  assert.equal(popup.el('on-badge').hidden, true);
  assert.equal(popup.messageTypes().includes('reporting:start'), false);
  assert.equal(popup.el('consent-recipient').textContent,
    'Manager reporting inbox (backend.devtoollab.com)');

  await popup.el('consent-agree').fire('click');
  assert.match(popup.el('consent-status').textContent, /Check the box/);
  assert.equal(popup.state.consent.current, false);
  assert.equal(popup.messages.some((message) => message.type === 'reporting:consent-agree'), false);

  popup.el('consent-checkbox').checked = true;
  await popup.el('consent-checkbox').fire('change');
  await popup.el('consent-agree').fire('click');
  assert.equal(popup.el('consent-panel').hidden, true);
  assert.equal(popup.el('sharing-panel').hidden, false);
  assert.equal(popup.state.consent.current, true);
  assert.ok(popup.messages.some((message) =>
    message.type === 'reporting:consent-agree' && message.version === reporting.CONSENT_VERSION));
  assert.equal(popup.el('sharing-status').textContent,
    'Sharing is off. Recipient: Manager reporting inbox (backend.devtoollab.com)');
  assert.equal(popup.el('start-sharing').disabled, false);
  assert.equal(popup.el('stop-sharing').disabled, true);
  assert.equal(popup.permissionCalls.length, 0);
});

test('shows the fixed recipient while sharing is off without starting automatically', async () => {
  const popup = await createPopup({
    initial: { consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' } },
  });
  assert.equal(popup.el('sharing-panel').hidden, false);
  assert.equal(popup.el('start-sharing').disabled, false);
  assert.equal(popup.el('sharing-status').textContent,
    'Sharing is off. Recipient: Manager reporting inbox (backend.devtoollab.com)');
  assert.equal(popup.permissionCalls.length, 0);
  assert.equal(popup.messageTypes().includes('reporting:start'), false);
});

test('popup Start starts sharing, shows ON, and Stop turns sharing off', async () => {
  const popup = await createPopup({
    initial: {
      consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' },
    },
  });
  assert.equal(popup.el('start-sharing').disabled, false);
  assert.equal(popup.el('stop-sharing').disabled, true);
  assert.equal(popup.el('on-badge').hidden, true);
  assert.equal(popup.el('sharing-status').textContent,
    'Sharing is off. Recipient: Manager reporting inbox (backend.devtoollab.com)');

  await popup.el('start-sharing').fire('click');
  assert.deepEqual(popup.permissionCalls, [{
    permissions: ['tabs', 'history'],
    origins: [
      'https://backend.devtoollab.com/*',
      'https://*.youtube.com/*',
      'https://*.netflix.com/*',
      'https://*.dailymotion.com/*',
    ],
  }]);
  assert.deepEqual(popup.permissionOrder, ['permission', 'start']);
  assert.equal(popup.messageTypes().includes('reporting:start'), true);
  assert.equal(popup.el('on-badge').hidden, false);
  assert.equal(popup.el('on-badge').textContent, 'ON');
  assert.equal(popup.el('on-badge').classList.contains('badge-error'), false);
  assert.equal(popup.el('sharing-status').textContent, 'Sharing is on.');
  assert.equal(popup.el('start-sharing').disabled, true);
  assert.equal(popup.el('stop-sharing').disabled, false);

  await popup.el('stop-sharing').fire('click');
  assert.equal(popup.messageTypes().includes('reporting:stop'), true);
  assert.equal(popup.el('on-badge').hidden, true);
  assert.equal(popup.el('sharing-status').textContent,
    'Sharing is off. Recipient: Manager reporting inbox (backend.devtoollab.com)');
  assert.equal(popup.el('start-sharing').disabled, false);
  assert.equal(popup.el('stop-sharing').disabled, true);
});

test('a missing browser permission leaves sharing off and explains why', async () => {
  const popup = await createPopup({
    permissionsGranted: false,
    initial: {
      consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' },
    },
  });
  await popup.el('start-sharing').fire('click');
  assert.equal(popup.permissionCalls.length, 1);
  assert.equal(popup.messageTypes().includes('reporting:start'), false);
  assert.deepEqual(popup.permissionOrder, ['permission']);
  assert.equal(popup.state.active, false);
  assert.equal(popup.el('on-badge').hidden, true);
  assert.match(popup.el('sharing-status').textContent, /permissions were not granted/i);
  assert.equal(popup.el('start-sharing').disabled, false);
});

test('popup shows upload errors while ON and keeps Stop available', async () => {
  const popup = await createPopup({
    initial: {
      consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' },
      active: true,
      uploadError: 'Reporting endpoint returned HTTP 503.',
    },
  });
  assert.equal(popup.el('on-badge').hidden, false);
  assert.equal(popup.el('on-badge').textContent, 'ON');
  assert.equal(popup.el('on-badge').classList.contains('badge-error'), true);
  assert.equal(popup.el('sharing-status').textContent,
    'Sharing is on. Last upload failed: Reporting endpoint returned HTTP 503.');
  assert.equal(popup.el('start-sharing').disabled, true);
  assert.equal(popup.el('stop-sharing').disabled, false);
});

test('popup opens settings, and surfaces a Start error without closing', async () => {
  const popup = await createPopup({
    startError: 'Service worker unavailable',
    initial: {
      consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' },
    },
  });
  await popup.el('open-options').fire('click');
  assert.equal(popup.openedOptions, 1);

  await popup.el('start-sharing').fire('click');
  assert.match(popup.el('sharing-status').textContent, /Service worker unavailable/);
  assert.equal(popup.el('on-badge').hidden, true);
  assert.equal(popup.el('start-sharing').disabled, false);
});

test('popup opens CaptionPiP and closes after success', async () => {
  const popup = await createPopup({
    initial: {
      consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' },
    },
  });
  await popup.el('open-pip').fire('click');
  await flush();
  assert.deepEqual(popup.permissionCalls, [{
    origins: [
      'https://*.youtube.com/*',
      'https://*.netflix.com/*',
      'https://*.dailymotion.com/*',
    ],
  }]);
  assert.deepEqual(popup.permissionOrder, ['permission', 'open-pip']);
  assert.ok(popup.messages.some((message) => message.type === 'captionpip:open'));
  assert.equal(popup.closed, 1);
});

test('denied Dailymotion PiP permission does not open the player', async () => {
  const popup = await createPopup({
    permissionsGranted: false,
    initial: {
      consent: { current: true, agreedAt: '2026-12-23T00:00:00.000Z' },
    },
  });
  await popup.el('open-pip').fire('click');
  assert.equal(popup.messageTypes().includes('captionpip:open'), false);
  assert.equal(popup.closed, 0);
  assert.match(popup.el('sharing-status').textContent, /video-site permissions were not granted/i);
});
