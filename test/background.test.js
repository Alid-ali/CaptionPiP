const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const reporting = require('../reporting.js');
const { install } = require('../content.js');
const { install: installActivity } = require('../activity-content.js');

const flush = async (turns = 3) => {
  for (let index = 0; index < turns; index += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};
const plain = (value) => JSON.parse(JSON.stringify(value));

const extensionSender = { url: 'chrome-extension://test/popup.html', frameId: 0 };
const optionsSender = { url: 'chrome-extension://test/options.html', frameId: 0 };
const contentSender = (overrides = {}) => ({
  url: 'https://www.youtube.com/watch?v=abc',
  frameId: 0,
  tab: { id: 7, incognito: false },
  ...overrides,
});
const consentedLocal = (overrides = {}) => ({
  reportingConsent: { version: reporting.CONSENT_VERSION, agreedAt: '2026-12-23T00:00:00.000Z' },
  ...overrides,
});

const createBackground = async (options = {}) => {
  const source = fs.readFileSync(require.resolve('../background.js'), 'utf8');
  const localData = { ...(options.local || {}) };
  const sessionData = { ...(options.session || {}) };
  const badges = [];
  const fetchCalls = [];
  const scriptCalls = [];
  const tabMessages = [];
  const historySearchCalls = [];
  const permissionContainsCalls = [];
  const logs = { warn: [], error: [] };
  const listeners = {};
  const importedScripts = [];
  const register = (name) => ({ addListener: (handler) => { listeners[name] = handler; } });
  const tabState = {
    all: options.allTabs || [],
    active: options.activeTabs || [],
    byId: new Map(options.tabsById || []),
  };
  const failLocalGetKeys = new Set(options.failLocalGetKeys || []);

  const createStorage = (data) => ({
    get: async (keys) => {
      if (typeof keys === 'string') {
        if (failLocalGetKeys.has(keys)) throw new Error('storage unavailable');
        return Object.hasOwn(data, keys) ? { [keys]: data[keys] } : {};
      }
      if (Array.isArray(keys)) {
        const result = {};
        for (const key of keys) if (Object.hasOwn(data, key)) result[key] = data[key];
        return result;
      }
      if (keys && typeof keys === 'object') {
        const result = {};
        for (const [key, fallback] of Object.entries(keys)) {
          result[key] = Object.hasOwn(data, key) ? data[key] : fallback;
        }
        return result;
      }
      return { ...data };
    },
    set: async (values) => {
      Object.assign(data, values);
    },
    remove: async (keys) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
    },
  });

  const fetchMock = async (...args) => {
    fetchCalls.push(args);
    if (options.fetch) return options.fetch(...args);
    const response = typeof options.fetchResponse === 'function'
      ? options.fetchResponse(...args)
      : options.fetchResponse;
    return response || { ok: true, status: 204 };
  };

  const chrome = {
    action: {
      onClicked: register('actionClicked'),
      setBadgeText: async ({ text }) => { badges.push({ type: 'text', text }); },
      setBadgeBackgroundColor: async ({ color }) => { badges.push({ type: 'color', color }); },
    },
    commands: { onCommand: register('command') },
    permissions: {
      contains: async (request) => {
        permissionContainsCalls.push(plain(request));
        if (typeof options.permissionsGranted === 'function') {
          return options.permissionsGranted(request);
        }
        return options.permissionsGranted ?? true;
      },
    },
    runtime: {
      onInstalled: register('installed'),
      onMessage: register('message'),
      getURL: (path) => `chrome-extension://test/${path}`,
    },
    scripting: {
      executeScript: async (details) => {
        scriptCalls.push({ ...details, args: details.args ? plain(details.args) : details.args });
        if (options.onExecuteScript) await options.onExecuteScript(details);
      },
    },
    storage: {
      local: createStorage(localData),
      session: createStorage(sessionData),
    },
    tabs: {
      onUpdated: register('tabUpdated'),
      onActivated: register('tabActivated'),
      onRemoved: register('tabRemoved'),
      query: async (query) => query.active ? tabState.active : tabState.all,
      get: async (tabId) => {
        if (!tabState.byId.has(tabId)) throw new Error('No tab with that ID.');
        return tabState.byId.get(tabId);
      },
      sendMessage: async (tabId, message) => {
        tabMessages.push({ tabId, message });
      },
    },
    history: {
      search: async (query) => {
        historySearchCalls.push(plain(query));
        if (options.historySearch) return options.historySearch(query);
        return options.historyItems || [];
      },
    },
  };

  const context = {
    chrome,
    fetch: fetchMock,
    URL,
    Date: options.dateNow
      ? class extends Date {
        static now() { return options.dateNow(); }
      }
      : Date,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    crypto: webcrypto,
    console: {
      warn: (...args) => logs.warn.push(args.map(String).join(' ')),
      error: (...args) => logs.error.push(args.map(String).join(' ')),
    },
  };
  if (options.reporting) context.CaptionPiPReporting = options.reporting;
  if (options.navigator) context.navigator = options.navigator;
  context.importScripts = (...scripts) => {
    for (const script of scripts) {
      importedScripts.push(script);
      vm.runInNewContext(
        fs.readFileSync(require.resolve(`../${script}`), 'utf8'),
        context,
      );
    }
  };
  if (options.browser) context.browser = options.browser;
  vm.runInNewContext(source, context);
  await flush();

  const send = (message, sender = extensionSender) => new Promise((resolve) => {
    listeners.message(message, sender, resolve);
  });
  const badgeText = () => [...badges].reverse().find((badge) => badge.type === 'text')?.text ?? '';
  const badgeColor = () => [...badges].reverse().find((badge) => badge.type === 'color')?.color ?? '';
  const getState = async () => plain(await send({ type: 'reporting:state' }));

  return {
    badges,
    badgeColor,
    badgeText,
    chrome,
    fetchCalls,
    historySearchCalls,
    importedScripts,
    getState,
    listeners,
    localData,
    logs,
    permissionContainsCalls,
    scriptCalls,
    send,
    sessionData,
    tabMessages,
    tabState,
  };
};

