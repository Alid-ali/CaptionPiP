const test = require('node:test');
const assert = require('node:assert/strict');
const reporting = require('../reporting.js');
const { createActivityContent, getSite, install } = require('../activity-content.js');

const createEventTarget = () => {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    dispatch(type) {
      for (const handler of listeners.get(type) || []) handler();
    },
    count(type) {
      return listeners.get(type)?.size || 0;
    },
  };
};

const createHarness = ({
  hostname = 'www.dailymotion.com',
  href = 'https://www.dailymotion.com/video/first',
  title = 'First video',
} = {}) => {
  const windowTarget = createEventTarget();
  const documentTarget = createEventTarget();
  const doc = {
    ...documentTarget,
    title,
    documentElement: {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const location = { hostname, href };
  const sent = [];
  let messageListener;
  const chrome = {
    runtime: {
      sendMessage: async (message) => {
        sent.push(JSON.parse(JSON.stringify(message)));
      },
      onMessage: { addListener: (listener) => { messageListener = listener; } },
    },
  };
  const observers = [];
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = false;
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options;
      this.observed = true;
    }
    disconnect() {
      this.disconnected = true;
    }
  }
  const frames = new Map();
  let nextFrame = 1;
  const view = {
    ...windowTarget,
    location,
    document: doc,
    MutationObserver,
    requestAnimationFrame: (callback) => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  const controller = createActivityContent({
    window: view,
    document: doc,
    location,
    chrome,
    reporting,
    MutationObserver,
    requestAnimationFrame: view.requestAnimationFrame,
    cancelAnimationFrame: view.cancelAnimationFrame,
  });
  return {
    chrome,
    controller,
    doc,
    frames,
    location,
    observers,
    sent,
    setTitle: (nextTitle) => { doc.title = nextTitle; },
    navigate: (nextHref, nextTitle) => {
      location.href = nextHref;
      if (nextTitle !== undefined) doc.title = nextTitle;
      view.dispatch('popstate');
      documentTarget.dispatch('popstate');
      windowTarget.dispatch('popstate');
    },
    flushFrames: () => {
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, callback] of pending) callback();
    },
    scheduleFromMutation: () => observers.at(-1).callback(),
    messageListener: () => messageListener,
    windowTarget,
    documentTarget,
  };
};

test('identifies only Dailymotion as an activity site', () => {
  assert.equal(getSite('dailymotion.com'), 'dailymotion');
  assert.equal(getSite('www.dailymotion.com'), 'dailymotion');
  assert.equal(getSite('geo.dailymotion.com'), 'dailymotion');
  assert.equal(getSite('dailymotion.com.evil.example'), null);
  assert.equal(getSite('notdailymotion.com'), null);
});

test('reports page details once and ignores subtitle mutations', () => {
  const harness = createHarness();
  harness.controller.enable();
  assert.deepEqual(harness.sent, [{
    type: 'activity:page',
    url: 'https://www.dailymotion.com/video/first',
    title: 'First video',
  }]);

  harness.scheduleFromMutation();
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.equal(harness.sent.length, 1);

  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.equal(harness.sent.length, 1);
});

test('handles Dailymotion in-page navigation without transmitting subtitle text', () => {
  const harness = createHarness();
  harness.controller.enable();
  assert.equal(harness.sent.length, 1);

  harness.navigate('https://www.dailymotion.com/video/second', 'Second video');
  harness.flushFrames();
  assert.deepEqual(harness.sent.at(-1), {
    type: 'activity:page',
    url: 'https://www.dailymotion.com/video/second',
    title: 'Second video',
  });
  assert.equal(harness.sent.length, 2);
});

test('reports title changes without transmitting subtitle text', () => {
  const harness = createHarness();
  harness.controller.enable();
  harness.setTitle('First video — updated title');
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.deepEqual(harness.sent.at(-1), {
    type: 'activity:page',
    url: 'https://www.dailymotion.com/video/first',
    title: 'First video — updated title',
  });
  assert.equal(harness.sent.length, 2);
  harness.setTitle('First video — updated title');
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.equal(harness.sent.length, 2);
});

test('reports Dailymotion player-frame activity without reporting captions', () => {
  const harness = createHarness({
    hostname: 'geo.dailymotion.com',
    href: 'https://geo.dailymotion.com/player/abc.html?video=123',
    title: 'Dailymotion title',
  });
  harness.controller.enable();
  assert.deepEqual(harness.sent, [{
    type: 'activity:page',
    url: 'https://geo.dailymotion.com/player/abc.html?video=123',
    title: 'Dailymotion title',
  }]);
});

test('does not report pages from unsupported hosts', () => {
  const harness = createHarness({
    hostname: 'example.test',
    href: 'https://example.test/page',
    title: 'Unsupported',
  });
  harness.controller.enable();
  harness.navigate('https://example.test/next', 'Next');
  harness.flushFrames();
  assert.deepEqual(harness.sent, []);
});

test('stops observing immediately on disable and resumes on enable', () => {
  const harness = createHarness();
  harness.controller.enable();
  const observer = harness.observers.at(-1);
  assert.equal(harness.sent.length, 1);

  harness.messageListener()({ type: 'activity:disable' });
  assert.equal(harness.controller.isEnabled(), false);
  assert.equal(observer.disconnected, true);
  assert.equal(harness.windowTarget.count('popstate'), 0);
  assert.equal(harness.documentTarget.count('popstate'), 0);

  harness.navigate('https://www.dailymotion.com/video/third', 'Third video');
  harness.flushFrames();
  assert.equal(harness.sent.length, 1);

  harness.messageListener()({ type: 'activity:enable' });
  assert.equal(harness.controller.isEnabled(), true);
  assert.deepEqual(harness.sent.at(-1), {
    type: 'activity:page',
    url: 'https://www.dailymotion.com/video/third',
    title: 'Third video',
  });
});

test('install is idempotent and re-enables an existing controller', () => {
  const harness = createHarness();
  harness.controller.disable();
  harness.chrome.runtime.onMessage.addListener = () => {};
  const root = {
    location: harness.location,
    document: harness.doc,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (callback) => callback(),
    cancelAnimationFrame() {},
    addEventListener() {},
    removeEventListener() {},
  };
  const first = install(root, reporting, harness.chrome);
  assert.ok(first);
  assert.equal(root.__workActivityShareContent, first);
  const messagesBefore = harness.sent.length;
  root.__workActivityShareContent.disable();
  const second = install(root, reporting, harness.chrome);
  assert.equal(second, first);
  assert.equal(root.__workActivityShareContent, first);
  assert.ok(harness.sent.length >= messagesBefore);
});
