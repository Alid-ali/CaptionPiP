const test = require('node:test');
const assert = require('node:assert/strict');

const media = (() => {
  try {
    return require('../media-controls.js');
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND' && error.message.includes('../media-controls.js')) return {};
    throw error;
  }
})();

const mediaFunction = (name) => {
  assert.equal(typeof media[name], 'function', `${name} must be implemented`);
  return media[name];
};

const createAudioWindow = () => {
  const calls = [];
  const contexts = [];
  class AudioContext {
    constructor() {
      this.destination = {};
      this.state = 'suspended';
      this.gain = { gain: { value: 1 } };
      contexts.push(this);
      calls.push('construct');
    }

    async resume() {
      calls.push('resume');
      this.state = 'running';
    }

    createGain() {
      calls.push('gain');
      this.gain.connect = () => calls.push('connect-destination');
      return this.gain;
    }

    createMediaElementSource(video) {
      calls.push(`source:${video.name}`);
      return { connect: () => calls.push(`connect:${video.name}`) };
    }
  }

  return { window: { AudioContext, URL }, calls, contexts };
};

const createVideo = (name, currentSrc = 'https://example.test/video.mp4', mediaKeys = null) => ({
  name,
  currentSrc,
  mediaKeys,
});

test('boosts same-origin video only after AudioContext resumes', async () => {
  const { window, calls, contexts } = createAudioWindow();
  const controller = mediaFunction('createVolumeBoostController')(window, 'https://example.test');
  await controller.setVideo(createVideo('main'));
  await controller.setPercent(200);

  assert.ok(calls.indexOf('resume') < calls.indexOf('source:main'));
  assert.equal(contexts[0].gain.gain.value, 2);
});

test('rejects cross-origin and DRM video before creating an audio source', async () => {
  for (const video of [
    createVideo('cross-origin', 'https://media.example.net/video.mp4'),
    createVideo('protected', 'https://example.test/video.mp4', {}),
  ]) {
    const { window, calls } = createAudioWindow();
    const controller = mediaFunction('createVolumeBoostController')(window, 'https://example.test');
    await controller.setVideo(video);

    await assert.rejects(controller.setPercent(300), /unavailable/i);
    assert.equal(calls.some((call) => call.startsWith('source:')), false);
  }
});

test('routes replacement video through the active gain setting', async () => {
  const { window, calls, contexts } = createAudioWindow();
  const controller = mediaFunction('createVolumeBoostController')(window, 'https://example.test');
  await controller.setVideo(createVideo('first'));
  await controller.setPercent(250);
  await controller.setVideo(createVideo('next'));

  assert.ok(calls.includes('source:next'));
  assert.equal(contexts[0].gain.gain.value, 2.5);
});

test('resets an active gain graph to normal volume', async () => {
  const { window, contexts } = createAudioWindow();
  const controller = mediaFunction('createVolumeBoostController')(window, 'https://example.test');
  await controller.setVideo(createVideo('main'));
  await controller.setPercent(300);
  controller.reset();

  assert.equal(contexts[0].gain.gain.value, 1);
});

test('cycles playback rates and wraps from the fastest speed', () => {
  const nextPlaybackRate = mediaFunction('nextPlaybackRate');

  assert.equal(nextPlaybackRate(1), 1.25);
  assert.equal(nextPlaybackRate(3), 5);
  assert.equal(nextPlaybackRate(5), 1);
});

test('reports rejected playback requests from the PiP control', async () => {
  const togglePlayback = mediaFunction('togglePlayback');
  const failure = new Error('Playback was denied');
  let playCalls = 0;
  let reportedError;
  const video = {
    paused: true,
    play: async () => {
      playCalls++;
      throw failure;
    },
    pause: () => assert.fail('must not pause a paused video'),
  };

  await togglePlayback(video, (error) => { reportedError = error; });

  assert.equal(playCalls, 1);
  assert.equal(reportedError, failure);
});

test('pauses active video from the PiP playback control', async () => {
  const togglePlayback = mediaFunction('togglePlayback');
  let pauseCalls = 0;
  const video = {
    paused: false,
    play: () => assert.fail('must not play an active video'),
    pause: () => { pauseCalls++; },
  };

  await togglePlayback(video, (error) => assert.fail(error));

  assert.equal(pauseCalls, 1);
});

test('reads only visible caption lines', () => {
  const getVisibleText = mediaFunction('getVisibleText');
  const lines = [
    { textContent: 'Stale subtitle', checkVisibility: () => false },
    { textContent: 'Current subtitle', checkVisibility: () => true },
  ];
  const visibleRoot = {
    checkVisibility: () => true,
    querySelectorAll: () => lines,
  };
  const hiddenRoot = {
    checkVisibility: () => false,
    querySelectorAll: () => lines,
  };

  assert.equal(getVisibleText(visibleRoot, '.caption'), 'Current subtitle');
  assert.equal(getVisibleText(hiddenRoot, '.caption'), '');
});