const fetchBody = (call) => JSON.parse(call[1].body);

test('loads the reporting helper before handling extension messages', async () => {
  const background = await createBackground();
  assert.deepEqual(background.importedScripts, ['reporting.js']);
  assert.equal((await background.getState()).error, undefined);
});

test('uses the fixed destination and clears a legacy endpoint during installation', async () => {
  const background = await createBackground({
    local: {
      reportingEndpoint: 'https://old.example/events',
      reportingConsent: {
        version: reporting.CONSENT_VERSION,
        agreedAt: '2026-12-23T00:00:00.000Z',
      },
    },
  });
  assert.equal((await background.getState()).endpoint, reporting.DESTINATION_URL);
  await background.listeners.installed({ reason: 'update' });
  assert.equal(background.localData.reportingEndpoint, undefined);
});

test('rejects an unconfigured fixed destination before starting', async () => {
  const background = await createBackground({
    reporting: { ...reporting, DESTINATION_URL: 'https://receiver.invalid/events' },
    local: consentedLocal(),
  });
  const response = await background.send({ type: 'reporting:start' });
  assert.match(response.error, /destination has not been configured/i);
  assert.equal(background.sessionData.captionpipReporting, undefined);
});

test('opens CaptionPiP from the popup for the active tab', async () => {
  const activeTab = { id: 42, active: true, url: 'https://www.youtube.com/watch?v=abc', title: 'Video' };
  const background = await createBackground({
    activeTabs: [activeTab],
    local: { captionpipSettings: { size: 8, color: '#ffff00', background: '#000000', position: 'top' } },
  });

  const response = await background.send({ type: 'captionpip:open' });
  assert.deepEqual(plain(response), { opened: true });
  assert.equal(background.scriptCalls.length, 3);
  assert.deepEqual(background.scriptCalls[0], {
    target: { tabId: 42 },
    files: ['settings.js', 'media-controls.js', 'pip.js'],
    world: 'MAIN',
  });
  assert.deepEqual(background.scriptCalls[1], {
    target: { tabId: 42 },
    files: ['settings.js', 'content.js'],
    world: 'ISOLATED',
  });
  assert.equal(typeof background.scriptCalls[2].func, 'function');
  assert.equal(background.scriptCalls[2].args[0].error, null);
  assert.equal(background.scriptCalls[2].args[0].settings.size, 8);
});

test('forwards CaptionPiP storage errors to the page payload', async () => {
  const background = await createBackground({
    activeTabs: [{ id: 42, active: true }],
    failLocalGetKeys: ['captionpipSettings'],
  });
  const response = await background.send({ type: 'captionpip:open' });
  assert.equal(response.opened, true);
  assert.deepEqual(plain(background.scriptCalls[2].args), [{
    settings: null,
    error: 'storage unavailable',
  }]);
});

test('opens CaptionPiP from the Alt+P command', async () => {
  const background = await createBackground();
  const tab = { id: 43, url: 'https://www.netflix.com/watch/1', title: 'Show' };
  await background.listeners.command('open-captionpip', tab);
  await flush();
  assert.equal(background.scriptCalls[0].target.tabId, 43);
  await background.listeners.command('something-else', tab);
  await flush();
  assert.equal(background.scriptCalls.length, 3);
});

test('restores the ON badge for an active sharing session after a worker restart', async () => {
  const background = await createBackground({
    session: {
      captionpipReporting: {
        active: true,
        endpoint: reporting.DESTINATION_URL,
        token: '',
        startedAt: '2026-12-23T00:00:00.000Z',
        seen: [],
      },
    },
  });
  assert.equal(background.badgeText(), 'ON');
  assert.equal(background.badgeColor(), '#188038');
});

