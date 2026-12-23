const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('does not return the asynchronous PiP startup promise to script injection', () => {
  const source = fs.readFileSync(require.resolve('../pip.js'), 'utf8');
  const result = vm.runInNewContext(source, {
    window: { documentPictureInPicture: null },
    location: { hostname: 'example.com' },
    document: { querySelector: () => null },
    console: { warn: () => {}, error: () => {} },
  });

  assert.equal(result, undefined);
});

test('tries to open Full mode directly without showing the page prompt', () => {
  const source = fs.readFileSync(require.resolve('../pip.js'), 'utf8');
  const calls = [];
  const attached = [];
  const video = {};
  const createElement = () => {
    const handlers = new Map();
    const element = {
      handlers,
      textContent: '',
      append: () => {},
      attachShadow: () => ({ append: () => {} }),
      addEventListener: (type, handler) => handlers.set(type, handler),
      setAttribute: () => {},
      remove: () => {},
    };
    return element;
  };
  const document = {
    pictureInPictureElement: null,
    querySelector: () => video,
    createElement,
    documentElement: { append: (element) => attached.push(element) },
  };

  vm.runInNewContext(source, {
    window: {
      documentPictureInPicture: {
        requestWindow: () => {
          calls.push('requestWindow');
          return new Promise(() => {});
        },
      },
    },
    document,
    location: { hostname: 'www.youtube.com' },
    CaptionPiPSettings: { waitForInitialSettings: () => new Promise(() => {}) },
    console: { warn: () => {}, error: () => {} },
  });

  assert.deepEqual(calls, ['requestWindow']);
  assert.deepEqual(attached, []);
});

test('shows a single Full-mode retry button only when direct opening fails', async () => {
  const source = fs.readFileSync(require.resolve('../pip.js'), 'utf8');
  const elements = [];
  const attached = [];
  const video = {};
  let requestCount = 0;
  const createElement = () => {
    const handlers = new Map();
    const element = {
      handlers,
      textContent: '',
      append: () => {},
      attachShadow: () => ({ append: () => {} }),
      addEventListener: (type, handler) => handlers.set(type, handler),
      setAttribute: () => {},
      remove: () => {},
    };
    elements.push(element);
    return element;
  };
  const document = {
    pictureInPictureElement: null,
    getElementById: () => attached[0],
    querySelector: () => video,
    createElement,
    documentElement: { append: (element) => attached.push(element) },
  };

  const context = {
    window: {
      documentPictureInPicture: {
        requestWindow: async () => {
          requestCount++;
          if (requestCount > 1) return new Promise(() => {});
          throw Object.assign(new Error('User activation required'), { name: 'NotAllowedError' });
        },
      },
    },
    document,
    location: { hostname: 'www.youtube.com' },
    CaptionPiPSettings: { waitForInitialSettings: () => new Promise(() => {}) },
    console: { warn: () => {}, error: () => {} },
  };
  vm.runInNewContext(source, context);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(attached.length, 1);
  assert.equal(elements.some((element) => element.textContent === 'Open Full PiP'), true);
  assert.equal(elements.some((element) => element.textContent === 'Full mode'), false);
  vm.runInNewContext(source, context);
  assert.equal(requestCount, 2);
});

test('clears the Full-mode PiP document title instead of exposing the source URL', async () => {
  const source = fs.readFileSync(require.resolve('../pip.js'), 'utf8');
  const elements = [];
  const video = {};
  const pipDocument = {
    title: 'https://example.test/watch',
    head: { append: () => {} },
    createElement: () => ({ textContent: '' }),
  };
  const createElement = () => {
    const handlers = new Map();
    const element = {
      handlers,
      textContent: '',
      append: () => {},
      attachShadow: () => ({ append: () => {} }),
      addEventListener: (type, handler) => handlers.set(type, handler),
      setAttribute: () => {},
      remove: () => {},
    };
    elements.push(element);
    return element;
  };

  vm.runInNewContext(source, {
    window: {
      documentPictureInPicture: {
        requestWindow: async () => ({ document: pipDocument }),
      },
    },
    document: {
      pictureInPictureElement: null,
      querySelector: () => video,
      createElement,
      documentElement: { append: () => {} },
    },
    location: { hostname: 'www.youtube.com' },
    CaptionPiPSettings: { waitForInitialSettings: () => new Promise(() => {}) },
    console: { warn: () => {}, error: () => {} },
  });

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(pipDocument.title, '');
});

