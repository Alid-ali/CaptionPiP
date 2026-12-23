const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const runChrome = (args) => execFileSync(process.env.ComSpec, [
  '/d',
  '/s',
  '/c',
  ['npx', '-y', '--package', 'chrome-devtools-mcp@latest', 'chrome-devtools', ...args].join(' '),
], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });

test('PiP window exposes caption customization controls', () => {
  const pages = runChrome(['list_pages']);
  const pageIds = [...pages.matchAll(/^(\d+): about:blank/gm)].map((match) => Number(match[1]));
  let result;
  for (const pageId of pageIds) {
    const output = runChrome([
      'evaluate_script',
      '--sourcePath',
      'test/chrome-check-pip-settings.js',
      '--pageId',
      String(pageId),
      '--output-format',
      'json',
    ]);
    const wrapper = JSON.parse(output);
    result = JSON.parse(wrapper.message.match(/```json\n([\s\S]+)\n```/)?.[1]);
    if (result.settings) break;
  }

  assert.deepEqual(result, {
    settings: true,
    size: true,
    color: true,
    background: true,
    position: true,
    opacity: true,
    volumeBoost: true,
    shortcuts: true,
    speed: true,
    screenshot: true,
    seekBar: true,
    seekBackward: true,
    seekForward: true,
    skipAd: true,
  });
});