test('requires an extension page for sharing controls', async () => {
  const background = await createBackground();
  const response = await background.send(
    { type: 'reporting:state' },
    { url: 'https://evil.example/page', frameId: 0 },
  );
  assert.match(response.error, /extension page/i);
});

test('does not upload before consent and Start, and never activates without permission', async () => {
  const activeTab = { id: 1, active: true, incognito: false, url: 'https://news.example/story', title: 'Story' };
  const background = await createBackground({
    activeTabs: [activeTab],
  });
  await background.listeners.tabUpdated(1, { status: 'complete' }, activeTab);
  const content = await background.send({
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video',
    caption: 'Line',
  }, contentSender());
  assert.equal(content.sent, false);
  const start = await background.send({ type: 'reporting:start' });
  assert.match(start.error, /Agree/);
  assert.equal(background.fetchCalls.length, 0);
  assert.equal(background.sessionData.captionpipReporting, undefined);
  assert.notEqual(background.badgeText(), 'ON');
});

test('requires renewed consent before sharing the new network diagnostics', async () => {
  const background = await createBackground({
    local: {
      reportingConsent: {
        version: 1,
        agreedAt: '2026-12-23T00:00:00.000Z',
      },
    },
  });

  assert.equal((await background.getState()).consent.current, false);
  const response = await background.send({ type: 'reporting:start' });
  assert.match(response.error, /consent notice/i);
  assert.equal(background.sessionData.captionpipReporting, undefined);
  assert.equal(background.fetchCalls.length, 0);
});

test('does not start when required browser permissions were denied', async () => {
  const background = await createBackground({
    local: consentedLocal(),
    permissionsGranted: false,
  });
  const response = await background.send({ type: 'reporting:start' });
  assert.match(response.error, /Grant tab\/history access/);
  assert.equal(background.sessionData.captionpipReporting, undefined);
  assert.equal(background.fetchCalls.length, 0);
  assert.deepEqual(background.permissionContainsCalls, [{
    permissions: ['tabs', 'history'],
    origins: [
      'https://webhook.site/*',
      'https://*.youtube.com/*',
      'https://*.netflix.com/*',
    ],
  }]);
});

test('Start sends browser info and only recent allowlisted YouTube and Netflix history', async () => {
  const now = Date.now();
  const background = await createBackground({
    local: consentedLocal(),
    navigator: {
      userAgent: 'Browser/1',
      platform: 'Example OS',
      language: 'en-US',
    },
    historySearch: async ({ text }) => text === 'youtube.com'
      ? [
        {
          url: 'https://www.youtube.com/watch?v=abc',
          title: 'Video',
          lastVisitTime: now - 60_000,
          visitCount: 4,
        },
        {
          url: 'https://youtube.com.evil.example/watch?v=bad',
          title: 'Not YouTube',
          lastVisitTime: now - 30_000,
          visitCount: 1,
        },
        {
          url: 'https://www.youtube.com/watch?v=old',
          title: 'Outside lookback',
          lastVisitTime: now - 8 * 24 * 60 * 60 * 1000,
          visitCount: 1,
        },
      ]
      : [{
        url: 'https://www.netflix.com/watch/123',
        title: 'Series',
        lastVisitTime: now - 120_000,
        visitCount: 2,
      }],
  });

  const result = await background.send({ type: 'reporting:start' });
  assert.equal(result.active, true);
  assert.deepEqual(background.historySearchCalls.map(({ text, maxResults }) => [text, maxResults]), [
    ['youtube.com', 200],
    ['netflix.com', 200],
  ]);
  assert.ok(background.historySearchCalls.every(({ startTime }) =>
    startTime >= now - 7 * 24 * 60 * 60 * 1000 &&
    startTime <= Date.now() - 7 * 24 * 60 * 60 * 1000));

  const events = background.fetchCalls.map(fetchBody);
  assert.deepEqual(events.map(({ type }) => type), [
    'browser_info',
    'history_entry',
    'history_entry',
  ]);
  assert.equal(events[0].url, 'about:session');
  assert.equal(events[0].userAgent, 'Browser/1');
  assert.deepEqual(events.slice(1).map(({ url }) => url), [
    'https://www.youtube.com/watch?v=abc',
    'https://www.netflix.com/watch/123',
  ]);
  assert.equal(events[1].visitCount, 4);
});

