// The README's copy-paste bookmarklet must be exactly bookmarklet/bookmarklet-condensed.js (the tested one).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const condensed = fs.readFileSync(path.join(root, 'bookmarklet/bookmarklet-condensed.js'), 'utf8').trim();

test('README bookmarklet matches bookmarklet-condensed.js', () => {
    const blocks = [...readme.matchAll(/```[a-z]*\n(javascript:[^\n]*)\n```/g)].map((m) => m[1].trim());
    assert.strictEqual(blocks.length, 1, 'expected exactly one javascript: code block in README.md');
    assert.strictEqual(blocks[0], condensed);
});

test('bookmarklet stays a single line that fits in a bookmark URL', () => {
    assert.ok(!condensed.includes('\n'));
    assert.ok(condensed.startsWith('javascript:'));
    assert.ok(condensed.length < 2000, `bookmarklet is ${condensed.length} chars`);
});

test('README documents the speed-step shortcuts and where to change them', () => {
    assert.match(readme, /Alt\+Shift\+S/);
    assert.match(readme, /Alt\+Shift\+Period/);
    assert.match(readme, /Alt\+Shift\+Comma/);
    assert.match(readme, /Alt\+Shift\+0/);
    assert.match(readme, /chrome:\/\/extensions\/shortcuts/);
    assert.match(readme, /0\.25/);
    assert.match(readme, /No video/);
});

test('README documents open shadow roots, same-origin iframes, and the limits', () => {
    assert.match(readme, /open shadow/i);
    assert.match(readme, /same-origin iframe/i);
    assert.match(readme, /closed shadow/i);
    assert.match(readme, /cross-origin/i);
    assert.match(readme, /YouTube/);
    assert.match(readme, /host permission/i);
    assert.match(readme, /allFrames/);
    assert.match(readme, /bookmarklet only sees/i);
});

test('README documents the toolbar popup instead of the in-page prompt', () => {
    assert.match(readme, /popup/i);
    assert.match(readme, /No video on this page/);
    assert.match(readme, /1\.25/);
    assert.match(readme, /1\.75/);
    assert.match(readme, /2\.5/);
    assert.match(readme, /demo\/popup\.png/);
    assert.match(readme, /demo\/popup-no-video\.png/);
    assert.doesNotMatch(readme, /toolbar prompt is unchanged/i);
    assert.doesNotMatch(readme, /old in-page prompt/i);
    assert.doesNotMatch(readme, /screenshot800\.png/);
});

test('README documents the options page', () => {
    assert.match(readme, /## Options/);
    assert.match(readme, /0\.05/);
    assert.match(readme, /0\.1/);
    assert.match(readme, /0\.5/);
    assert.match(readme, /0\.0625/);
    assert.match(readme, /chrome\.storage\.sync/);
    assert.match(readme, /storage/);
    assert.match(readme, /demo\/options\.png/);
    assert.match(readme, /npm run screenshots/);
    assert.match(readme, /Popup presets/);
    assert.match(readme, /Restore defaults/);
    assert.match(readme, /comma/i);
});