test('clears transient status after its timer expires', () => {
  const createTransientStatus = mediaFunction('createTransientStatus');
  const callbacks = new Map();
  let nextTimer = 0;
  const status = { textContent: '' };
  const view = {
    setTimeout: (callback) => {
      const id = ++nextTimer;
      callbacks.set(id, callback);
      return id;
    },
    clearTimeout: (id) => callbacks.delete(id),
  };
  const setStatus = createTransientStatus(status, view);

  setStatus('Screenshot saved.');
  assert.equal(status.textContent, 'Screenshot saved.');
  callbacks.get(1)();
  assert.equal(status.textContent, '');
});

test('adjusts media volume in five-percent steps and clamps at zero and one', () => {
  const adjustVolume = mediaFunction('adjustVolume');
  const video = { volume: 0.5 };

  assert.equal(adjustVolume(video, 1), 0.55);
  assert.equal(adjustVolume(video, -1), 0.5);
  video.volume = 1;
  assert.equal(adjustVolume(video, 1), 1);
  video.volume = 0;
  assert.equal(adjustVolume(video, -1), 0);
});

test('seeks video by an offset and clamps to its duration', () => {
  const seekVideo = mediaFunction('seekVideo');
  const video = { currentTime: 30, duration: 100 };

  assert.equal(seekVideo(video, 10), 40);
  assert.equal(seekVideo(video, -10), 30);
  video.currentTime = 5;
  assert.equal(seekVideo(video, -10), 0);
  video.currentTime = 95;
  assert.equal(seekVideo(video, 10), 100);
});

test('clicks the first visible enabled element and skips hidden matches', () => {
  const clickFirstAvailable = mediaFunction('clickFirstAvailable');
  const clicked = [];
  const elements = [
    { isConnected: true, disabled: false, checkVisibility: () => false, click: () => clicked.push('hidden') },
    { isConnected: true, disabled: false, checkVisibility: () => true, click: () => clicked.push('visible') },
    { isConnected: true, disabled: true, checkVisibility: () => true, click: () => clicked.push('disabled') },
  ];

  assert.equal(clickFirstAvailable(elements), true);
  assert.deepEqual(clicked, ['visible']);
  assert.equal(clickFirstAvailable(elements.slice(0, 1)), false);
});

test('finds an available native control even when YouTube fades it between interactions', () => {
  const findFirstAvailable = mediaFunction('findFirstAvailable');
  const unavailable = { isConnected: true, disabled: false, checkVisibility: () => false };
  const faded = {
    isConnected: true,
    disabled: false,
    checkVisibility: ({ opacityProperty }) => !opacityProperty,
  };
  const ariaDisabled = { ...faded, getAttribute: () => 'true' };

  assert.equal(findFirstAvailable([unavailable, faded]), faded);
  assert.equal(findFirstAvailable([{ ...faded, disabled: true }]), undefined);
  assert.equal(findFirstAvailable([ariaDisabled]), undefined);
});

test('moves the real native control into PiP and restores it to its source', () => {
  const moveElementToDocument = mediaFunction('moveElementToDocument');
  const calls = [];
  const nativeButton = { ownerDocument: { createComment: () => marker } };
  const marker = {
    isConnected: true,
    replaceWith: (element) => calls.push(['restore', element]),
    remove: () => calls.push(['remove-marker']),
  };
  const targetDocument = {
    adoptNode: (element) => {
      calls.push(['adopt', element]);
      return element;
    },
  };
  const target = { append: (element) => calls.push(['append', element]) };
  nativeButton.before = (element) => calls.push(['mark', element]);
  nativeButton.remove = () => calls.push(['remove-button']);

  const restore = moveElementToDocument(nativeButton, targetDocument, target);

  assert.deepEqual(calls, [
    ['mark', marker],
    ['adopt', nativeButton],
    ['append', nativeButton],
  ]);
  restore();
  assert.deepEqual(calls[3], ['restore', nativeButton]);
});

test('clicks YouTube controls hidden only by opacity in the source player', () => {
  const clickFirstAvailable = mediaFunction('clickFirstAvailable');
  const clicked = [];
  const fadedControl = {
    isConnected: true,
    disabled: false,
    checkVisibility: ({ opacityProperty }) => !opacityProperty,
    click: () => clicked.push('faded'),
  };
  const visibleControl = {
    isConnected: true,
    disabled: false,
    checkVisibility: () => true,
    click: () => clicked.push('visible'),
  };

  assert.equal(clickFirstAvailable([fadedControl, visibleControl]), true);
  assert.deepEqual(clicked, ['visible']);
  assert.equal(clickFirstAvailable([fadedControl]), true);
  assert.deepEqual(clicked, ['visible', 'faded']);
});

