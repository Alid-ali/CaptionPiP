const test = require('node:test');
const assert = require('node:assert/strict');
const reporting = require('../reporting.js');

test('uses a named, fixed destination and requests its origin', () => {
  assert.equal(reporting.CONSENT_VERSION, 4);
  assert.equal(reporting.DESTINATION_URL,
    'https://webhook.site/ca756cbd-418e-4d30-a0e1-8c478dd8cd3c');
  assert.equal(reporting.RECIPIENT_NAME, 'Manager reporting inbox');
  assert.equal(reporting.HISTORY_LOOKBACK_DAYS, 7);
  assert.deepEqual(reporting.REQUIRED_PERMISSIONS, ['tabs', 'history']);
  assert.deepEqual(reporting.requiredOrigins(reporting.DESTINATION_URL), [
    'https://webhook.site/*',
    'https://*.youtube.com/*',
    'https://*.netflix.com/*',
  ]);
});

test('accepts a secure endpoint and preserves its API path', () => {
  assert.equal(
    reporting.normalizeEndpoint(' https://manager.example/api/events '),
    'https://manager.example/api/events',
  );
});

test('rejects insecure, credential-bearing, query, fragment, and invalid endpoints', () => {
  for (const endpoint of [
    'http://manager.example/api',
    'https://user:password@manager.example/api',
    'https://manager.example/api?key=secret',
    'https://manager.example/api#token',
    'not a URL',
    '',
  ]) {
    assert.throws(() => reporting.normalizeEndpoint(endpoint));
  }
});

test('builds the endpoint and video-site permission origins', () => {
  assert.deepEqual(reporting.requiredOrigins('https://manager.example/api/events'), [
    'https://manager.example/*',
    'https://*.youtube.com/*',
    'https://*.netflix.com/*',
  ]);
});

test('rejects invalid endpoints before asking for permissions', () => {
  const calls = [];
  assert.throws(() => reporting.requestSharingPermissions(
    'http://manager.example/api',
    { request: (permissions) => calls.push(permissions) },
  ));
  assert.deepEqual(calls, []);
});

test('requests tab and history access plus the configured endpoint and caption-site origins', async () => {
  const calls = [];
  const granted = await reporting.requestSharingPermissions(
    'https://manager.example/api/events',
    {
      request: async (permissions) => {
        calls.push(permissions);
        return true;
      },
    },
  );
  assert.equal(granted, true);
  assert.deepEqual(calls, [{
    permissions: ['tabs', 'history'],
    origins: [
      'https://manager.example/*',
      'https://*.youtube.com/*',
      'https://*.netflix.com/*',
    ],
  }]);
});

test('reads only browser, OS, and language strings', () => {
  assert.deepEqual(reporting.getBrowserInfo({
    userAgent: 'Browser/1',
    platform: 'Example OS',
    language: 'en-US',
    hardwareConcurrency: 32,
  }), {
    userAgent: 'Browser/1',
    platform: 'Example OS',
    language: 'en-US',
  });
  assert.deepEqual(reporting.getBrowserInfo({ userAgent: 4, platform: null }), {
    userAgent: '',
    platform: '',
    language: '',
  });
});

test('requests Firefox data consent as a separate user permission', async () => {
  const calls = [];
  await reporting.requestSharingPermissions(
    'https://manager.example/api/events',
    { request: async () => true },
    {
      request: async (permissions) => {
        calls.push(permissions);
        return true;
      },
    },
  );
  assert.deepEqual(calls, [{
    data_collection: ['browsingActivity', 'technicalAndInteraction', 'websiteContent'],
  }]);
});

test('does not start sharing when any permission request is denied', async () => {
  const deniedTabs = await reporting.requestSharingPermissions(
    'https://manager.example/api/events',
    { request: async () => false },
  );
  assert.equal(deniedTabs, false);
  const deniedFirefox = await reporting.requestSharingPermissions(
    'https://manager.example/api/events',
    { request: async () => true },
    { request: async () => false },
  );
  assert.equal(deniedFirefox, false);
});