test('starts PiP before loading settings and sends settings into the page', async () => {
  let listener;
  const calls = [];
  const order = [];
  const storedSettings = { size: 8, color: '#ffff00', background: '#000', position: 'top' };
  const previousWindow = global.window;
  const previousCustomEvent = global.CustomEvent;
  const dispatched = [];
  global.chrome = {
    action: {
      onClicked: {
        addListener: (handler) => {
          listener = handler;
        },
      },
    },
    storage: {
      local: {
        get: async (key) => {
          order.push(`storage:${key}`);
          return { captionpipSettings: storedSettings };
        },
      },
    },
    scripting: {
      executeScript: async (details) => {
        order.push(`script:${details.world}`);
        calls.push(details);
        if (details.func) {
          details.func(...details.args);
        }
      },
    },
  };
  global.window = { dispatchEvent: (event) => dispatched.push(event) };
  global.CustomEvent = class {
    constructor(type, options) {
      this.type = type;
      this.detail = options.detail;
    }
  };

  delete require.cache[require.resolve('../background.js')];
  require('../background.js');
  await listener({ id: 42 });

  assert.deepEqual(order, [
    'script:MAIN',
    'script:ISOLATED',
    'storage:captionpipSettings',
    'script:MAIN',
  ]);
  assert.deepEqual(calls[0], {
    target: { tabId: 42 },
    files: ['settings.js', 'media-controls.js', 'pip.js'],
    world: 'MAIN',
  });
  assert.deepEqual(calls[1], {
    target: { tabId: 42 },
    files: ['settings.js', 'content.js'],
    world: 'ISOLATED',
  });
  assert.equal(typeof calls[2].func, 'function');
  assert.deepEqual(calls[2].args, [{ settings: storedSettings, error: null }]);
  assert.equal(dispatched[0].type, 'captionpip:initial-settings');
  assert.equal(dispatched[0].detail.error, null);
  assert.equal(dispatched[0].detail.settings.size, storedSettings.size);
  assert.equal(dispatched[0].detail.settings.color, storedSettings.color);

  delete global.chrome;
  if (previousWindow === undefined) delete global.window;
  else global.window = previousWindow;
  if (previousCustomEvent === undefined) delete global.CustomEvent;
  else global.CustomEvent = previousCustomEvent;
});

test('passes null when no saved settings exist', async () => {
  let listener;
  const calls = [];
  global.chrome = {
    action: { onClicked: { addListener: (handler) => { listener = handler; } } },
    storage: { local: { get: async () => ({}) } },
    scripting: { executeScript: async (details) => calls.push(details) },
  };

  delete require.cache[require.resolve('../background.js')];
  require('../background.js');
  await listener({ id: 42 });

  assert.deepEqual(calls[2].args, [{ settings: null, error: null }]);
  delete global.chrome;
});

test('forwards storage errors to the PiP page', async () => {
  let listener;
  const calls = [];
  const originalWarn = console.warn;
  global.chrome = {
    action: { onClicked: { addListener: (handler) => { listener = handler; } } },
    storage: { local: { get: async () => { throw new Error('storage unavailable'); } } },
    scripting: { executeScript: async (details) => calls.push(details) },
  };

  delete require.cache[require.resolve('../background.js')];
  require('../background.js');
  console.warn = () => {};
  try {
    await listener({ id: 42 });
  } finally {
    console.warn = originalWarn;
  }

  assert.deepEqual(calls[2].args, [{ settings: null, error: 'storage unavailable' }]);
  delete global.chrome;
});
