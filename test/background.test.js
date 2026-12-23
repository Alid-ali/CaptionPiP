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
