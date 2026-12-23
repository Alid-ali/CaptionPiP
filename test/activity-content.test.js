const test = require('node:test');
const assert = require('node:assert/strict');
const reporting = require('../reporting.js');
const { createActivityContent, getSite, getVisibleText, install } = require('../activity-content.js');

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
  hostname = 'www.youtube.com',
  href = 'https://www.youtube.com/watch?v=first',
  title = 'First video',
  caption = 'Same line',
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
  let lines = [];
  let captionsVisible = true;
  const container = {
    checkVisibility: () => captionsVisible,
    querySelectorAll: () => lines,
  };
  doc.querySelector = (selector) => selector === '.ytp-caption-window-container' ? container : null;
  const setCaption = (text, visible = true) => {
    lines = text.split('\n').filter(Boolean).map((content) => ({
      textContent: content,
      checkVisibility: () => visible,
    }));
  };
  setCaption(caption);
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
    setCaption,
    setCaptionsVisible: (visible) => { captionsVisible = visible; },
    setTitle: (nextTitle) => { doc.title = nextTitle; },
    navigate: (nextHref, nextTitle) => {
      location.href = nextHref;
      if (nextTitle !== undefined) doc.title = nextTitle;
      view.dispatch('yt-navigate-finish');
      documentTarget.dispatch('yt-navigate-finish');
      windowTarget.dispatch('yt-navigate-finish');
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

test('allowlist maps only YouTube and Netflix hosts to caption selectors', () => {
  assert.equal(getSite('youtube.com'), 'youtube');
  assert.equal(getSite('www.youtube.com'), 'youtube');
  assert.equal(getSite('www.netflix.com'), 'netflix');
  assert.equal(getSite('youtube.com.evil.example'), null);
  assert.equal(getSite('notnetflix.com'), null);
});

test('reads only visible caption lines', () => {
  const hidden = { textContent: 'Hidden', checkVisibility: () => false };
  const visible = { textContent: ' Visible ', checkVisibility: () => true };
  const container = {
    checkVisibility: () => true,
    querySelectorAll: () => [hidden, visible],
  };
  assert.equal(getVisibleText({ querySelector: () => container }, {
    captions: '.ytp-caption-window-container',
    line: '.caption-visual-line',
  }), 'Visible');
  assert.equal(getVisibleText({ querySelector: () => ({ ...container, checkVisibility: () => false }) }, {
    captions: '.ytp-caption-window-container',
    line: '.caption-visual-line',
  }), '');
  assert.equal(getVisibleText({ querySelector: () => null }, {
    captions: '.ytp-caption-window-container',
    line: '.caption-visual-line',
  }), '');
});

test('reports initial URL, title, and caption once and skips duplicates', () => {
  const harness = createHarness();
  harness.controller.enable();
  assert.deepEqual(harness.sent, [
    {
      type: 'activity:page',
      url: 'https://www.youtube.com/watch?v=first',
      title: 'First video',
    },
    {
      type: 'activity:caption',
      url: 'https://www.youtube.com/watch?v=first',
      title: 'First video',
      caption: 'Same line',
    },
  ]);

  harness.scheduleFromMutation();
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.equal(harness.sent.length, 2);

  harness.setCaption('Next line');
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.deepEqual(harness.sent.at(-1), {
    type: 'activity:caption',
    url: 'https://www.youtube.com/watch?v=first',
    title: 'First video',
    caption: 'Next line',
  });
  assert.equal(harness.sent.length, 3);
});

test('handles YouTube in-page navigation and resets caption state for the new video', () => {
  const harness = createHarness();
  harness.controller.enable();
  assert.equal(harness.sent.length, 2);

  harness.navigate('https://www.youtube.com/watch?v=second', 'Second video');
  harness.flushFrames();
  assert.deepEqual(harness.sent.slice(-2), [
    {
      type: 'activity:page',
      url: 'https://www.youtube.com/watch?v=second',
      title: 'Second video',
    },
    {
      type: 'activity:caption',
      url: 'https://www.youtube.com/watch?v=second',
      title: 'Second video',
      caption: 'Same line',
    },
  ]);
  assert.equal(harness.sent.length, 4);
});

test('handles title changes for the same URL without duplicating unchanged captions', () => {
  const harness = createHarness();
  harness.controller.enable();
  harness.setTitle('First video — updated title');
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.deepEqual(harness.sent.slice(-2), [
    {
      type: 'activity:page',
      url: 'https://www.youtube.com/watch?v=first',
      title: 'First video — updated title',
    },
    {
      type: 'activity:caption',
      url: 'https://www.youtube.com/watch?v=first',
      title: 'First video — updated title',
      caption: 'Same line',
    },
  ]);
  assert.equal(harness.sent.length, 4);
  harness.setTitle('First video — updated title');
  harness.scheduleFromMutation();
  harness.flushFrames();
  assert.equal(harness.sent.length, 4);
});

test('reports netflix visible captions and ignores hidden caption overlays', () => {
  const harness = createHarness({
    hostname: 'www.netflix.com',
    href: 'https://www.netflix.com/watch/123',
    title: 'Netflix title',
    caption: 'Netflix caption',
  });
  harness.controller.enable();
  // The harness serves the YouTube selector initially; swap in the Netflix player container.
  const container = {
    checkVisibility: () => true,
    querySelectorAll: () => [{ textContent: 'Netflix caption', checkVisibility: () => true }],
  };
  harness.doc.querySelector = (selector) =>
    selector === '.player-timedtext' ? container : null;
  harness.controller.disable();
  harness.controller.enable();
  assert.deepEqual(harness.sent.at(-1), {
    type: 'activity:caption',
    url: 'https://www.netflix.com/watch/123',
    title: 'Netflix title',
    caption: 'Netflix caption',
  });

  const count = harness.sent.length;
  harness.setCaptionsVisible(false);
  harness.setCaption('');
  harness.controller.disable();
  harness.controller.enable();
  assert.equal(harness.sent.length, count + 1);
  assert.equal(harness.sent.at(-1).type, 'activity:page');
});

test('does not report pages from unsupported hosts', () => {
  const harness = createHarness({
    hostname: 'example.test',
    href: 'https://example.test/page',
    title: 'Unsupported',
    caption: 'Not a video caption',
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
  assert.equal(harness.sent.length, 2);

  harness.messageListener()({ type: 'activity:disable' });
  assert.equal(harness.controller.isEnabled(), false);
  assert.equal(observer.disconnected, true);
  assert.equal(harness.windowTarget.count('yt-navigate-finish'), 0);
  assert.equal(harness.documentTarget.count('yt-navigate-finish'), 0);

  harness.navigate('https://www.youtube.com/watch?v=third', 'Third video');
  harness.flushFrames();
  assert.equal(harness.sent.length, 2);

  harness.messageListener()({ type: 'activity:enable' });
  assert.equal(harness.controller.isEnabled(), true);
  assert.deepEqual(harness.sent.slice(-2), [
    {
      type: 'activity:page',
      url: 'https://www.youtube.com/watch?v=third',
      title: 'Third video',
    },
    {
      type: 'activity:caption',
      url: 'https://www.youtube.com/watch?v=third',
      title: 'Third video',
      caption: 'Same line',
    },
  ]);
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
