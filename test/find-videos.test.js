// findVideos(root) walks open shadow roots and same-origin iframes.
// The fake DOM implements the real contract: querySelectorAll stays in the
// light tree, shadowRoot is null when closed, and contentDocument may throw.
const test = require('node:test');
const assert = require('node:assert');

const { findVideos } = require('../find-videos.js');

function video(id) {
    return { id: id, tagName: 'VIDEO', nodeName: 'VIDEO', shadowRoot: null, childNodes: [] };
}

function flattenLight(nodes, out) {
    for (const node of nodes) {
        out.push(node);
        if (node.childNodes && node.childNodes.length) flattenLight(node.childNodes, out);
    }
    return out;
}

// A document or shadow root. querySelectorAll does not enter shadow roots or frames.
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

function host(lightChildren, shadowChildren) {
    return {
        tagName: 'DIV',
        nodeName: 'DIV',
        childNodes: lightChildren || [],
        shadowRoot: tree(shadowChildren || [])
    };
}

function closedHost(hiddenVideo) {
    return {
        tagName: 'DIV',
        nodeName: 'DIV',
        childNodes: [],
        shadowRoot: null,
        closedContents: hiddenVideo
    };
}

function frame(children, options) {
    const node = { tagName: 'IFRAME', nodeName: 'IFRAME', shadowRoot: null, childNodes: [] };
    if (options && options.crossOrigin) {
        Object.defineProperty(node, 'contentDocument', {
            get() {
                throw new Error('SecurityError: Blocked a frame with origin "https://www.youtube.com"');
            }
        });
    } else {
        node.contentDocument = children ? tree(children) : null;
    }
    return node;
}

function ids(list) {
    return list.map((node) => node.id);
}

test('light-DOM videos stay in querySelectorAll order', () => {
    const a = video('a');
    const b = video('b');
    const c = video('c');
    const root = tree([
        { tagName: 'DIV', nodeName: 'DIV', shadowRoot: null, childNodes: [a] },
        b,
        { tagName: 'DIV', nodeName: 'DIV', shadowRoot: null, childNodes: [
            { tagName: 'DIV', nodeName: 'DIV', shadowRoot: null, childNodes: [c] }
        ] }
    ]);
    assert.deepStrictEqual(ids(root.querySelectorAll('video')), ['a', 'b', 'c']);
    assert.deepStrictEqual(ids(findVideos(root)), ['a', 'b', 'c']);
    assert.deepStrictEqual(ids(findVideos(root)), ['a', 'b', 'c']);
});

test('top-level light DOM comes before open shadow roots and same-origin iframes', () => {
    // host (and its shadow video) sits between two light-DOM videos on purpose.
    const a = video('a');
    const b = video('b');
    const nested = video('nested');
    const e = video('e');
    const c = video('c');
    const frameVideo = video('frame');
    const frameShadow = video('frame-shadow');
    const root = tree([
        a,
        host([
            // light child of the host is not a video; shadow holds the videos
        ], [
            b,
            host([], [nested]),
            e
        ]),
        c,
        frame([
            frameVideo,
            host([], [frameShadow])
        ])
    ]);
    assert.deepStrictEqual(ids(root.querySelectorAll('video')), ['a', 'c']);
    // Light videos keep today's order. Each shadow or frame then lists its own
    // light videos before videos nested inside it.
    assert.deepStrictEqual(ids(findVideos(root)), ['a', 'c', 'b', 'e', 'nested', 'frame', 'frame-shadow']);
});

test('a shadow host before the only light-DOM video does not become the first video', () => {
    const shadow = video('shadow');
    const light = video('light');
    const root = tree([host([], [shadow]), light]);
    assert.deepStrictEqual(ids(findVideos(root)), ['light', 'shadow']);
});

test('nested open shadow roots and a same-origin iframe are included when the page has no light-DOM video', () => {
    const inner = video('inner');
    const outer = video('outer');
    const framed = video('framed');
    const root = tree([
        host([], [
            outer,
            host([], [inner])
        ]),
        frame([framed])
    ]);
    assert.deepStrictEqual(ids(root.querySelectorAll('video')), []);
    assert.deepStrictEqual(ids(findVideos(root)), ['outer', 'inner', 'framed']);
});

test('a same-origin iframe inside an open shadow root is included', () => {
    const framed = video('framed');
    const beside = video('beside');
    const root = tree([
        host([], [
            frame([framed]),
            beside
        ])
    ]);
    assert.deepStrictEqual(ids(findVideos(root)), ['beside', 'framed']);
});

test('a cross-origin iframe that throws on contentDocument is skipped and does not hide later videos', () => {
    const later = video('later');
    const framed = video('framed');
    const root = tree([
        frame([video('hidden')], { crossOrigin: true }),
        frame([framed]),
        host([], [later])
    ]);
    assert.doesNotThrow(() => findVideos(root));
    assert.deepStrictEqual(ids(findVideos(root)), ['framed', 'later']);
});

test('closed shadow roots and unloaded iframes contribute nothing', () => {
    const hidden = video('hidden');
    const root = tree([
        closedHost(hidden),
        frame(null),
        video('light')
    ]);
    assert.strictEqual(root.querySelectorAll('*')[0].shadowRoot, null);
    assert.deepStrictEqual(ids(findVideos(root)), ['light']);
    assert.ok(!ids(findVideos(root)).includes('hidden'));
});

test('duplicate video nodes are returned once, at their first position', () => {
    const twice = video('twice');
    const once = video('once');
    const root = tree([twice, host([], [twice, once])]);
    assert.deepStrictEqual(ids(findVideos(root)), ['twice', 'once']);

    const listed = video('listed');
    const other = video('other');
    const odd = {
        querySelectorAll(sel) {
            if (sel === 'video') return [listed, listed, other, listed];
            if (sel === '*') return [listed, other];
            return [];
        }
    };
    assert.deepStrictEqual(ids(findVideos(odd)), ['listed', 'other']);
});

test('a frame whose document points back at the start does not loop or duplicate', () => {
    const only = video('only');
    const loop = frame([]);
    let calls = 0;
    const root = {
        querySelectorAll(sel) {
            calls += 1;
            if (calls > 20) throw new Error('cycle');
            if (sel === 'video') return [only];
            if (sel === '*') return [only, loop];
            return [];
        }
    };
    loop.contentDocument = root;
    assert.deepStrictEqual(ids(findVideos(root)), ['only']);
    assert.ok(calls < 8, 'walked the cycled document ' + calls + ' times');
});

test('accessors that throw are skipped and findVideos itself never throws', () => {
    const framed = video('framed');
    const nasty = {};
    for (const key of ['tagName', 'nodeName', 'shadowRoot', 'contentDocument']) {
        Object.defineProperty(nasty, key, {
            get() { throw new Error('denied ' + key); }
        });
    }
    const root = tree([nasty, frame([framed])]);
    const throwingRoot = {
        querySelectorAll() { throw new Error('unavailable'); }
    };
    assert.doesNotThrow(() => findVideos(root));
    assert.deepStrictEqual(ids(findVideos(root)), ['framed']);
    assert.deepStrictEqual(findVideos(throwingRoot), []);
    assert.deepStrictEqual(findVideos(null), []);
    assert.deepStrictEqual(findVideos(undefined), []);
    assert.deepStrictEqual(findVideos(1), []);
    assert.deepStrictEqual(findVideos({}), []);
});