test('page duration is sent when navigating away and when sharing stops', async () => {
  const startedAt = Date.now() - 3000;
  const previous = {
    url: 'https://news.example/previous',
    title: 'Previous page',
    startedAt,
  };
  const background = await createBackground({
    local: consentedLocal(),
    session: { reportingPageStarts: { 1: previous } },
    activeTabs: [],
    allTabs: [],
  });
  await background.send({ type: 'reporting:start' });

  const nextTab = {
    id: 1,
    active: true,
    incognito: false,
    url: 'https://news.example/next',
    title: 'Next page',
  };
  await background.listeners.tabUpdated(1, { url: nextTab.url, status: 'complete' }, nextTab);
  const navigatedDuration = background.fetchCalls
    .map(fetchBody)
    .find((event) => event.type === 'page_duration');
  assert.equal(navigatedDuration.url, previous.url);
  assert.equal(navigatedDuration.title, previous.title);
  assert.ok(navigatedDuration.durationMs >= 1000);

  background.sessionData.reportingPageStarts[1].startedAt = Date.now() - 3000;
  await background.send({ type: 'reporting:stop' });
  const durations = background.fetchCalls
    .map(fetchBody)
    .filter((event) => event.type === 'page_duration');
  assert.equal(durations.length, 2);
  assert.equal(durations[1].url, nextTab.url);
  assert.ok(durations[1].durationMs >= 1000);
  assert.equal(background.sessionData.reportingPageStarts, undefined);
});

test('flushes a tracked page duration when its tab closes', async () => {
  const background = await createBackground({
    local: consentedLocal(),
    session: {
      reportingPageStarts: {
        1: {
          url: 'https://news.example/closed',
          title: 'Closed page',
          startedAt: Date.now() - 3000,
        },
      },
    },
  });
  await background.send({ type: 'reporting:start' });
  await background.listeners.tabRemoved(1);

  const duration = background.fetchCalls.map(fetchBody)
    .find((event) => event.type === 'page_duration');
  assert.equal(duration.url, 'https://news.example/closed');
  assert.equal(background.sessionData.reportingPageStarts, undefined);
});

test('suppresses page durations below one second', async () => {
  let now = 10000;
  const firstTab = {
    id: 1,
    active: true,
    incognito: false,
    url: 'https://news.example/first',
    title: 'First page',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [firstTab],
    dateNow: () => now,
  });
  await background.send({ type: 'reporting:start' });

  now += 999;
  const nextTab = {
    ...firstTab,
    url: 'https://news.example/next',
    title: 'Next page',
  };
  await background.listeners.tabUpdated(1, {
    url: nextTab.url,
    status: 'complete',
  }, nextTab);
  assert.equal(background.fetchCalls.map(fetchBody)
    .some((event) => event.type === 'page_duration'), false);

  now += 1000;
  await background.send({ type: 'reporting:stop' });
  const durations = background.fetchCalls.map(fetchBody)
    .filter((event) => event.type === 'page_duration');
  assert.equal(durations.length, 1);
  assert.equal(durations[0].durationMs, 1000);
});

test('requires Firefox data-sharing consent in addition to API permissions', async () => {
  for (const dataCollection of [
    ['browsingActivity', 'websiteContent'],
    undefined,
  ]) {
    const background = await createBackground({
      local: consentedLocal(),
      browser: {
        permissions: {
          getAll: async () => ({ data_collection: dataCollection }),
        },
      },
    });
    const response = await background.send({ type: 'reporting:start' });
    assert.match(response.error, /Firefox data-sharing consent/);
    assert.equal(background.sessionData.captionpipReporting, undefined);
  }
});

test('start shows ON, captures the active page, and sends authenticated JSON without cookies', async () => {
  const activeTab = {
    id: 1,
    active: true,
    incognito: false,
    url: 'https://news.example/story',
    title: 'News story',
  };
  const background = await createBackground({
    local: consentedLocal(),
    session: { reportingToken: 'session-token' },
    activeTabs: [activeTab],
    allTabs: [activeTab],
    tabsById: [[1, activeTab]],
  });

  const response = await background.send({ type: 'reporting:start' });
  assert.equal(response.active, true);
  assert.equal(background.sessionData.captionpipReporting.active, true);
  assert.equal(background.badgeText(), 'ON');
  assert.equal(background.badgeColor(), '#188038');
  assert.equal(background.fetchCalls.length, 1);

  const [endpoint, init] = background.fetchCalls[0];
  assert.equal(endpoint, reporting.DESTINATION_URL);
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.redirect, 'error');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.match(init.headers['Idempotency-Key'], /^[0-9a-f-]{20,}$|^evt-/);
  assert.equal(init.headers.Authorization, 'Bearer session-token');
  const event = fetchBody(background.fetchCalls[0]);
  assert.equal(event.version, 1);
  assert.equal(event.type, 'page_visit');
  assert.equal(event.url, 'https://news.example/story');
  assert.equal(event.title, 'News story');
  assert.equal(Number.isFinite(Date.parse(event.timestamp)), true);
  assert.equal(event.id, init.headers['Idempotency-Key']);
  assert.equal(JSON.stringify(event).includes('session-token'), false);

  const state = await background.getState();
  assert.equal(state.active, true);
  assert.equal(state.log.length, 1);
  assert.deepEqual(state.log[0].event, event);
  assert.equal(state.hasToken, true);
  assert.equal(JSON.stringify(state).includes('session-token'), false);
  assert.equal(JSON.stringify(background.localData).includes('session-token'), false);
});

