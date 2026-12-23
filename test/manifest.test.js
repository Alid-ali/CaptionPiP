const test = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../manifest.json');

test('declares storage permission for saved caption settings', () => {
  assert.ok(manifest.permissions.includes('storage'));
});

test('supports Chrome service workers and Firefox MV3 background scripts', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.deepEqual(manifest.background.scripts, ['background.js']);
});

test('sets the Firefox desktop minimum while retaining data-collection metadata', () => {
  assert.equal(manifest.browser_specific_settings.gecko.id, '@captionpip');
  assert.equal(manifest.browser_specific_settings.gecko.strict_min_version, '153.0');
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ['none'],
  );
});