test('navigates through the YouTube player API when available', () => {
  const navigateYouTubePlayer = mediaFunction('navigateYouTubePlayer');
  const actions = [];
  const player = {
    getPlaylist: () => ['first', 'second'],
    previousVideo: () => actions.push('previous'),
    nextVideo: () => actions.push('next'),
  };

  assert.equal(navigateYouTubePlayer(player, 'previous'), true);
  assert.equal(navigateYouTubePlayer(player, 'next'), true);
  assert.equal(navigateYouTubePlayer({}, 'next'), false);
  assert.deepEqual(actions, ['previous', 'next']);
});

test('restarts the current video when YouTube has no previous playlist item', () => {
  const navigateYouTubePlayer = mediaFunction('navigateYouTubePlayer');
  let previousCalls = 0;
  const player = {
    getPlaylist: () => [],
    previousVideo: () => { previousCalls++; },
  };
  const video = { currentTime: 42 };

  assert.equal(navigateYouTubePlayer(player, 'previous', video), true);
  assert.equal(video.currentTime, 0);
  assert.equal(previousCalls, 0);
});

const createCaptureDocument = (toBlob) => {
  const calls = [];
  const blob = { type: 'image/png' };
  const canvas = {
    getContext: (type) => type === '2d' ? {
      drawImage: (...args) => calls.push(['drawImage', ...args]),
    } : null,
    toBlob,
  };
  const anchor = {
    click: () => calls.push(['click']),
    remove: () => calls.push(['remove']),
  };
  const timers = [];
  return {
    calls,
    timers,
    blob,
    anchor,
    document: {
      body: {
        append: (node) => calls.push(['append', node]),
      },
      createElement: (name) => name === 'canvas' ? canvas : anchor,
      defaultView: { setTimeout: (callback) => timers.push(callback) },
    },
  };
};

test('downloads the active video frame as a PNG', async () => {
  const { calls, timers, blob, anchor, document } = createCaptureDocument((callback) => callback(blob));
  const revoked = [];
  const URL = {
    createObjectURL: (value) => {
      assert.equal(value, blob);
      return 'blob:captionpip-frame';
    },
    revokeObjectURL: (value) => revoked.push(value),
  };
  const video = { readyState: 2, videoWidth: 1280, videoHeight: 720 };

  await mediaFunction('captureVideoFrame')(video, document, URL);

  assert.deepEqual(calls[0], ['drawImage', video, 0, 0, 1280, 720]);
  assert.match(anchor.download, /^captionpip-\d+\.png$/);
  assert.equal(anchor.target, '_blank');
  assert.equal(anchor.href, 'blob:captionpip-frame');
  assert.ok(calls.some(([action]) => action === 'click'));
  assert.ok(calls.some(([action]) => action === 'remove'));
  timers[0]();
  assert.deepEqual(revoked, ['blob:captionpip-frame']);
});

test('downloads PiP video captures through the opener document', async () => {
  const pip = createCaptureDocument((callback) => callback({ type: 'image/png' }));
  const opener = createCaptureDocument(() => {});
  const URL = { createObjectURL: () => 'blob:captionpip-frame', revokeObjectURL: () => {} };
  const video = { readyState: 2, videoWidth: 640, videoHeight: 360 };

  await mediaFunction('captureVideoFrame')(video, pip.document, URL, opener.document);

  assert.deepEqual(pip.calls[0], ['drawImage', video, 0, 0, 640, 360]);
  assert.equal(pip.calls.some(([action]) => action === 'append'), false);
  assert.equal(opener.calls.some(([action]) => action === 'append'), true);
  assert.equal(opener.calls.some(([action]) => action === 'click'), true);
});

test('rejects screenshot capture when no video frame is ready', async () => {
  const { document } = createCaptureDocument(() => {});
  const URL = { createObjectURL: () => assert.fail('must not create a download') };

  await assert.rejects(
    mediaFunction('captureVideoFrame')({ readyState: 1, videoWidth: 0, videoHeight: 0 }, document, URL),
    /frame is not ready/i,
  );
});

test('reports a canvas security failure instead of downloading a blank image', async () => {
  const { document, calls } = createCaptureDocument(() => {
    throw Object.assign(new Error('Canvas is tainted'), { name: 'SecurityError' });
  });
  const URL = { createObjectURL: () => assert.fail('must not create a download') };

  await assert.rejects(
    mediaFunction('captureVideoFrame')({ readyState: 2, videoWidth: 640, videoHeight: 360 }, document, URL),
    { name: 'SecurityError' },
  );
  assert.equal(calls.some(([action]) => action === 'click'), false);
});