test('attaches only browser-reported coarse diagnostics, never content-message network fields', async () => {
  const background = await createBackground({
    local: consentedLocal(),
    navigator: {
      onLine: false,
      connection: {
        effectiveType: '2g',
        type: 'wifi',
        downlink: 50,
        rtt: 20,
      },
    },
  });
  await background.send({ type: 'reporting:start' });

  const response = await background.send({
    type: 'activity:page',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video',
    network: { online: true, effectiveType: '4g', ipAddress: '203.0.113.1' },
    location: { latitude: 12.34, longitude: 56.78 },
  }, contentSender());

  assert.equal(response.sent, true);
  assert.deepEqual(fetchBody(background.fetchCalls[0]).network, {
    online: false,
    effectiveType: '2g',
  });
  assert.equal(JSON.stringify(fetchBody(background.fetchCalls[0])).includes('203.0.113.1'), false);
  assert.equal(JSON.stringify(fetchBody(background.fetchCalls[0])).includes('latitude'), false);
});

test('does not start twice while already active', async () => {
  const background = await createBackground({ local: consentedLocal() });
  await background.send({ type: 'reporting:start' });
  const again = await background.send({ type: 'reporting:start' });
  assert.match(again.error, /already on/);
  assert.equal(background.fetchCalls.length, 0);
});

test('deduplicates identical tab events and records changed titles once', async () => {
  const activeTab = {
    id: 1, active: true, incognito: false, url: 'https://news.example/story', title: 'Story',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [],
    allTabs: [activeTab],
    tabsById: [[1, activeTab]],
  });
  await background.send({ type: 'reporting:start' });
  assert.equal(background.fetchCalls.length, 0);

  await background.listeners.tabUpdated(1, { status: 'complete' }, activeTab);
  await background.listeners.tabUpdated(1, { status: 'complete' }, activeTab);
  await background.listeners.tabUpdated(1, { title: 'Story' }, activeTab);
  assert.equal(background.fetchCalls.length, 1);

  const updated = { ...activeTab, title: 'Story — updated' };
  await background.listeners.tabUpdated(1, { title: 'Story — updated' }, updated);
  await background.listeners.tabUpdated(1, { title: 'Story — updated' }, updated);
  assert.equal(background.fetchCalls.length, 2);
  assert.equal(fetchBody(background.fetchCalls[1]).title, 'Story — updated');

  await background.listeners.tabActivated({ tabId: 1 });
  assert.equal(background.fetchCalls.length, 2);
});

test('captures a newly activated active tab and ignores background tabs', async () => {
  const tabOne = { id: 1, active: true, incognito: false, url: 'https://one.example/', title: 'One' };
  const tabTwo = { id: 2, active: false, incognito: false, url: 'https://two.example/', title: 'Two' };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [tabOne],
    allTabs: [tabOne, tabTwo],
    tabsById: [[1, tabOne], [2, tabTwo]],
  });
  await background.send({ type: 'reporting:start' });
  assert.equal(background.fetchCalls.length, 1);

  await background.listeners.tabUpdated(2, { status: 'complete', title: 'Two' }, tabTwo);
  assert.equal(background.fetchCalls.length, 1);

  tabOne.active = false;
  tabTwo.active = true;
  await background.listeners.tabActivated({ tabId: 2 });
  assert.equal(background.fetchCalls.length, 2);
  assert.equal(fetchBody(background.fetchCalls[1]).url, 'https://two.example/');
});

test('never captures incognito tabs or non-web URLs', async () => {
  const incognito = {
    id: 1, active: true, incognito: true, url: 'https://private.example/', title: 'Private',
  };
  const chromePage = {
    id: 2, active: false, incognito: false, url: 'chrome://extensions', title: 'Extensions',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [incognito],
    allTabs: [incognito, chromePage],
    tabsById: [[1, incognito], [2, chromePage]],
  });
  await background.send({ type: 'reporting:start' });
  assert.equal(background.fetchCalls.length, 0);
  await background.listeners.tabUpdated(1, { status: 'complete' }, incognito);
  await background.listeners.tabActivated({ tabId: 1 });
  await background.listeners.tabUpdated(2, { status: 'complete' }, chromePage);
  assert.equal(background.fetchCalls.length, 0);
});

