// Popup page against a fake document and chrome.* . No browser required.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const speed = require('../speed.js');
const root = path.join(__dirname, '..');
const BLOCKED = "Chrome doesn't let extensions change videos on this page";
const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'popup.css'), 'utf8');
const source = fs.readFileSync(path.join(root, 'popup.js'), 'utf8');

test('popup.html is a labelled form wired to popup.css and speed.js', () => {
    assert.match(html, /lang="en"/);
    assert.match(html, /href="popup\.css"/);
    assert.match(html, /src="speed\.js"/);
    assert.match(html, /src="popup\.js"/);
    assert.match(html, /for="speed"/);
    assert.match(html, /id="speed-error"[^>]*role="alert"|role="alert"[^>]*id="speed-error"/);
    assert.match(html, /aria-describedby="speed-error"/);
    assert.match(html, /id="presets"[^>]*aria-label="Preset speeds"|aria-label="Preset speeds"[^>]*id="presets"/);
    assert.match(html, /id="slower"/);
    assert.match(html, /id="faster"/);
    assert.match(html, /−/);
    assert.match(html, /type="submit"/);
    assert.match(html, /id="notice"/);
    assert.match(html, /id="current"/);
    assert.match(html, /id="step-label"/);
    assert.match(html, /id="speed-form"/);
    const input = html.match(/<input\b[^>]*>/g).find((tag) => tag.includes('id="speed"'));
    assert.ok(input, 'speed input');
    assert.match(input, /type="text"/);
    assert.match(input, /inputmode="decimal"/);
    assert.match(input, /readonly/);
    assert.doesNotMatch(input, /type="number"/);
    const notice = html.match(/<p\b[^>]*id="notice"[^>]*>|<p\b[^>]*\bid="notice"[^>]*>/);
    assert.ok(notice, 'notice');
    assert.match(notice[0], /hidden/);
    assert.match(notice[0], /tabindex="-1"/);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/);
    assert.doesNotMatch(html, /\balert\s*\(/);
    assert.doesNotMatch(html, /\bprompt\s*\(/);
});

test('popup.css follows the color scheme and keeps a visible focus ring', () => {
    assert.match(css, /prefers-color-scheme:\s*dark/);
    assert.match(css, /:focus-visible/);
    assert.match(css, /outline\s*:/);
    assert.match(css, /\.current/);
});

test('popup.js does not prompt or alert, and reuses the blocked-page explanation', () => {
    assert.doesNotMatch(source, /\balert\s*\(/);
    assert.doesNotMatch(source, /\bprompt\s*\(/);
    assert.ok(source.includes(BLOCKED));
    const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
    assert.ok(background.includes(BLOCKED));
});

function classList() {
    const names = new Set();
    return {
        toggle(name, on) {
            if (on) names.add(name);
            else names.delete(name);
        },
        contains(name) { return names.has(name); }
    };
}

function element() {
    const attrs = {};
    const el = {
        value: '',
        textContent: '',
        hidden: false,
        readOnly: false,
        className: '',
        classList: classList(),
        children: [],
        listeners: {},
        focuses: 0,
        selects: 0,
        setAttribute(name, value) { attrs[name] = String(value); },
        getAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null; },
        removeAttribute(name) { delete attrs[name]; },
        addEventListener(type, fn) { el.listeners[type] = fn; },
        appendChild(child) { this.children.push(child); },
        focus() { el.focuses += 1; },
        select() { el.selects += 1; }
    };
    return el;
}

function mount(options = {}) {
    const elements = {
        'speed-form': element(),
        speed: element(),
        'speed-error': element(),
        notice: element(),
        presets: element(),
        'step-label': element(),
        slower: element(),
        faster: element(),
        current: element()
    };
    elements.notice.hidden = true;
    elements.speed.readOnly = true;
    const alerts = [];
    const calls = [];
    const seen = { sets: [], commands: [], reads: 0 };
    let scriptCalls = 0;
    const stored = options.stored === undefined ? {} : options.stored;
    const tab = options.tab === undefined ? { id: 4 } : options.tab;
    const readResult = options.readResult === undefined
        ? { speed: 1.5, text: '1.5x', badge: '1.5x' }
        : options.readResult;

    const sandbox = {
        Promise, Object, Number, String, Math, isFinite, JSON,
        CustomPlaybackSpeed: speed,
        alert(message) { alerts.push(String(message)); },
        document: {
            getElementById(id) { return elements[id] || null; },
            createElement() { return element(); }
        },
        chrome: {
            storage: {
                sync: {
                    get: async (keys) => {
                        calls.push(['storage.get', JSON.parse(JSON.stringify(keys))]);
                        if (options.getError) throw new Error(options.getError);
                        if (typeof stored === 'function') return stored();
                        return stored;
                    }
                }
            },
            tabs: {
                query: async (query) => {
                    calls.push(['tabs.query', JSON.parse(JSON.stringify(query))]);
                    if (options.queryError) throw new Error(options.queryError);
                    return tab ? [tab] : [];
                }
            },
            scripting: {
                executeScript: async (arg) => {
                    if (options.injectGate) await options.injectGate;
                    scriptCalls += 1;
                    if (options.injectError && scriptCalls > (options.injectErrorAfter || 0)) {
                        throw new Error(options.injectError);
                    }
                    const recorded = {};
                    for (const key of Object.keys(arg)) {
                        recorded[key] = typeof arg[key] === 'function' ? 'function' : arg[key];
                    }
                    calls.push(['executeScript', JSON.parse(JSON.stringify(recorded))]);
                    if (arg.files) return [];
                    const result = arg.func.apply(null, arg.args || []);
                    return [{ result: JSON.parse(JSON.stringify(result)) }];
                }
            },
            runtime: {
                sendMessage: async (message) => {
                    calls.push(['sendMessage', JSON.parse(JSON.stringify(message))]);
                    if (options.messageError) throw new Error(options.messageError);
                    return { ok: true };
                }
            }
        },
        readCurrentSpeed() {
            seen.reads += 1;
            return readResult;
        },
        runSetSpeed(value) {
            seen.sets.push(value);
            if (options.setResult) return options.setResult(value);
            return { speed: value, text: value + 'x', badge: String(value) };
        },
        runSpeedCommand(command, settings) {
            seen.commands.push([command, JSON.parse(JSON.stringify(settings))]);
            if (options.commandResult) return options.commandResult(command, settings);
            const next = command === 'speed-down' ? 1.25 : 1.75;
            return { speed: next, text: next + 'x', badge: String(next) };
        }
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(source, sandbox);
    return { elements, calls, seen, alerts };
}

async function settle() {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

function messages(page, type) {
    return page.calls.filter((call) => call[0] === 'sendMessage' && call[1].type === type).map((call) => call[1]);
}

function presetButton(page, value) {
    return page.elements.presets.children.find((button) => button._speed === value);
}

test('opening reads the first video and highlights the matching preset', async () => {
    const page = mount();
    await settle();
    assert.deepStrictEqual(page.calls.find((call) => call[0] === 'tabs.query')[1], { active: true, currentWindow: true });
    assert.deepStrictEqual(page.calls.find((call) => call[0] === 'storage.get')[1], ['speedStep', 'minSpeed', 'maxSpeed', 'presets']);
    const files = page.calls.find((call) => call[0] === 'executeScript' && call[1].files);
    assert.deepStrictEqual(files[1], { target: { tabId: 4 }, files: ['find-videos.js', 'speed.js'] });
    const reader = page.calls.find((call) => call[0] === 'executeScript' && call[1].func === 'function');
    assert.deepStrictEqual(reader[1].args, [{ read: true }]);
    assert.deepStrictEqual(reader[1].target, { tabId: 4 });
    assert.strictEqual(page.seen.reads, 1);
    assert.strictEqual(page.elements.speed.value, '1.5');
    assert.strictEqual(page.elements.speed.readOnly, false);
    assert.ok(page.elements.speed.focuses >= 1);
    assert.ok(page.elements.speed.selects >= 1);
    assert.strictEqual(page.elements.current.textContent, '1.5x');
    assert.strictEqual(page.elements['step-label'].textContent, '0.25');
    assert.strictEqual(page.elements.slower.getAttribute('aria-label'), 'Decrease speed by 0.25');
    assert.strictEqual(page.elements.faster.getAttribute('aria-label'), 'Increase speed by 0.25');
    assert.deepStrictEqual(
        page.elements.presets.children.map((button) => button.textContent),
        speed.PRESETS.map((value) => speed.formatSpeed(value))
    );
    for (const button of page.elements.presets.children) {
        const on = button._speed === 1.5;
        assert.strictEqual(button.getAttribute('aria-pressed'), on ? 'true' : 'false');
        assert.strictEqual(button.classList.contains('current'), on);
    }
    assert.strictEqual(page.elements['speed-form'].hidden, false);
    assert.strictEqual(page.elements.notice.hidden, true);
    assert.deepStrictEqual(messages(page, 'present-speed'), []);
    assert.deepStrictEqual(page.alerts, []);
});

test('the field stays read-only until the current speed is known', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const page = mount({ injectGate: gate });
    await settle();
    assert.strictEqual(page.elements.speed.readOnly, true);
    assert.strictEqual(page.elements.speed.value, '');
    release();
    await settle();
    assert.strictEqual(page.elements.speed.readOnly, false);
    assert.strictEqual(page.elements.speed.value, '1.5');
});

test('a drifted rate highlights the matching preset', async () => {
    const page = mount({ readResult: { speed: 1.2500000001, text: '1.2500000001x', badge: '1.25' } });
    await settle();
    assert.strictEqual(page.elements.speed.value, '1.25');
    assert.strictEqual(presetButton(page, 1.25).getAttribute('aria-pressed'), 'true');
    assert.strictEqual(presetButton(page, 1.5).getAttribute('aria-pressed'), 'false');
    assert.strictEqual(page.elements.current.textContent, '1.25x');
});

test('invalid input shows an inline error and does not apply', async () => {
    const page = mount();
    await settle();
    const before = page.calls.length;
    for (const value of ['fast', '0', '20', '  ']) {
        page.elements.speed.value = value;
        let prevented = false;
        await page.elements['speed-form'].listeners.submit({ preventDefault() { prevented = true; } });
        assert.strictEqual(prevented, true);
        assert.strictEqual(page.elements['speed-error'].textContent, 'Please enter a number from 0.0625 to 16.');
        assert.strictEqual(page.elements.speed.getAttribute('aria-invalid'), 'true');
        assert.strictEqual(page.elements.speed.value, value);
    }
    assert.strictEqual(page.calls.length, before);
    assert.deepStrictEqual(page.seen.sets, []);
    assert.deepStrictEqual(page.alerts, []);
    page.elements.speed.listeners.input();
    assert.strictEqual(page.elements['speed-error'].textContent, '');
    assert.strictEqual(page.elements.speed.getAttribute('aria-invalid'), null);
});

test('Enter applies prompt spellings to every video and asks for the shortcut badge', async () => {
    const page = mount();
    await settle();
    page.elements.speed.value = '2,5';
    await page.elements['speed-form'].listeners.submit({ preventDefault() {} });
    await settle();
    assert.deepStrictEqual(page.seen.sets, [2.5]);
    const applied = messages(page, 'present-speed');
    assert.deepStrictEqual(applied, [{
        type: 'present-speed',
        tabId: 4,
        result: { speed: 2.5, text: '2.5x', badge: '2.5' }
    }]);
    assert.strictEqual(page.elements.speed.value, '2.5');
    assert.strictEqual(page.elements['speed-error'].textContent, '');
    assert.strictEqual(presetButton(page, 2.5).getAttribute('aria-pressed'), 'true');
    assert.strictEqual(page.elements.current.textContent, '2.5x');

    page.elements.speed.value = '3x';
    await page.elements['speed-form'].listeners.submit({ preventDefault() {} });
    await settle();
    assert.deepStrictEqual(page.seen.sets, [2.5, 3]);
    assert.strictEqual(page.elements.speed.value, '3');
    assert.strictEqual(presetButton(page, 3).getAttribute('aria-pressed'), 'true');
    assert.strictEqual(presetButton(page, 2.5).getAttribute('aria-pressed'), 'false');
});

test('a preset applies that speed even when the saved maximum is lower', async () => {
    const page = mount({ stored: { speedStep: 0.25, minSpeed: 0.5, maxSpeed: 2 } });
    await settle();
    await presetButton(page, 3).listeners.click();
    await settle();
    assert.deepStrictEqual(page.seen.sets, [3]);
    assert.strictEqual(page.elements.speed.value, '3');
    assert.strictEqual(presetButton(page, 3).getAttribute('aria-pressed'), 'true');
    assert.deepStrictEqual(messages(page, 'present-speed')[0].result.speed, 3);
});

test('step buttons forward the saved settings and use the shortcut runner', async () => {
    const stored = { speedStep: 0.05, minSpeed: 1, maxSpeed: 2 };
    const page = mount({ stored });
    await settle();
    assert.strictEqual(page.elements['step-label'].textContent, '0.05');
    assert.strictEqual(page.elements.faster.getAttribute('aria-label'), 'Increase speed by 0.05');
    await page.elements.faster.listeners.click();
    await settle();
    assert.deepStrictEqual(page.seen.commands, [['speed-up', stored]]);
    assert.strictEqual(page.elements.speed.value, '1.75');
    assert.strictEqual(presetButton(page, 1.75).getAttribute('aria-pressed'), 'true');
    assert.deepStrictEqual(messages(page, 'present-speed')[0].result, { speed: 1.75, text: '1.75x', badge: '1.75' });

    await page.elements.slower.listeners.click();
    await settle();
    assert.deepStrictEqual(page.seen.commands[1], ['speed-down', stored]);
    assert.strictEqual(page.elements.speed.value, '1.25');
});

test('a storage failure still steps with the default settings', async () => {
    const page = mount({ getError: 'quota' });
    await settle();
    assert.strictEqual(page.elements['step-label'].textContent, '0.25');
    await page.elements.faster.listeners.click();
    await settle();
    assert.deepStrictEqual(page.seen.commands, [['speed-up', {}]]);
    assert.strictEqual(page.elements.speed.value, '1.75');
    assert.deepStrictEqual(page.alerts, []);
});

test('invalid saved limits display the defaults and are still forwarded raw', async () => {
    const stored = { speedStep: 'nope', minSpeed: 0, maxSpeed: 99 };
    const page = mount({ stored });
    await settle();
    assert.strictEqual(page.elements['step-label'].textContent, '0.25');
    await page.elements.slower.listeners.click();
    await settle();
    assert.deepStrictEqual(page.seen.commands, [['speed-down', stored]]);
});

test('no video shows a message and does not change the badge', async () => {
    const page = mount({ readResult: { speed: null, text: 'No video', badge: '' } });
    await settle();
    assert.strictEqual(page.elements.notice.hidden, false);
    assert.strictEqual(page.elements.notice.textContent, 'No video on this page');
    assert.strictEqual(page.elements['speed-form'].hidden, true);
    assert.ok(page.elements.notice.focuses >= 1);
    assert.deepStrictEqual(messages(page, 'present-speed'), []);
    assert.deepStrictEqual(messages(page, 'show-blocked'), []);
    assert.deepStrictEqual(page.alerts, []);
});

test('a restricted page shows the blocked-page explanation and the "!" badge', async () => {
    const page = mount({ injectError: 'Cannot access a chrome:// URL' });
    await settle();
    assert.strictEqual(page.elements.notice.hidden, false);
    assert.strictEqual(page.elements.notice.textContent, BLOCKED);
    assert.strictEqual(page.elements['speed-form'].hidden, true);
    assert.deepStrictEqual(messages(page, 'show-blocked'), [{ type: 'show-blocked', tabId: 4 }]);
    assert.deepStrictEqual(page.alerts, []);
});

test('a missing tab shows the blocked-page explanation', async () => {
    const page = mount({ tab: null });
    await settle();
    assert.strictEqual(page.elements.notice.textContent, BLOCKED);
    assert.strictEqual(page.calls.some((call) => call[0] === 'executeScript'), false);
    assert.deepStrictEqual(messages(page, 'show-blocked'), []);
});

test('a tab query failure shows the blocked-page explanation', async () => {
    const page = mount({ queryError: 'no-tab' });
    await settle();
    assert.strictEqual(page.elements.notice.textContent, BLOCKED);
    assert.strictEqual(page.elements['speed-form'].hidden, true);
});

test('a scripting failure while applying shows the blocked-page explanation', async () => {
    const page = mount({ injectError: 'The extensions gallery cannot be scripted.', injectErrorAfter: 2 });
    await settle();
    assert.strictEqual(page.elements.speed.value, '1.5');
    page.elements.speed.value = '2';
    await page.elements['speed-form'].listeners.submit({ preventDefault() {} });
    await settle();
    assert.strictEqual(page.elements.notice.textContent, BLOCKED);
    assert.strictEqual(page.elements['speed-form'].hidden, true);
    assert.deepStrictEqual(messages(page, 'show-blocked'), [{ type: 'show-blocked', tabId: 4 }]);
    assert.deepStrictEqual(page.seen.sets, []);
});

test('a badge message failure still shows the speed that was applied', async () => {
    const page = mount({ messageError: 'closed' });
    await settle();
    page.elements.speed.value = '2';
    await page.elements['speed-form'].listeners.submit({ preventDefault() {} });
    await settle();
    assert.strictEqual(page.elements.speed.value, '2');
    assert.strictEqual(page.elements['speed-error'].textContent, '');
    assert.strictEqual(presetButton(page, 2).getAttribute('aria-pressed'), 'true');
});

test('saved popup presets replace the default buttons and still highlight the current speed', async () => {
    const page = mount({
        stored: { presets: [4, 1, 1.5, 1] },
        readResult: { speed: 1.5, text: '1.5x', badge: '1.5x' }
    });
    await settle();
    assert.deepStrictEqual(
        page.elements.presets.children.map((button) => button.textContent),
        ['1x', '1.5x', '4x']
    );
    assert.strictEqual(presetButton(page, 1.5).getAttribute('aria-pressed'), 'true');
    assert.strictEqual(presetButton(page, 1).getAttribute('aria-pressed'), 'false');
    assert.strictEqual(presetButton(page, 2), undefined);
    await presetButton(page, 4).listeners.click();
    await settle();
    assert.deepStrictEqual(page.seen.sets, [4]);
    assert.strictEqual(page.elements.speed.value, '4');
    assert.strictEqual(presetButton(page, 4).getAttribute('aria-pressed'), 'true');
    assert.strictEqual(presetButton(page, 1.5).getAttribute('aria-pressed'), 'false');
});

test('invalid stored presets keep the default buttons', async () => {
    const page = mount({ stored: { presets: 'nope' } });
    await settle();
    assert.deepStrictEqual(
        page.elements.presets.children.map((button) => button.textContent),
        speed.PRESETS.map((value) => speed.formatSpeed(value))
    );
    assert.strictEqual(presetButton(page, 1.5).getAttribute('aria-pressed'), 'true');
});

test('one saved preset still renders a labelled button', async () => {
    const page = mount({
        stored: { presets: [2] },
        readResult: { speed: 2, text: '2x', badge: '2x' }
    });
    await settle();
    assert.strictEqual(page.elements.presets.children.length, 1);
    assert.strictEqual(page.elements.presets.children[0].textContent, '2x');
    assert.strictEqual(page.elements.presets.children[0].getAttribute('aria-pressed'), 'true');
    assert.strictEqual(page.elements.presets.children[0].type, 'button');
});
