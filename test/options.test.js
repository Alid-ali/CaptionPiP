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

const createNode = (tagName = 'div') => {
  const classes = new Set();
  return {
    tagName,
    className: '',
    textContent: '',
    hidden: false,
    disabled: false,
    checked: false,
    value: '',
    children: [],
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
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = [...nodes];
    },
    async fire(type) {
      if (this.listeners[type]) return this.listeners[type]({ type, target: this });
    },
  };
};

const textOf = (node) => [
  node.textContent || '',
  ...(node.children || []).map(textOf),
].join('\n');
const findNodes = (node, tagName) => [
  ...(node.tagName === tagName ? [node] : []),
  ...(node.children || []).flatMap((child) => findNodes(child, tagName)),
];

const createOptions = async ({
  initial = {},
  saveError = '',
  deletionError = '',
} = {}) => {
  const ids = [
    'consent-panel', 'consent-checkbox', 'consent-agree', 'consent-status',
    'consent-recipient', 'options-main', 'active-warning', 'token',
    'token-status', 'save-settings', 'settings-status', 'log-summary', 'log-empty',
    'sent-log', 'deletion-status', 'request-deletion', 'clear-log', 'log-status',
  ];
  const elements = new Map(ids.map((id) => [id, createNode()]));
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
  let sessionToken = '';
  const chrome = {
    runtime: {
      sendMessage: async (message) => {
        messages.push(JSON.parse(JSON.stringify(message)));
        if (message.type === 'reporting:state') return JSON.parse(JSON.stringify(state));
        if (message.type === 'reporting:consent-agree') {
          if (message.version !== reporting.CONSENT_VERSION) return { error: 'Consent version is out of date.' };
          state.consent = { current: true, agreedAt: '2026-12-23T00:00:00.000Z' };
          return { consented: true };
        }
        if (message.type === 'reporting:settings-save') {
          if (saveError) return { error: saveError };
          if (state.active) return { error: 'Stop sharing before changing the token.' };
          sessionToken = message.token;
          state.hasToken = Boolean(message.token);
          return { saved: true };
        }
        if (message.type === 'reporting:deletion-request') {
          if (deletionError) return { error: deletionError };
          if (state.log.length === 0) return { error: 'No sent events are recorded to delete.' };
          const eventIds = state.log.map((entry) => entry.event.id);
          state.deletion = {
            requestedAt: '2026-12-23T01:00:00.000Z',
            eventIds,
            count: eventIds.length,
          };
          return { requested: true, ...state.deletion };
        }
        if (message.type === 'reporting:clear-log') {
          state.log = [];
          state.deletion = null;
          return { cleared: true };
        }
        return { error: `Unexpected message: ${message.type}` };
      },
    },
  };
  const document = {
    getElementById: (id) => elements.get(id),
    createElement: (tagName) => createNode(tagName),
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../options.js'), 'utf8'), {
    chrome,
    document,
    CaptionPiPReporting: reporting,
    URL,
    console,
  });
  await flush();
  return {
    el: (id) => elements.get(id),
    messages,
    messageTypes: () => messages.map((message) => message.type),
    state,
    get sessionToken() { return sessionToken; },
  };
};

const pageLog = () => ({
  event: {
    version: 1,
    id: 'evt-page',
    type: 'page_visit',
    timestamp: '2026-12-23T00:30:00.000Z',
    url: 'https://news.example/story',
    title: 'News story',
  },
  sentAt: '2026-12-23T00:30:01.000Z',
  endpoint: reporting.DESTINATION_URL,
});
const historyLog = () => ({
  event: {
    version: 1,
    id: 'evt-history',
    type: 'history_entry',
    timestamp: '2026-12-23T00:31:00.000Z',
    url: 'https://www.dailymotion.com/video/abc',
    title: 'Video title',
    lastVisitTime: '2026-12-23T00:30:00.000Z',
    visitCount: 2,
  },
  sentAt: '2026-12-23T00:31:01.000Z',
  endpoint: reporting.DESTINATION_URL,
});
const consent = { current: true, agreedAt: '2026-12-23T00:00:00.000Z' };

test('options page gates everything behind explicit consent on first use', async () => {
  const options = await createOptions();
  assert.equal(options.el('consent-panel').hidden, false);
  assert.equal(options.el('options-main').hidden, true);
  assert.equal(options.messageTypes().includes('reporting:settings-save'), false);

  await options.el('consent-agree').fire('click');
  assert.match(options.el('consent-status').textContent, /Check the box/);
  assert.equal(options.state.consent.current, false);

  options.el('consent-checkbox').checked = true;
  await options.el('consent-checkbox').fire('change');
  await options.el('consent-agree').fire('click');
  assert.equal(options.state.consent.current, true);
  assert.equal(options.el('consent-panel').hidden, true);
  assert.equal(options.el('options-main').hidden, false);
  assert.equal(options.el('consent-recipient').textContent,
    'Manager reporting inbox (backend.devtoollab.com)');
  assert.ok(options.messages.some((message) =>
    message.type === 'reporting:consent-agree' && message.version === reporting.CONSENT_VERSION));
  assert.equal(options.el('log-empty').hidden, false);
  assert.equal(options.el('request-deletion').disabled, true);
  assert.equal(options.el('clear-log').disabled, true);
});

