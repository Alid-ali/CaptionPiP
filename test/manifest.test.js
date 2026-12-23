const test = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../manifest.json');

test('declares storage permission for saved caption settings', () => {
  assert.ok(manifest.permissions.includes('storage'));
});

test('uses only the Manifest V3 service worker background', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(Object.hasOwn(manifest.background, 'scripts'), false);
});
