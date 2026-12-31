// Toolbar popup. speed.js owns parsing, presets, and the saved step limits.
// The active tab is read and updated with the same find-videos.js and speed.js
// injection the step shortcuts use. Errors stay inline in this page.
(function () {
    var api = globalThis.CustomPlaybackSpeed;
    var BLOCKED = "Chrome doesn't let extensions change videos on this page";
    var NO_VIDEO = 'No video on this page';

    var form = document.getElementById('speed-form');
    var input = document.getElementById('speed');
    var errorEl = document.getElementById('speed-error');
    var noticeEl = document.getElementById('notice');
    var presetsEl = document.getElementById('presets');
    var stepLabel = document.getElementById('step-label');
    var slower = document.getElementById('slower');
    var faster = document.getElementById('faster');
    var currentEl = document.getElementById('current');

    var tabId = null;
    var pageState = 'loading';
    var presetButtons = [];
    var activePresets = api.PRESETS.slice();
    var opening;

    function showError(text) {
        errorEl.textContent = text || '';
        if (text) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
    }

    function showNotice(text) {
        noticeEl.hidden = false;
        noticeEl.textContent = text;
        form.hidden = true;
        if (typeof noticeEl.focus === 'function') noticeEl.focus();
    }

    function showForm() {
        noticeEl.hidden = true;
        form.hidden = false;
    }

    function highlight(speed) {
        var match = api.matchingPreset(speed, activePresets);
        presetButtons.forEach(function (button) {
            var on = match != null && button._speed === match;
            button.setAttribute('aria-pressed', on ? 'true' : 'false');
            button.classList.toggle('current', on);
        });
        currentEl.textContent = speed == null || !isFinite(speed) ? '' : api.formatSpeed(speed);
    }

    function fillInput(speed) {
        var parsed = api.parseSpeedInput(speed);
        var n = parsed.ok ? parsed.speed : null;
        input.value = n == null ? '' : String(n);
        highlight(n);
        input.readOnly = false;
        input.focus();
        if (typeof input.select === 'function') input.select();
    }

    function showStep(stored) {
        var settings = api.resolveSettings(stored);
        stepLabel.textContent = String(settings.step);
        slower.setAttribute('aria-label', 'Decrease speed by ' + settings.step);
        faster.setAttribute('aria-label', 'Increase speed by ' + settings.step);
    }

    function clearPresets() {
        presetButtons = [];
        if (typeof presetsEl.replaceChildren === 'function') {
            presetsEl.replaceChildren();
            return;
        }
        if (presetsEl.children && typeof presetsEl.children.splice === 'function') {
            presetsEl.children.length = 0;
            return;
        }
        while (presetsEl.firstChild) presetsEl.removeChild(presetsEl.firstChild);
    }

    function buildPresets(list) {
        activePresets = (list && list.length ? list : api.PRESETS).slice();
        clearPresets();
        var cols = Math.min(4, Math.max(1, activePresets.length));
        if (presetsEl.style) presetsEl.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
        activePresets.forEach(function (speed) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'preset';
            button.textContent = api.formatSpeed(speed);
            button._speed = speed;
            button.setAttribute('aria-pressed', 'false');
            button.addEventListener('click', function () {
                return applyAbsolute(speed);
            });
            presetsEl.appendChild(button);
            presetButtons.push(button);
        });
    }

    async function readStored() {
        try {
            if (!chrome.storage || !chrome.storage.sync || typeof chrome.storage.sync.get !== 'function') return {};
            var items = await chrome.storage.sync.get(['speedStep', 'minSpeed', 'maxSpeed', 'presets']);
            if (!items || typeof items !== 'object') return {};
            return items;
        } catch (err) {
            return {};
        }
    }

    async function activeTab() {
        var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        return tabs && tabs[0];
    }

    async function withPage(message) {
        await chrome.scripting.executeScript({
            target: { tabId: tabId },
            files: ['find-videos.js', 'speed.js']
        });
        var injected = await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: function (message) {
                if (message && message.command) {
                    var run = globalThis.runSpeedCommand;
                    return run ? run(message.command, message.stored) : { speed: null, text: '', badge: '' };
                }
                if (message && message.read) {
                    var read = globalThis.readCurrentSpeed;
                    return read ? read() : { speed: null, text: 'No video', badge: '' };
                }
                var set = globalThis.runSetSpeed;
                return set ? set(message && message.speed) : { speed: null, text: '', badge: '' };
            },
            args: [message]
        });
        return injected && injected[0] && injected[0].result;
    }

    async function present(result) {
        try {
            await chrome.runtime.sendMessage({ type: 'present-speed', tabId: tabId, result: result });
        } catch (err) {
            // The speed is already applied. The badge can catch up on the next shortcut.
        }
    }

    async function markBlocked() {
        pageState = 'blocked';
        showNotice(BLOCKED);
        if (tabId == null) return;
        try {
            await chrome.runtime.sendMessage({ type: 'show-blocked', tabId: tabId });
        } catch (err) {
            // The popup text is the explanation even if the badge cannot be set.
        }
    }

    function applyResult(result) {
        if (result && result.text === 'No video') {
            pageState = 'empty';
            showNotice(NO_VIDEO);
            return;
        }
        if (result && typeof result.speed === 'number') {
            pageState = 'ready';
            showForm();
            showError('');
            fillInput(result.speed);
        }
    }

    async function applyAbsolute(speed) {
        await opening;
        if (pageState !== 'ready' || tabId == null) return;
        var parsed = api.parseSpeedInput(speed);
        if (!parsed.ok) {
            showError(parsed.error);
            return;
        }
        try {
            var result = await withPage({ speed: parsed.speed });
            await present(result);
            applyResult(result);
        } catch (err) {
            await markBlocked();
        }
    }

    async function onSubmit(event) {
        if (event && typeof event.preventDefault === 'function') event.preventDefault();
        await applyAbsolute(input.value);
    }

    async function onStep(command) {
        await opening;
        if (pageState !== 'ready' || tabId == null) return;
        try {
            var stored = await readStored();
            showStep(stored);
            var result = await withPage({ command: command, stored: stored });
            await present(result);
            applyResult(result);
        } catch (err) {
            await markBlocked();
        }
    }

    form.addEventListener('submit', function (event) {
        return onSubmit(event);
    });
    input.addEventListener('input', function () {
        showError('');
    });
    slower.addEventListener('click', function () { return onStep('speed-down'); });
    faster.addEventListener('click', function () { return onStep('speed-up'); });

    input.readOnly = true;
    input.focus();

    async function load() {
        var stored = await readStored();
        showStep(stored);
        buildPresets(api.resolvePresets(stored));
        var tab;
        try {
            tab = await activeTab();
        } catch (err) {
            pageState = 'blocked';
            showNotice(BLOCKED);
            return;
        }
        if (!tab || tab.id == null) {
            pageState = 'blocked';
            showNotice(BLOCKED);
            return;
        }
        tabId = tab.id;
        try {
            var result = await withPage({ read: true });
            if (!result || result.text === 'No video' || typeof result.speed !== 'number') {
                pageState = 'empty';
                showNotice(NO_VIDEO);
                return;
            }
            pageState = 'ready';
            showForm();
            fillInput(result.speed);
        } catch (err) {
            await markBlocked();
        }
    }

    opening = load();
})();
