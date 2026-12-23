const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../manifest.json');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('is a Manifest V3 extension named Work Activity Share with no banned APIs', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Work Activity Share');
  assert.equal(manifest.version, '0.5.1');
  assert.ok(manifest.description.length > 20);
  assert.ok(manifest.minimum_chrome_version);
  const serialized = JSON.stringify(manifest);
  assert.equal(serialized.includes('browser_action'), false);
  assert.equal(serialized.includes('background_page'), false);
  assert.equal(serialized.includes('"tabs"'), true);
  assert.equal(manifest.permissions.includes('tabs'), false);
});

test('declares only minimal required permissions and optional tabs/history/HTTPS access', () => {
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting', 'storage']);
  assert.deepEqual(manifest.optional_permissions, ['tabs', 'history']);
  assert.deepEqual(manifest.optional_host_permissions, [
    'https://webhook.site/*',
    'https://*.youtube.com/*',
    'https://*.netflix.com/*',
  ]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(JSON.stringify(manifest).includes('<all_urls>'), false);
});

test('exposes the popup, options page, privacy notice, and CaptionPiP shortcut', () => {
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.equal(manifest.options_ui.page, 'options.html');
  assert.equal(manifest.options_ui.open_in_tab, true);
  assert.equal(manifest.commands['open-captionpip'].suggested_key.default, 'Alt+P');
  assert.equal(manifest.commands._execute_action, undefined);
  for (const file of [
    'popup.html', 'popup.js', 'options.html', 'options.js', 'reporting.js',
    'activity.css', 'activity-content.js', 'privacy.html', 'PRIVACY.md', 'background.js',
  ]) {
    assert.equal(fs.existsSync(path.join(__dirname, '..', file)), true, file);
  }
});

test('supports Chrome service workers and Firefox MV3 background scripts', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.deepEqual(manifest.background.scripts, ['reporting.js', 'background.js']);
});

test('declares Firefox data collection as optional and requires consent', () => {
  assert.equal(manifest.browser_specific_settings.gecko.id, '@captionpip');
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, '153.0');
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ['none'],
  );
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.optional,
    ['browsingActivity', 'technicalAndInteraction', 'websiteContent'],
  );
});

test('extension pages use external scripts and styles only, with no inline handlers', () => {
  for (const file of ['popup.html', 'options.html', 'privacy.html']) {
    const html = read(file);
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, `${file} has inline script`);
    assert.equal(/\son[a-z]+\s*=/i.test(html), false, `${file} has inline handler`);
    assert.equal(/<style[\s>]/i.test(html), false, `${file} has inline style block`);
    assert.equal(/style\s*=/i.test(html), false, `${file} has inline style attribute`);
    assert.match(html, /<link rel="stylesheet" href="activity\.css">/);
  }
});

test('popup includes Start, Stop, ON badge, and first-use consent controls', () => {
  const html = read('popup.html');
  for (const id of [
    'consent-panel', 'consent-checkbox', 'consent-agree', 'sharing-panel',
    'start-sharing', 'stop-sharing', 'on-badge', 'sharing-status',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  assert.match(html, /What is shared/);
  assert.match(html, /Who receives it/);
  assert.match(html, /Retention/);
  assert.match(html, /webhook\.site/);
  assert.match(html, /Never collected in event data/);
  assert.match(html, /browser-reported online status/);
  assert.match(html, /browser and OS information/);
  assert.match(html, /last 7 days/);
  assert.match(html, /extra permission prompt for browsing history/);
  assert.doesNotMatch(html, /manager endpoint you configure/);
  const disclosure = read('options.html');
  assert.match(disclosure, /browser and OS information/);
  assert.match(disclosure, /last 7 days/);
  assert.match(disclosure, /extra permission prompt for browsing history/);
});

test('options no longer requests an endpoint from the user', () => {
  const html = read('options.html');
  assert.doesNotMatch(html, /id="endpoint"/);
  assert.match(html, /Manager reporting inbox \(webhook\.site\)/);
});

test('privacy notice and README cover exclusions, retention, YouTube, Netflix, and secrets', () => {
  const privacy = read('PRIVACY.md');
  const privacyHtml = read('privacy.html');
  const readme = read('README.md');
  for (const text of [privacy, privacyHtml]) {
    for (const pattern of [/incognito/i, /form inputs/i, /passwords/i, /cookies/i,
      /webhook\.site/i, /YouTube/, /Netflix/, /deletion request/i, /shared secret/i]) {
      assert.match(text, pattern);
    }
  }
  for (const text of [privacy, privacyHtml, read('popup.html'), read('options.html')]) {
    assert.match(text, /browser-reported online status/i);
    assert.match(text, /public IP address/i);
  }
  for (const text of [privacy, privacyHtml, readme]) {
    assert.match(text, /up to 200/i);
    assert.match(text, /last 7 days/i);
    assert.match(text, /page durations/i);
  }
  for (const pattern of [/Setup/i, /Load unpacked/i, /Start sharing/i, /deletion_request/i,
    /Idempotency-Key/i, /in-page navigation/i, /Netflix/, /shared secret/i]) {
    assert.match(readme, pattern);
  }
});
