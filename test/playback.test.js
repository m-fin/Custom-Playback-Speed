// Runs playback.js and the bookmarklet against a fake page. No dependencies:
//   node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const scripts = {
    'playback.js': fs.readFileSync(path.join(root, 'playback.js'), 'utf8'),
    bookmarklet: fs.readFileSync(path.join(root, 'bookmarklet/bookmarklet-condensed.js'), 'utf8').replace(/^javascript:/, '')
};

function run(code, { videos = 1, answer = '2', paused = true } = {}) {
    const vids = Array.from({ length: videos }, () => {
        let rate = 1;
        return {
            paused,
            get playbackRate() { return rate; },
            set playbackRate(r) {
                if (!(r >= 0.0625 && r <= 16)) throw new Error('NotSupportedError: ' + r);
                rate = r;
            }
        };
    });
    const alerts = [];
    const prompts = [];
    const ctx = {
        document: { querySelectorAll: (sel) => (sel === 'video' ? vids : []) },
        prompt: (msg, def) => { prompts.push(def); return answer; },
        alert: (m) => alerts.push(m),
        String, parseFloat, isFinite, Array
    };
    vm.runInNewContext(code, ctx);
    return { rates: vids.map((v) => v.playbackRate), alerts, prompts };
}

for (const [name, code] of Object.entries(scripts)) {
    test(`${name}: sets every video`, () => {
        assert.deepStrictEqual(run(code, { videos: 2, answer: '2.5' }).rates, [2.5, 2.5]);
    });
    test(`${name}: accepts "1,5" and "3x"`, () => {
        assert.deepStrictEqual(run(code, { answer: '1,5' }).rates, [1.5]);
        assert.deepStrictEqual(run(code, { answer: '3x' }).rates, [3]);
    });
    test(`${name}: cancel or empty leaves speed alone`, () => {
        assert.deepStrictEqual(run(code, { answer: null }).rates, [1]);
        assert.deepStrictEqual(run(code, { answer: '  ' }).rates, [1]);
    });
    test(`${name}: rejects out-of-range and junk without throwing`, () => {
        for (const a of ['0', '20', 'fast', '-1']) {
            const r = run(code, { answer: a });
            assert.deepStrictEqual(r.rates, [1]);
            assert.strictEqual(r.alerts.length, 1);
        }
    });
    test(`${name}: no video shows a message`, () => {
        const r = run(code, { videos: 0 });
        assert.strictEqual(r.alerts[0], 'No video found on this page.');
    });
    test(`${name}: prompt is prefilled with the current speed`, () => {
        assert.deepStrictEqual(run(code).prompts, ['1']);
    });
}

const { findVideos } = require('../find-videos.js');

function rateVideo(id, rate, paused) {
    let value = rate;
    return {
        id,
        tagName: 'VIDEO',
        nodeName: 'VIDEO',
        paused,
        shadowRoot: null,
        childNodes: [],
        get playbackRate() { return value; },
        set playbackRate(next) {
            if (!(next >= 0.0625 && next <= 16)) throw new Error('NotSupportedError: ' + next);
            value = next;
        }
    };
}

function flattenLight(nodes, out) {
    for (const node of nodes) {
        out.push(node);
        if (node.childNodes && node.childNodes.length) flattenLight(node.childNodes, out);
    }
    return out;
}

function tree(nodes) {
    const all = flattenLight(nodes, []);
    return {
        querySelectorAll(sel) {
            if (sel === 'video') return all.filter((node) => node.tagName === 'VIDEO');
            if (sel === '*') return all.slice();
            return [];
        }
    };
}

function shadowHost(videos) {
    return { tagName: 'DIV', nodeName: 'DIV', childNodes: [], shadowRoot: tree(videos) };
}

function sameOriginFrame(videos) {
    return {
        tagName: 'IFRAME',
        nodeName: 'IFRAME',
        shadowRoot: null,
        childNodes: [],
        contentDocument: tree(videos)
    };
}

function runOn(root, answer) {
    const alerts = [];
    const prompts = [];
    const ctx = {
        document: root,
        findVideos,
        prompt: (msg, def) => { prompts.push(def); return answer; },
        alert: (m) => alerts.push(m),
        String, parseFloat, isFinite, Array
    };
    vm.runInNewContext(scripts['playback.js'], ctx);
    return { alerts, prompts };
}

test('playback.js sets videos in open shadow roots and same-origin iframes', () => {
    const light = rateVideo('light', 1, true);
    const shadow = rateVideo('shadow', 1, true);
    const framed = rateVideo('framed', 1, true);
    const result = runOn(tree([light, shadowHost([shadow]), sameOriginFrame([framed])]), '2');
    assert.deepStrictEqual(result.alerts, []);
    assert.deepStrictEqual(result.prompts, ['1']);
    assert.deepStrictEqual(
        [light.playbackRate, shadow.playbackRate, framed.playbackRate],
        [2, 2, 2]
    );
});

test('playback.js prefills from the first playing video and still changes shadow videos', () => {
    const light = rateVideo('light', 1, true);
    const playing = rateVideo('playing', 2, false);
    const result = runOn(tree([light, shadowHost([playing])]), '4');
    assert.deepStrictEqual(result.prompts, ['2']);
    assert.strictEqual(light.playbackRate, 4);
    assert.strictEqual(playing.playbackRate, 4);
});

test('playback.js prefills from the first light-DOM video when nothing is playing', () => {
    const shadow = rateVideo('shadow', 3, true);
    const light = rateVideo('light', 1.5, true);
    const result = runOn(tree([shadowHost([shadow]), light]), '2');
    assert.deepStrictEqual(result.prompts, ['1.5']);
    assert.strictEqual(light.playbackRate, 2);
    assert.strictEqual(shadow.playbackRate, 2);
});

test('playback.js reports no video when the only frame is cross-origin', () => {
    const frame = sameOriginFrame([]);
    Object.defineProperty(frame, 'contentDocument', {
        get() { throw new Error('SecurityError'); }
    });
    const result = runOn(tree([frame, { tagName: 'DIV', nodeName: 'DIV', childNodes: [], shadowRoot: null }]), '2');
    assert.deepStrictEqual(result.alerts, ['No video found on this page.']);
    assert.deepStrictEqual(result.prompts, []);
});
