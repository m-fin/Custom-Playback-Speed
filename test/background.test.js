// background.js with a fake chrome API: injection works on normal pages, and blocked pages get a badge.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');

function load({ inject, tabs, stored } = {}) {
    const calls = [];
    const listeners = {};
    const action = {};
    for (const fn of ['setBadgeText', 'setBadgeBackgroundColor', 'setTitle']) {
        action[fn] = async (arg) => { calls.push([fn, JSON.parse(JSON.stringify(arg))]); }; // copy out of the vm realm
    }
    action.onClicked = { addListener: (f) => { listeners.click = f; } };
    const chrome = {
        action,
        tabs: {
            onUpdated: { addListener: (f) => { listeners.updated = f; } },
            query: async (arg) => {
                calls.push(['tabs.query', JSON.parse(JSON.stringify(arg))]);
                return tabs ? tabs() : [{ id: 9 }];
            }
        },
        commands: { onCommand: { addListener: (f) => { listeners.command = f; } } },
        runtime: {
            id: 'cps',
            onMessage: { addListener: (fn) => { listeners.message = fn; } }
        },
        storage: {
            sync: {
                get: async (keys) => {
                    calls.push(['storage.get', JSON.parse(JSON.stringify(keys))]);
                    if (typeof stored === 'function') return stored();
                    return {};
                }
            }
        },
        scripting: {
            executeScript: async (arg) => {
                const recorded = {};
                for (const key of Object.keys(arg)) {
                    recorded[key] = typeof arg[key] === 'function' ? 'function' : arg[key];
                }
                calls.push(['executeScript', JSON.parse(JSON.stringify(recorded))]);
                return inject(arg);
            }
        }
    };
    vm.runInNewContext(code, { chrome });
    return { calls, listeners };
}

function send(listeners, message, sender) {
    assert.strictEqual(typeof listeners.message, 'function');
    return new Promise((resolve) => {
        let settled = false;
        const done = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const returned = listeners.message(message, sender || { id: 'cps' }, done);
        if (returned !== true) done(undefined);
    });
}

test('the toolbar button opens a popup instead of injecting a prompt', () => {
    const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
    assert.strictEqual(m.version, '0.4.0');
    assert.strictEqual(m.action.default_popup, 'popup.html');
    for (const file of ['popup.html', 'popup.js', 'popup.css']) {
        assert.ok(fs.existsSync(path.join(__dirname, '..', file)), file);
    }
    const background = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
    assert.doesNotMatch(background, /playback\.js/);
    const { listeners } = load({ inject: () => [] });
    assert.strictEqual(listeners.click, undefined);
    assert.strictEqual(typeof listeners.message, 'function');
});

test('a show-blocked message shows a "!" badge and explains why, without throwing', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    await send(listeners, { type: 'show-blocked', tabId: 3 });
    const badge = calls.find((c) => c[0] === 'setBadgeText');
    const title = calls.find((c) => c[0] === 'setTitle');
    assert.deepStrictEqual(badge[1], { tabId: 3, text: '!' });
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeBackgroundColor')[1], { tabId: 3, color: '#b00020' });
    assert.match(title[1].title, /doesn't let extensions/);
    assert.strictEqual(calls.some((c) => c[0] === 'executeScript'), false);
});

test('navigating clears the badge for that tab only', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    listeners.updated(5, { status: 'complete' });
    assert.strictEqual(calls.length, 0);
    listeners.updated(5, { status: 'loading' });
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 5, text: '' });
});

test('manifest: keyboard shortcut opens the action', () => {
    const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
    assert.strictEqual(m.commands._execute_action.suggested_key.default, 'Alt+Shift+S');
    assert.deepStrictEqual(m.permissions, ['activeTab', 'scripting', 'storage']);
    assert.ok(m.host_permissions == null);
    assert.ok(m.optional_host_permissions == null);
});

test('manifest: step shortcuts stay within the four suggested-key limit', () => {
    const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
    assert.strictEqual(m.version, '0.4.0');
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'find-videos.js')));
    assert.deepStrictEqual(m.permissions, ['activeTab', 'scripting', 'storage']);
    assert.deepStrictEqual(m.options_ui, { page: 'options.html', open_in_tab: true });
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'options.html')));
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'options.js')));
    const commands = m.commands;
    assert.strictEqual(Object.keys(commands).length, 4, 'Chrome allows at most four suggested keys');
    assert.strictEqual(commands['speed-up'].suggested_key.default, 'Alt+Shift+Period');
    assert.strictEqual(commands['speed-down'].suggested_key.default, 'Alt+Shift+Comma');
    assert.strictEqual(commands['speed-reset'].suggested_key.default, 'Alt+Shift+0');
    for (const command of Object.values(commands)) {
        assert.ok(command.suggested_key && command.suggested_key.default);
        assert.strictEqual(Object.keys(command.suggested_key).length, 1);
    }
});