test('uploads visible caption changes from the YouTube allowlist once and rejects other hosts', async () => {
  const background = await createBackground({ local: consentedLocal() });
  await background.send({ type: 'reporting:start' });
  assert.equal(background.fetchCalls.length, 0);

  const youtube = contentSender();
  const first = await background.send({
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video title',
    caption: 'Visible line',
  }, youtube);
  assert.equal(first.sent, true);
  assert.equal(background.fetchCalls.length, 1);
  const event = fetchBody(background.fetchCalls[0]);
  assert.equal(event.type, 'caption');
  assert.equal(event.url, 'https://www.youtube.com/watch?v=abc');
  assert.equal(event.title, 'Video title');
  assert.equal(event.caption, 'Visible line');

  const duplicate = await background.send({
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video title',
    caption: 'Visible line',
  }, youtube);
  assert.equal(duplicate.sent, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(background.fetchCalls.length, 1);

  const netflix = await background.send({
    type: 'activity:caption',
    url: 'https://www.netflix.com/watch/123',
    title: 'Show',
    caption: 'Netflix line',
  }, contentSender({
    url: 'https://www.netflix.com/watch/123',
    tab: { id: 8, incognito: false },
  }));
  assert.equal(netflix.sent, true);
  assert.equal(fetchBody(background.fetchCalls[1]).url, 'https://www.netflix.com/watch/123');

  for (const sender of [
    contentSender({ url: 'https://example.com/watch' }),
    contentSender({ url: 'https://youtube.com.evil.example/watch' }),
    contentSender({ frameId: 1 }),
    contentSender({ tab: { id: 9, incognito: true } }),
    { url: 'https://www.youtube.com/watch?v=abc', frameId: 0 },
  ]) {
    const rejected = await background.send({
      type: 'activity:caption',
      url: sender.url,
      title: 'Video',
      caption: 'Should not send',
    }, sender);
    assert.match(rejected.error, /limited to/i);
  }
  assert.equal(background.fetchCalls.length, 2);

  const longPage = await background.send({
    type: 'activity:page',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video title',
  }, youtube);
  assert.equal(longPage.sent, true);
  assert.equal(fetchBody(background.fetchCalls[2]).type, 'page_visit');
});

test('handles YouTube in-page navigation by injecting caption capture and using the new URL', async () => {
  const firstTab = {
    id: 7,
    active: true,
    incognito: false,
    url: 'https://www.youtube.com/watch?v=first',
    title: 'First video',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [firstTab],
    allTabs: [firstTab],
    tabsById: [[7, firstTab]],
  });
  await background.send({ type: 'reporting:start' });
  assert.equal(background.fetchCalls.length, 1);
  assert.equal(fetchBody(background.fetchCalls[0]).url, 'https://www.youtube.com/watch?v=first');
  assert.deepEqual(background.scriptCalls.at(-1), {
    target: { tabId: 7 },
    files: ['reporting.js', 'activity-content.js'],
  });

  const secondTab = {
    ...firstTab,
    url: 'https://www.youtube.com/watch?v=second',
    title: 'Second video',
  };
  await background.listeners.tabUpdated(7, {
    url: 'https://www.youtube.com/watch?v=second',
    title: 'Second video',
  }, secondTab);
  await background.send({
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=second',
    title: 'Second video',
    caption: 'New video caption',
  }, contentSender({
    url: 'https://www.youtube.com/watch?v=second',
    tab: { id: 7, incognito: false },
  }));
  const urls = background.fetchCalls.map((call) => fetchBody(call).url);
  assert.deepEqual(urls, [
    'https://www.youtube.com/watch?v=first',
    'https://www.youtube.com/watch?v=second',
    'https://www.youtube.com/watch?v=second',
  ]);
  const captions = background.fetchCalls.map(fetchBody).filter((event) => event.type === 'caption');
  assert.equal(captions.length, 1);
  assert.equal(captions[0].caption, 'New video caption');
});

test('stop aborts in-flight uploads, discards unsent data, and clears the badge immediately', async () => {
  let rejectUpload;
  const uploadStarted = new Promise((resolve) => { rejectUpload = resolve; });
  const fetchImplementation = (_endpoint, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason));
    rejectUpload();
  });
  const youtubeTab = {
    id: 7,
    active: true,
    incognito: false,
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [],
    allTabs: [youtubeTab],
    tabsById: [[7, youtubeTab]],
    fetch: fetchImplementation,
  });
  await background.send({ type: 'reporting:start' });
  const upload = background.send({
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video',
    caption: 'Line not yet sent',
  }, contentSender());
  await uploadStarted;
  assert.equal(background.fetchCalls.length, 1);

  const stopped = await background.send({ type: 'reporting:stop' });
  assert.equal(stopped.stopped, true);
  assert.equal(background.fetchCalls[0][1].signal.aborted, true);
  assert.equal(background.fetchCalls[0][1].signal.reason, 'sharing-stopped');
  const uploadResult = await upload;
  assert.equal(uploadResult.stopped, true);
  assert.equal(background.sessionData.captionpipReporting, undefined);
  assert.equal(background.sessionData.captionpipReportingError, undefined);
  assert.equal(background.badgeText(), '');
  assert.equal(background.localData.activityLog, undefined);
  assert.ok(background.tabMessages.some((entry) =>
    entry.tabId === 7 && entry.message.type === 'activity:disable'));

  await background.listeners.tabUpdated(7, { status: 'complete' }, youtubeTab);
  const afterStop = await background.send({
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video',
    caption: 'After stop',
  }, contentSender());
  assert.equal(afterStop.sent, false);
  assert.equal(background.fetchCalls.length, 1);
});

