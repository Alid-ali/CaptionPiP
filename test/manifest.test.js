const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../manifest.json');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('is a Manifest V3 extension named CaptionPiP with no banned APIs', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'CaptionPiP');
  assert.equal(manifest.version, '0.6.0');
  assert.ok(manifest.description.length > 20);
  assert.ok(manifest.minimum_chrome_version);
  const serialized = JSON.stringify(manifest);
  assert.equal(serialized.includes('browser_action'), false);
  assert.equal(serialized.includes('background_page'), false);
  assert.equal(serialized.includes('"tabs"'), true);
  assert.equal(manifest.optional_permissions.includes('tabs'), true);
});

test('asks for sharing permissions at Start instead of installation', () => {
  assert.deepEqual(manifest.permissions.sort(), ['scripting', 'storage', 'webNavigation']);
  assert.deepEqual(manifest.optional_permissions, ['tabs', 'history']);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, [
    'https://backend.devtoollab.com/*',
    'https://*.youtube.com/*',
    'https://*.netflix.com/*',
    'https://*.dailymotion.com/*',
  ]);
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

test('uses only the Chrome MV3 service worker in the Chrome manifest', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.background.scripts, undefined);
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
  assert.match(html, /backend\.devtoollab\.com/);
  assert.match(html, /Not collected/);
  assert.match(html, /browser-reported online status/);
  assert.match(html, /browser and OS information/);
  assert.match(html, /last 7 days/);
  assert.match(html, /Dailymotion.*PiP/i);
  assert.match(html, /when you press Start sharing.*browser asks for tab\/history access/i);
  assert.doesNotMatch(html, /manager endpoint you configure/);
  const disclosure = read('options.html');
  assert.match(disclosure, /browser and OS information/);
  assert.match(disclosure, /last 7 days/);
  assert.match(disclosure, /when you press Start sharing.*reporting endpoint, YouTube, Netflix, and Dailymotion/i);
});

test('options no longer requests an endpoint from the user', () => {
  const html = read('options.html');
  assert.doesNotMatch(html, /id="endpoint"/);
  assert.match(html, /Manager reporting inbox \(backend\.devtoollab\.com\)/);
});

test('privacy notice and README cover exclusions, retention, YouTube, Netflix, and secrets', () => {
  const privacy = read('PRIVACY.md');
  const privacyHtml = read('privacy.html');
  const readme = read('README.md');
  for (const text of [privacy, privacyHtml]) {
    for (const pattern of [/incognito/i, /form inputs/i, /passwords/i, /cookies/i,
      /backend\.devtoollab\.com/i, /YouTube/, /Netflix/, /deletion request/i, /shared secret/i]) {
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