test('saving settings keeps only the optional token and fixed destination', async () => {
  const options = await createOptions({ initial: { consent } });
  assert.equal(options.el('options-main').hidden, false);
  assert.equal(options.el('endpoint'), undefined);
  options.el('token').value = 'session-only-token';
  await options.el('save-settings').fire('click');

  const savedMessage = options.messages.find((message) => message.type === 'reporting:settings-save');
  assert.equal(savedMessage.endpoint, undefined);
  assert.equal(savedMessage.token, 'session-only-token');
  assert.equal(options.state.endpoint, reporting.DESTINATION_URL);
  assert.equal(options.sessionToken, 'session-only-token');
  assert.equal(options.el('token').value, '');
  assert.equal(options.el('settings-status').textContent, 'Settings saved.');
  assert.match(options.el('token-status').textContent, /stored for this browser session/);
  assert.equal(options.el('save-settings').disabled, false);
});

test('blocked token changes while sharing is active show an error', async () => {
  const active = await createOptions({
    initial: {
      consent,
      active: true,
      uploadError: 'Reporting endpoint returned HTTP 503.',
    },
  });
  assert.equal(active.el('active-warning').hidden, false);
  assert.match(active.el('active-warning').textContent, /Last upload failed: Reporting endpoint returned HTTP 503/);
  assert.equal(active.el('active-warning').textContent.includes('endpoint or token'), false);
  assert.equal(active.el('token').disabled, true);
  assert.equal(active.el('save-settings').disabled, true);
  await active.el('save-settings').fire('click');
  assert.match(active.el('settings-status').textContent, /Stop sharing before changing the token/);
});

test('sent log shows each exact JSON payload, metadata, and deletion status', async () => {
  const options = await createOptions({
    initial: {
      consent,
      endpoint: reporting.DESTINATION_URL,
      log: [pageLog(), historyLog()],
      deletion: {
        requestedAt: '2026-12-23T01:00:00.000Z',
        eventIds: ['evt-page', 'evt-history'],
        count: 2,
      },
    },
  });
  const list = options.el('sent-log');
  assert.equal(list.children.length, 2);
  assert.equal(options.el('log-empty').hidden, true);
  assert.match(options.el('log-summary').textContent, /latest 2 sent event/);
  const firstText = textOf(list.children[0]);
  assert.match(firstText, /Page visit/);
  assert.match(firstText, /News story/);
  assert.match(firstText, /https:\/\/news\.example\/story/);
  const secondText = textOf(list.children[1]);
  assert.match(secondText, /History entry/);
  assert.doesNotMatch(secondText, /caption/i);

  const preNodes = findNodes(list, 'pre');
  assert.equal(preNodes.length, 2);
  assert.deepEqual(JSON.parse(preNodes[0].textContent), pageLog().event);
  assert.deepEqual(JSON.parse(preNodes[1].textContent), historyLog().event);
  assert.match(options.el('deletion-status').textContent, /Deletion requested for 2 event\(s\)/);
  assert.equal(options.el('request-deletion').disabled, false);
  assert.equal(options.el('clear-log').disabled, false);
});

test('request deletion sends a message, reports errors, and updates the log status', async () => {
  const options = await createOptions({
    initial: {
      consent,
      endpoint: reporting.DESTINATION_URL,
      log: [pageLog(), historyLog()],
    },
  });
  await options.el('request-deletion').fire('click');
  assert.equal(options.messageTypes().includes('reporting:deletion-request'), true);
  assert.equal(options.el('log-status').textContent, 'Deletion request sent for 2 event(s).');
  assert.match(options.el('deletion-status').textContent, /Deletion requested for 2 event\(s\)/);

  const failed = await createOptions({
    initial: { consent, endpoint: reporting.DESTINATION_URL, log: [pageLog()] },
    deletionError: 'Reporting endpoint returned HTTP 404.',
  });
  await failed.el('request-deletion').fire('click');
  assert.equal(failed.el('log-status').textContent, 'Reporting endpoint returned HTTP 404.');
  assert.equal(failed.el('deletion-status').textContent, '');
  assert.equal(failed.el('request-deletion').disabled, false);
});

test('clearing the local log removes rows and explains it does not delete endpoint copies', async () => {
  const options = await createOptions({
    initial: {
      consent,
      endpoint: reporting.DESTINATION_URL,
      log: [pageLog()],
    },
  });
  await options.el('clear-log').fire('click');
  assert.equal(options.messageTypes().includes('reporting:clear-log'), true);
  assert.equal(options.el('sent-log').children.length, 0);
  assert.equal(options.el('log-empty').hidden, false);
  assert.equal(options.el('request-deletion').disabled, true);
  assert.equal(options.el('clear-log').disabled, true);
  assert.equal(options.el('log-status').textContent,
    'Local log cleared. This does not delete data already received by the endpoint.');
});