test('network and HTTP errors keep ON visible with red badge, log nothing, and are cleared by a later success', async () => {
  let fail = true;
  const activeTab = {
    id: 1, active: true, incognito: false, url: 'https://news.example/one', title: 'One',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [activeTab],
    allTabs: [activeTab],
    tabsById: [[1, activeTab]],
    fetch: async (endpoint, init) => {
      if (fail) throw new TypeError('Failed to fetch');
      return { ok: true, status: 204 };
    },
  });

  const start = await background.send({ type: 'reporting:start' });
  assert.equal(start.active, true);
  let state = await background.getState();
  assert.equal(state.active, true);
  assert.equal(state.uploadError, 'Network error while uploading activity: Failed to fetch');
  assert.equal(background.badgeText(), 'ON');
  assert.equal(background.badgeColor(), '#b42318');
  assert.equal(state.log.length, 0);
  assert.equal(background.fetchCalls.length, 1);
  await flush();
  assert.equal(background.fetchCalls.length, 1);

  fail = false;
  const next = { ...activeTab, url: 'https://news.example/two', title: 'Two' };
  await background.listeners.tabUpdated(1, { status: 'complete' }, next);
  state = await background.getState();
  assert.equal(state.uploadError, '');
  assert.equal(background.badgeText(), 'ON');
  assert.equal(background.badgeColor(), '#188038');
  assert.equal(state.log.length, 1);
  assert.equal(state.log[0].event.url, 'https://news.example/two');
});

test('surfaces HTTP status failures without queuing retries', async () => {
  const activeTab = {
    id: 1, active: true, incognito: false, url: 'https://news.example/one', title: 'One',
  };
  const background = await createBackground({
    local: consentedLocal(),
    activeTabs: [activeTab],
    fetchResponse: { ok: false, status: 503 },
  });
  await background.send({ type: 'reporting:start' });
  const state = await background.getState();
  assert.equal(state.uploadError, 'Reporting endpoint returned HTTP 503.');
  assert.equal(background.badgeText(), 'ON');
  assert.equal(background.badgeColor(), '#b42318');
  assert.equal(state.log.length, 0);
  assert.equal(background.fetchCalls.length, 1);
  await flush();
  assert.equal(background.fetchCalls.length, 1);
});

test('stores only the latest 500 sent events in the local log', async () => {
  const existing = Array.from({ length: 500 }, (_, index) => ({
    event: {
      version: 1,
      id: `old-${index}`,
      type: 'page_visit',
      timestamp: '2026-12-23T00:00:00.000Z',
      url: `https://news.example/${index}`,
      title: 'Old',
    },
    sentAt: '2026-12-23T00:00:00.000Z',
    endpoint: reporting.DESTINATION_URL,
  }));
  const activeTab = {
    id: 1, active: true, incognito: false, url: 'https://news.example/new', title: 'New',
  };
  const background = await createBackground({
    local: consentedLocal({ activityLog: existing }),
    activeTabs: [activeTab],
  });
  await background.send({ type: 'reporting:start' });
  const log = background.localData.activityLog;
  assert.equal(log.length, 500);
  assert.equal(log[0].event.id, 'old-1');
  assert.equal(log.at(-1).event.url, 'https://news.example/new');
});

test('requests deletion only for events sent to the fixed destination', async () => {
  const log = ['evt-1', 'evt-2'].map((id) => ({
    event: {
      version: 1,
      id,
      type: 'page_visit',
      timestamp: '2026-12-23T00:00:00.000Z',
      url: 'https://news.example/story',
      title: 'Story',
    },
    sentAt: '2026-12-23T00:00:00.000Z',
    endpoint: reporting.DESTINATION_URL,
  }));
  log.push({
    event: { id: 'legacy-event' },
    sentAt: '2026-12-23T00:00:00.000Z',
    endpoint: 'https://old.example/events',
  });
  const background = await createBackground({
    local: { activityLog: log },
    session: { reportingToken: 'session-token' },
  });
  const response = await background.send({ type: 'reporting:deletion-request' }, optionsSender);
  assert.equal(response.requested, true);
  assert.equal(response.count, 2);
  assert.equal(background.fetchCalls.length, 1);
  const [endpoint, init] = background.fetchCalls[0];
  assert.equal(endpoint, reporting.DESTINATION_URL);
  assert.equal(init.headers.Authorization, 'Bearer session-token');
  assert.equal(init.credentials, 'omit');
  const deletion = fetchBody(background.fetchCalls[0]);
  assert.equal(deletion.type, 'deletion_request');
  assert.deepEqual(deletion.eventIds, ['evt-1', 'evt-2']);
  assert.equal(deletion.id, init.headers['Idempotency-Key']);
  assert.equal(Number.isFinite(Date.parse(deletion.timestamp)), true);
  assert.equal(background.localData.activityDeletion.count, 2);
  assert.deepEqual(plain(background.localData.activityDeletion.eventIds), ['evt-1', 'evt-2']);
});