test('caption allowlist accepts only HTTPS YouTube and Netflix hosts', () => {
  for (const url of [
    'https://youtube.com/watch?v=abc',
    'https://www.youtube.com/watch?v=abc',
    'https://music.youtube.com/watch?v=abc',
    'https://netflix.com/watch/123',
    'https://www.netflix.com/watch/123',
  ]) {
    assert.equal(reporting.isAllowedCaptionUrl(url), true, url);
  }
  for (const url of [
    'http://www.youtube.com/watch?v=abc',
    'https://youtube.com.evil.example/watch',
    'https://notyoutube.com/watch',
    'https://netflix.com.evil.example/watch',
    'https://notnetflix.com/watch',
    'https://example.com/?next=https://youtube.com',
    'javascript:alert(1)',
    'not a url',
  ]) {
    assert.equal(reporting.isAllowedCaptionUrl(url), false, url);
  }
});

test('web URL check accepts HTTP and HTTPS only', () => {
  for (const url of ['http://example.test/a', 'https://example.test/a']) {
    assert.equal(reporting.isWebUrl(url), true, url);
  }
  for (const url of ['chrome://extensions', 'file:///tmp/a', 'javascript:alert(1)', 'data:text/plain,a', '']) {
    assert.equal(reporting.isWebUrl(url), false, url);
  }
});

test('exposes only browser-reported online status and coarse connection type', () => {
  assert.deepEqual(reporting.getNetworkDiagnostics({
    onLine: false,
    connection: {
      effectiveType: '4g',
      type: 'wifi',
      downlink: 80,
      rtt: 35,
    },
  }), {
    online: false,
    effectiveType: '4g',
  });
  assert.deepEqual(reporting.getNetworkDiagnostics({
    onLine: true,
    connection: { effectiveType: 'unknown' },
  }), { online: true });
  const unavailable = reporting.getNetworkDiagnostics({});
  assert.equal(unavailable, undefined);
  const event = reporting.createEvent('page_visit', {
    url: 'https://example.test/',
    title: 'Example',
    network: unavailable,
  }, 0, 'evt-no-network');
  assert.equal(Object.hasOwn(event, 'network'), false);
});

test('creates a versioned page-visit event with an ID, ISO timestamp, and safe URL', () => {
  assert.deepEqual(
    reporting.createEvent('page_visit', {
      url: 'https://reader:secret@video.example/watch?episode=2',
      title: 'Video page',
      network: { online: false, effectiveType: '3g' },
    }, 0, 'evt-1'),
    {
      version: 1,
      id: 'evt-1',
      type: 'page_visit',
      timestamp: '1970-01-01T00:00:00.000Z',
      url: 'https://video.example/watch?episode=2',
      title: 'Video page',
      network: { online: false, effectiveType: '3g' },
    },
  );
});

test('rejects network event fields beyond the approved coarse diagnostics', () => {
  assert.throws(() => reporting.createEvent('page_visit', {
    url: 'https://example.test/',
    title: 'Example',
    network: { online: true, ipAddress: '203.0.113.1' },
  }), /network diagnostics/i);
});

