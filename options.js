// Options page. Reads and writes chrome.storage.sync.
// Step, clamp, and preset rules live in speed.js so this file only handles the form.
(function () {
    var api = globalThis.CustomPlaybackSpeed;
    var form = document.getElementById('options');
    var stepEl = document.getElementById('speed-step');
    var minEl = document.getElementById('min-speed');
    var maxEl = document.getElementById('max-speed');
    var presetsEl = document.getElementById('presets');
    var presetsErrorEl = document.getElementById('presets-error');
    var restorePresetsEl = document.getElementById('restore-presets');
    var statusEl = document.getElementById('status');

    function fill(settings, presets) {
        stepEl.value = String(settings.step);
        minEl.value = String(settings.min);
        maxEl.value = String(settings.max);
        presetsEl.value = api.formatPresets(presets);
        presetsErrorEl.textContent = '';
        if (presetsEl.removeAttribute) presetsEl.removeAttribute('aria-invalid');
    }

    function readForm() {
        return {
            speedStep: stepEl.value,
            minSpeed: minEl.value,
            maxSpeed: maxEl.value
        };
    }

    function show(text) {
        statusEl.textContent = text;
    }

    function showPresetsError(text) {
        presetsErrorEl.textContent = text || '';
        if (!presetsEl.setAttribute) return;
        if (text) presetsEl.setAttribute('aria-invalid', 'true');
        else if (presetsEl.removeAttribute) presetsEl.removeAttribute('aria-invalid');
    }

    async function load() {
        try {
            var items = await chrome.storage.sync.get(['speedStep', 'minSpeed', 'maxSpeed', 'presets']);
            fill(api.resolveSettings(items), api.resolvePresets(items));
        } catch (err) {
            fill(api.resolveSettings(null), api.resolvePresets(null));
            show('Could not load saved settings. Showing defaults.');
        }
    }

    async function save(event) {
        event.preventDefault();
        var parsedPresets = api.parsePresets(presetsEl.value);
        var result = api.explainSettings(readForm());
        if (!parsedPresets.ok) showPresetsError(parsedPresets.error);
        else showPresetsError('');
        if (result.adjusted) {
            show('Enter a step of 0.05, 0.1, 0.25, or 0.5, and limits from '
                + api.MIN_SPEED + ' to ' + api.MAX_SPEED
                + ' with the minimum at or below the maximum.');
            return;
        }
        if (!parsedPresets.ok) {
            show('');
            return;
        }
        var settings = result.settings;
        try {
            await chrome.storage.sync.set({
                speedStep: settings.step,
                minSpeed: settings.min,
                maxSpeed: settings.max,
                presets: parsedPresets.presets
            });
            fill(settings, parsedPresets.presets);
            show('Saved.');
        } catch (err) {
            show('Could not save settings.');
        }
    }

    form.addEventListener('submit', function (event) {
        return save(event);
    });
    restorePresetsEl.addEventListener('click', function () {
        presetsEl.value = api.formatPresets(api.PRESETS);
        showPresetsError('');
    });

    load();
})();
