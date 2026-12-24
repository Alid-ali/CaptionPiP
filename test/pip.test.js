const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const pipScript = fs.readFileSync(require.resolve('../pip.js'), 'utf8');

test('opens native Dailymotion PiP only after an in-page button click', async () => {
  const selectors = [];
  let pipRequests = 0;
  let documentPiPRequests = 0;
  const elements = [];
  const element = () => {
    const listeners = {};
    const created = {
      addEventListener(type, listener) { listeners[type] = listener; },
      append() {},
      appendChild() {},
      attachShadow: element,
      classList: { add() {}, remove() {} },
      click() { listeners.click?.(); },
      remove() {},
      setAttribute() {},
      textContent: '',
    };
    elements.push(created);
    return created;
  };
  const video = {
    requestPictureInPicture: async () => {
      pipRequests += 1;
    },
  };
  const document = {
    pictureInPictureElement: null,
    getElementById: () => null,
    querySelector: (selector) => {
      selectors.push(selector);
      return video;
    },
    createElement: element,
    documentElement: element(),
    addEventListener() {},
  };
  const window = {
    documentPictureInPicture: {
      requestWindow: async () => {
        documentPiPRequests += 1;
        throw new DOMException('User activation required.', 'NotAllowedError');
      },
    },
  };

  vm.runInNewContext(pipScript, {
    window,
    document,
    location: { hostname: 'www.dailymotion.com' },
    CaptionPiPSettings: { waitForInitialSettings: () => Promise.resolve({}) },
    console: { warn() {} },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(selectors, ['video']);
  assert.equal(pipRequests, 0);
  assert.equal(documentPiPRequests, 0);
  const pipButton = elements.find((created) => created.textContent === 'Open PiP');
  assert.ok(pipButton);
  pipButton.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pipRequests, 1);
  assert.equal(documentPiPRequests, 0);
});