test('creates a versioned caption event with visible caption text', () => {
  const event = reporting.createEvent('caption', {
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video title',
    caption: 'Visible line',
  }, 0, 'evt-2');
  assert.deepEqual(event, {
    version: 1,
    id: 'evt-2',
    type: 'caption',
    timestamp: '1970-01-01T00:00:00.000Z',
    url: 'https://www.youtube.com/watch?v=abc',
    title: 'Video title',
    caption: 'Visible line',
  });

  test('creates browser-info events for the session URL', () => {
    assert.deepEqual(reporting.createEvent('browser_info', {
      url: 'about:session',
      title: 'Browser info',
      userAgent: 'Browser/1',
      platform: 'Example OS',
      language: 'en-US',
    }, 0, 'evt-browser'), {
      version: 1,
      id: 'evt-browser',
      type: 'browser_info',
      timestamp: '1970-01-01T00:00:00.000Z',
      url: 'about:session',
      title: 'Browser info',
      userAgent: 'Browser/1',
      platform: 'Example OS',
      language: 'en-US',
    });
  });

  test('normalizes duration and history event fields', () => {
    assert.equal(reporting.createEvent('page_duration', {
      url: 'https://video.example/watch',
      title: 'Video',
      durationMs: 1200.6,
    }, 0, 'evt-duration').durationMs, 1201);
    assert.equal(reporting.createEvent('page_duration', {
      url: 'https://video.example/watch',
      title: 'Video',
      durationMs: -2,
    }, 0, 'evt-duration-negative').durationMs, 0);
    assert.deepEqual(reporting.createEvent('history_entry', {
      url: 'https://www.youtube.com/watch?v=abc',
      title: 'Video',
      lastVisitTime: 1000,
      visitCount: 3,
    }, 0, 'evt-history'), {
      version: 1,
      id: 'evt-history',
      type: 'history_entry',
      timestamp: '1970-01-01T00:00:00.000Z',
      url: 'https://www.youtube.com/watch?v=abc',
      title: 'Video',
      lastVisitTime: '1970-01-01T00:00:01.000Z',
      visitCount: 3,
    });
  });
});

test('generates a non-empty event ID by default', () => {
  const event = reporting.createEvent('page_visit', {
    url: 'https://example.test/',
    title: 'Example',
  }, 0);
  assert.equal(typeof event.id, 'string');
  assert.ok(event.id.length > 0);
});

test('rejects unknown event types and malformed fields', () => {
  assert.throws(() => reporting.createEvent('history', {}, 0));
  assert.throws(() => reporting.createEvent('caption', { url: 'https://example.test', title: 'x', caption: 42 }, 0));
  assert.throws(() => reporting.createEvent('page_visit', { url: 'chrome://settings', title: 'x' }, 0));
  assert.throws(() => reporting.createEvent('page_visit', { url: 'https://example.test', title: 42 }, 0));
  assert.throws(() => reporting.createEvent('page_visit', null, 0));
});

test('creates a deduplicated deletion request for recorded event IDs', () => {
  assert.deepEqual(
    reporting.createDeletionRequest(['evt-1', 'evt-2', 'evt-1'], 0, 'del-1'),
    {
      version: 1,
      id: 'del-1',
      type: 'deletion_request',
      timestamp: '1970-01-01T00:00:00.000Z',
      eventIds: ['evt-1', 'evt-2'],
    },
  );
  assert.throws(() => reporting.createDeletionRequest([]));
  assert.throws(() => reporting.createDeletionRequest(['']));
  assert.throws(() => reporting.createDeletionRequest('evt-1'));
});

test('fingerprints identical events together and distinct events apart', () => {
  const base = reporting.createEvent('page_visit', {
    url: 'https://example.test/a',
    title: 'Example',
    network: { online: true, effectiveType: '4g' },
  }, 0, 'evt-1');
  const same = { ...base, id: 'evt-2', timestamp: '1970-01-01T00:00:01.000Z' };
  const otherUrl = { ...base, url: 'https://example.test/b' };
  const caption = { ...base, type: 'caption', caption: 'Hello' };
  const otherNetwork = { ...base, network: { online: false, effectiveType: '3g' } };
  assert.equal(reporting.eventFingerprint(base), reporting.eventFingerprint(same));
  assert.notEqual(reporting.eventFingerprint(base), reporting.eventFingerprint(otherUrl));
  assert.notEqual(reporting.eventFingerprint(base), reporting.eventFingerprint(caption));
  assert.notEqual(reporting.eventFingerprint(base), reporting.eventFingerprint(otherNetwork));
  assert.notEqual(
    reporting.eventFingerprint({ ...base, type: 'page_duration', durationMs: 1000 }),
    reporting.eventFingerprint({ ...base, type: 'page_duration', durationMs: 2000 }),
  );
  assert.notEqual(
    reporting.eventFingerprint({ ...base, type: 'history_entry', lastVisitTime: 'a' }),
    reporting.eventFingerprint({ ...base, type: 'history_entry', lastVisitTime: 'b' }),
  );
});