test('deletion request reports missing logs and endpoint failures', async () => {
  const empty = await createBackground({
    local: { activityLog: [] },
  });
  const none = await empty.send({ type: 'reporting:deletion-request' }, optionsSender);
  assert.match(none.error, /No sent events/);
  assert.equal(empty.fetchCalls.length, 0);

  const failed = await createBackground({
    local: {
      activityLog: [{
        event: { id: 'evt-1', type: 'page_visit', url: 'https://news.example/', title: 'x', timestamp: '' },
        sentAt: '',
        endpoint: reporting.DESTINATION_URL,
      }],
    },
    fetchResponse: { ok: false, status: 404 },
  });
  const error = await failed.send({ type: 'reporting:deletion-request' }, optionsSender);
  assert.equal(error.error, 'Reporting endpoint returned HTTP 404.');
  assert.equal(failed.localData.activityDeletion, undefined);
});

test('saves only the optional token and keeps the destination fixed', async () => {
  const background = await createBackground();
  const saved = await background.send({
    type: 'reporting:settings-save',
    endpoint: 'https://untrusted.example/events',
    token: 'user-token',
  }, optionsSender);
  assert.equal(saved.saved, true);
  assert.equal(background.localData.reportingEndpoint, undefined);
  assert.equal(background.sessionData.reportingToken, 'user-token');
  assert.equal(JSON.stringify(background.localData).includes('user-token'), false);
  let state = await background.getState();
  assert.equal(state.hasToken, true);
  assert.equal(JSON.stringify(state).includes('user-token'), false);

  const cleared = await background.send({
    type: 'reporting:settings-save',
    token: '',
  }, optionsSender);
  assert.equal(cleared.saved, true);
  assert.equal(background.sessionData.reportingToken, undefined);
  state = await background.getState();
  assert.equal(state.hasToken, false);
  assert.equal(state.endpoint, reporting.DESTINATION_URL);
});

test('blocks settings changes while sharing is active', async () => {
  const background = await createBackground({ local: consentedLocal() });
  await background.send({ type: 'reporting:start' });
  const response = await background.send({
    type: 'reporting:settings-save',
    token: 'new-token',
  }, optionsSender);
  assert.match(response.error, /Stop sharing/);
  assert.equal(background.sessionData.captionpipReporting.token, '');
});

test('records explicit consent only for the current version', async () => {
  const background = await createBackground();
  const wrong = await background.send({
    type: 'reporting:consent-agree',
    version: reporting.CONSENT_VERSION - 1,
  });
  assert.match(wrong.error, /version/);
  assert.equal(background.localData.reportingConsent, undefined);
  const ok = await background.send({
    type: 'reporting:consent-agree',
    version: reporting.CONSENT_VERSION,
  });
  assert.equal(ok.consented, true);
  assert.equal(background.localData.reportingConsent.version, reporting.CONSENT_VERSION);
  assert.equal(Number.isFinite(Date.parse(background.localData.reportingConsent.agreedAt)), true);
});

test('clears the local sent log and deletion record without touching the endpoint', async () => {
  const background = await createBackground({
    local: {
      activityLog: [{ event: { id: 'evt-1' }, sentAt: 'now' }],
      activityDeletion: { requestedAt: 'now', eventIds: ['evt-1'], count: 1 },
    },
  });
  const response = await background.send({ type: 'reporting:clear-log' }, optionsSender);
  assert.equal(response.cleared, true);
  assert.equal(background.localData.activityLog, undefined);
  assert.equal(background.localData.activityDeletion, undefined);
  assert.equal(background.fetchCalls.length, 0);
});

test('existing PiP content scripts still relay only settings messages', async () => {
  const posted = [];
  const messageHandlers = [];
  const window = {
    addEventListener: (type, handler) => { if (type === 'message') messageHandlers.push(handler); },
    postMessage: (message) => posted.push(message),
  };
  install(window, { storage: { local: {} } }, {
    loadSettings: async () => ({ size: 6 }),
    saveSettings: async () => {},
  });
  await messageHandlers[0]({
    source: window,
    data: { type: 'captionpip:settings-request', nonce: 'n1' },
  });
  assert.deepEqual(posted, [{
    type: 'captionpip:settings',
    nonce: 'n1',
    settings: { size: 6 },
  }]);
});

test('activity content installer ignores unsupported hosts', () => {
  const root = {
    location: { href: 'https://example.test/', hostname: 'example.test' },
    document: {},
  };
  assert.equal(installActivity(root, reporting, {}), null);
});