for (const command of ['speed-up', 'speed-down', 'speed-reset']) {
    test(`command ${command} injects speed.js into the active tab and badges the speed`, async () => {
        const { calls, listeners } = load({
            inject: (arg) => (arg.files ? [] : [{ result: { speed: 1.75, text: '1.75x', badge: '1.75' } }])
        });
        await listeners.command(command);
        assert.deepStrictEqual(calls.find((c) => c[0] === 'tabs.query')[1], { active: true, currentWindow: true });
        const scripts = calls.filter((c) => c[0] === 'executeScript');
        assert.deepStrictEqual(scripts[0][1], { target: { tabId: 9 }, files: ['find-videos.js', 'speed.js'] });
        assert.strictEqual(scripts[1][1].func, 'function');
        assert.deepStrictEqual(calls.find((c) => c[0] === 'storage.get')[1], ['speedStep', 'minSpeed', 'maxSpeed']);
        assert.deepStrictEqual(scripts[1][1].args, [command, {}]);
        assert.deepStrictEqual(scripts[1][1].target, { tabId: 9 });
        assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 9, text: '1.75' });
        assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeBackgroundColor')[1], { tabId: 9, color: '#202124' });
        assert.strictEqual(calls.find((c) => c[0] === 'setTitle')[1].title, 'Playback speed 1.75x');
        assert.strictEqual(calls.some((c) => c[0] === 'setBadgeText' && c[1].text === '!'), false);
    });
}

test('a speed command on a blocked page shows the same "!" badge', async () => {
    const { calls, listeners } = load({ inject: () => { throw new Error('Cannot access a chrome:// URL'); } });
    await listeners.command('speed-up');
    const badge = calls.find((c) => c[0] === 'setBadgeText');
    const title = calls.find((c) => c[0] === 'setTitle');
    assert.deepStrictEqual(badge[1], { tabId: 9, text: '!' });
    assert.match(title[1].title, /doesn't let extensions/);
    assert.strictEqual(calls.filter((c) => c[0] === 'executeScript').length, 1);
});

test('a speed command with no video clears the badge instead of alerting', async () => {
    const { calls, listeners } = load({
        inject: (arg) => (arg.files ? [] : [{ result: { speed: null, text: 'No video', badge: '' } }])
    });
    await listeners.command('speed-down');
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 9, text: '' });
    assert.strictEqual(calls.some((c) => c[0] === 'setBadgeText' && c[1].text === '!'), false);
    assert.strictEqual(calls.some((c) => c[0] === 'setBadgeBackgroundColor'), false);
});

test('a speed command with no active tab does nothing', async () => {
    const { calls, listeners } = load({ inject: () => [], tabs: () => [] });
    await listeners.command('speed-reset');
    assert.strictEqual(calls.some((c) => c[0] === 'executeScript'), false);
});

test('a speed command forwards saved step and limits to the page', async () => {
    const saved = { speedStep: 0.05, minSpeed: 0.5, maxSpeed: 3 };
    const { calls, listeners } = load({
        inject: (arg) => (arg.files ? [] : [{ result: { speed: 1.05, text: '1.05x', badge: '1.05' } }]),
        stored: () => saved
    });
    await listeners.command('speed-up');
    const scripts = calls.filter((c) => c[0] === 'executeScript');
    assert.deepStrictEqual(scripts[1][1].args, ['speed-up', saved]);
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 9, text: '1.05' });
});

test('a storage failure still steps with default settings', async () => {
    const { calls, listeners } = load({
        inject: (arg) => (arg.files ? [] : [{ result: { speed: 1.25, text: '1.25x', badge: '1.25' } }]),
        stored: () => { throw new Error('quota'); }
    });
    await listeners.command('speed-up');
    const scripts = calls.filter((c) => c[0] === 'executeScript');
    assert.deepStrictEqual(scripts[1][1].args, ['speed-up', {}]);
    assert.strictEqual(calls.some((c) => c[0] === 'setBadgeText' && c[1].text === '!'), false);
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 9, text: '1.25' });
});

test('an unknown command is ignored', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    await listeners.command('something-else');
    assert.deepStrictEqual(calls, []);
});

test('a present-speed message badges the tab the way a shortcut does', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    await send(listeners, {
        type: 'present-speed',
        tabId: 9,
        result: { speed: 1.75, text: '1.75x', badge: '1.75' }
    });
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 9, text: '1.75' });
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeBackgroundColor')[1], { tabId: 9, color: '#202124' });
    assert.strictEqual(calls.find((c) => c[0] === 'setTitle')[1].title, 'Playback speed 1.75x');
    assert.strictEqual(calls.some((c) => c[0] === 'executeScript'), false);
    assert.strictEqual(calls.some((c) => c[0] === 'setBadgeText' && c[1].text === '!'), false);
});

test('a present-speed message with no video clears the badge instead of alerting', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    await send(listeners, {
        type: 'present-speed',
        tabId: 9,
        result: { speed: null, text: 'No video', badge: '' }
    });
    assert.deepStrictEqual(calls.find((c) => c[0] === 'setBadgeText')[1], { tabId: 9, text: '' });
    assert.strictEqual(calls.find((c) => c[0] === 'setTitle')[1].title, 'Set playback speed');
    assert.strictEqual(calls.some((c) => c[0] === 'setBadgeBackgroundColor'), false);
});

test('a message from another extension is ignored', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    await send(listeners, { type: 'show-blocked', tabId: 3 }, { id: 'other' });
    assert.deepStrictEqual(calls, []);
});

test('an unknown message is ignored', async () => {
    const { calls, listeners } = load({ inject: () => [] });
    await send(listeners, { type: 'something-else', tabId: 3 });
    assert.deepStrictEqual(calls, []);
});
