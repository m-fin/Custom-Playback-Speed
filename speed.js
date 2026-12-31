// Playback-speed math plus the in-page runners for the step shortcuts and the popup.
// Injected into the tab (it installs itself on globalThis) and required by the node tests.
// Chrome's playbackRate is 0.0625–16; anything outside that throws NotSupportedError.
(function (root) {
    var MIN_SPEED = 0.0625;
    var MAX_SPEED = 16;
    var SPEED_STEP = 0.25;
    // Four decimal places keeps 0.0625 and the step choices exact and folds binary
    // noise such as 1.2500000001 back to 1.25.
    var ROUND_PLACES = 10000;
    var STEP_CHOICES = [0.05, 0.1, SPEED_STEP, 0.5];
    var PRESETS = [0.5, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    var MAX_PRESETS = 8;
    var PRESETS_ERROR = 'Enter 1 to 8 speeds from ' + MIN_SPEED + ' to ' + MAX_SPEED
        + ', separated by commas or spaces.';
    var OVERLAY_MS = 1000;
    var FADE_MS = 200;
    var SPEED_INPUT_ERROR = 'Please enter a number from ' + MIN_SPEED + ' to ' + MAX_SPEED + '.';
    if (typeof Object !== 'undefined' && Object.freeze) {
        STEP_CHOICES = Object.freeze(STEP_CHOICES);
        PRESETS = Object.freeze(PRESETS);
    }

    function roundSpeed(speed) {
        var n = Number(speed);
        if (!isFinite(n)) return n;
        return Math.round(n * ROUND_PLACES) / ROUND_PLACES;
    }

    // Numbers pass through. Strings accept "1,5" and "3x", matching the prompt.
    // Anything else (objects, booleans) is not a stored speed.
    function parseSpeed(value) {
        if (typeof value === 'number') return value;
        if (typeof value !== 'string') return NaN;
        var text = value.trim().replace(',', '.').replace(/x$/i, '').trim();
        if (text === '') return NaN;
        return Number(text);
    }

    // The popup accepts the same spellings as the old prompt (1.75, 2,5, 3x).
    // A value outside Chrome's playback range is an error, not a clamped speed.
    function parseSpeedInput(value) {
        var n = roundSpeed(parseSpeed(value));
        if (!isFinite(n) || n < MIN_SPEED || n > MAX_SPEED) return { ok: false, error: SPEED_INPUT_ERROR };
        return { ok: true, speed: n };
    }

    // The highlighted preset, or null when the current speed is not one of them.
    // Strings go through parseSpeed so "2,5" matches 2.5. Float noise folds first.
    // presets is the list to search; omitted, the default PRESETS are used.
    function matchingPreset(speed, presets) {
        var n = roundSpeed(parseSpeed(speed));
        if (!isFinite(n)) return null;
        var list = Array.isArray(presets) ? presets : PRESETS;
        for (var i = 0; i < list.length; i++) {
            if (list[i] === n) return list[i];
        }
        return null;
    }

    // One preset token. A comma is a decimal point only when the caller says
    // that comma cannot be a list separator. Trailing "x" is allowed.
    function parsePresetToken(token, decimalComma) {
        var text = String(token).trim();
        if (text === '') return NaN;
        if (!decimalComma && text.indexOf(',') !== -1) return NaN;
        return roundSpeed(parseSpeed(text));
    }

    // Split a preset list. Documented rules:
    // - Commas or spaces (or both) separate values.
    // - A trailing "x" on a value is ignored.
    // - A comma is a decimal point only when it is unambiguous:
    //   the whole string is one value with a single comma ("1,5"),
    //   or spaces separate the list and a token still contains a comma ("1,5 2").
    // - With no spaces, two or more commas are list separators ("1,5,2" → 1, 5, 2).
    function splitPresetTokens(text) {
        var trimmed = text.trim();
        var hasSpace = /\s/.test(trimmed);
        var commaCount = (trimmed.match(/,/g) || []).length;
        if (!hasSpace && commaCount <= 1) {
            return { tokens: [trimmed], decimalComma: commaCount === 1 };
        }
        if (hasSpace) {
            var parts = trimmed.split(/\s+/).map(function (part) {
                return part.replace(/^,+/, '').replace(/,+$/, '');
            }).filter(function (part) { return part !== ''; });
            return { tokens: parts, decimalComma: true };
        }
        return {
            tokens: trimmed.split(',').map(function (part) { return part.trim(); }),
            decimalComma: false
        };
    }

    function uniqueSorted(values) {
        var seen = {};
        var out = [];
        for (var i = 0; i < values.length; i++) {
            var key = String(values[i]);
            if (seen[key]) continue;
            seen[key] = true;
            out.push(values[i]);
        }
        out.sort(function (a, b) { return a - b; });
        return out;
    }

    // Parse popup presets from a string or an array. Dedupes and sorts.
    // Each value must sit in 0.0625–16. After dedupe there must be 1 to 8 speeds.
    function parsePresets(value) {
        var tokens;
        var decimalComma = false;
        if (Array.isArray(value)) {
            tokens = value;
            decimalComma = true;
        } else if (typeof value === 'string') {
            if (value.trim() === '') return { ok: false, error: PRESETS_ERROR };
            var split = splitPresetTokens(value);
            tokens = split.tokens;
            decimalComma = split.decimalComma;
        } else {
            return { ok: false, error: PRESETS_ERROR };
        }
        if (!tokens.length) return { ok: false, error: PRESETS_ERROR };
        var parsed = [];
        for (var i = 0; i < tokens.length; i++) {
            var n = typeof tokens[i] === 'number' && decimalComma
                ? roundSpeed(tokens[i])
                : parsePresetToken(tokens[i], decimalComma);
            if (!isFinite(n) || n < MIN_SPEED || n > MAX_SPEED) {
                return { ok: false, error: PRESETS_ERROR };
            }
            parsed.push(n);
        }
        var presets = uniqueSorted(parsed);
        if (presets.length < 1 || presets.length > MAX_PRESETS) {
            return { ok: false, error: PRESETS_ERROR };
        }
        return { ok: true, presets: presets };
    }

    function formatPresets(list) {
        var presets = Array.isArray(list) ? list : PRESETS;
        return presets.map(function (speed) {
            return formatSpeed(speed).replace(/x$/, '');
        }).join(', ');
    }

    // Stored presets, or the default list when missing or invalid.
    function resolvePresets(stored) {
        var src = stored && typeof stored === 'object' ? stored : {};
        var raw = src.presets;
        if (raw == null || raw === '') return PRESETS.slice();
        var parsed = parsePresets(raw);
        if (!parsed.ok) return PRESETS.slice();
        return parsed.presets.slice();
    }

    function pick(source, keys) {
        for (var i = 0; i < keys.length; i++) {
            var value = source[keys[i]];
            if (value != null && value !== '') return value;
        }
        return undefined;
    }

    function normalizeStep(value) {
        if (value == null || value === '') return SPEED_STEP;
        var n = roundSpeed(parseSpeed(value));
        if (!isFinite(n)) return SPEED_STEP;
        for (var i = 0; i < STEP_CHOICES.length; i++) {
            if (n === STEP_CHOICES[i]) return STEP_CHOICES[i];
        }
        return SPEED_STEP;
    }

    function normalizeBound(value, fallback) {
        if (value == null || value === '') return fallback;
        var n = roundSpeed(parseSpeed(value));
        if (!isFinite(n) || n < MIN_SPEED || n > MAX_SPEED) return fallback;
        return n;
    }

    // Stored shape is { speedStep, minSpeed, maxSpeed }. { step, min, max } is
    // accepted too, so resolving a result again is a no-op. An unknown step,
    // a non-number, a bound outside 0.0625–16, or a minimum above the maximum
    // falls back to that field's default (both bounds, when the range is reversed).
    function resolveSettings(stored) {
        var src = stored && typeof stored === 'object' ? stored : {};
        var step = normalizeStep(pick(src, ['speedStep', 'step']));
        var min = normalizeBound(pick(src, ['minSpeed', 'min']), MIN_SPEED);
        var max = normalizeBound(pick(src, ['maxSpeed', 'max']), MAX_SPEED);
        if (min > max) {
            min = MIN_SPEED;
            max = MAX_SPEED;
        }
        return { step: step, min: min, max: max };
    }

    // Empty means "use the default" and is not an adjustment. A provided value
    // that resolveSettings did not keep is one.
    function explicitlyDiffers(raw, resolved) {
        if (raw == null) return false;
        if (typeof raw === 'string' && raw.trim() === '') return false;
        return roundSpeed(parseSpeed(raw)) !== resolved;
    }

    function explainSettings(stored) {
        var settings = resolveSettings(stored);
        var src = stored && typeof stored === 'object' ? stored : {};
        var adjusted = explicitlyDiffers(pick(src, ['speedStep', 'step']), settings.step)
            || explicitlyDiffers(pick(src, ['minSpeed', 'min']), settings.min)
            || explicitlyDiffers(pick(src, ['maxSpeed', 'max']), settings.max);
        return { settings: settings, adjusted: adjusted };
    }

    function clampSpeed(speed, limits) {
        var bounds = resolveSettings(limits);
        var n = roundSpeed(speed);
        if (!isFinite(n)) n = 1;
        if (n < bounds.min) return bounds.min;
        if (n > bounds.max) return bounds.max;
        return n;
    }

    function stepSpeed(current, delta, limits) {
        var base = roundSpeed(current);
        if (!isFinite(base)) base = 1;
        return clampSpeed(base + Number(delta), limits);
    }

    function formatSpeed(speed) {
        var n = clampSpeed(speed);
        return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') + 'x';
    }

    // Toolbar badges show about four characters. Prefer "1.5x"; drop the x,
    // then extra decimals, when the full label does not fit.
    function badgeText(speed) {
        var label = formatSpeed(speed);
        if (label.length <= 4) return label;
        var bare = label.slice(0, -1);
        if (bare.length <= 4) return bare;
        var n = clampSpeed(speed);
        for (var places = 2; places >= 0; places--) {
            var text = n.toFixed(places);
            if (text.length <= 4) return text;
        }
        return String(Math.round(n)).slice(0, 4);
    }

    // command is 'speed-up', 'speed-down', or 'speed-reset'.
    // stored is the options object (or null for the defaults). The step is
    // applied to the current rate; reset targets 1x, then the same clamp.
    function nextSpeed(current, command, stored) {
        if (command !== 'speed-reset' && command !== 'speed-up' && command !== 'speed-down') return null;
        var settings = resolveSettings(stored);
        if (command === 'speed-reset') return clampSpeed(1, settings);
        var delta = command === 'speed-up' ? settings.step : -settings.step;
        return stepSpeed(current, delta, settings);
    }

    function dismissOverlay() {
        var el = root.__cpsOverlay;
        if (!el) return;
        if (el._cpsFade) clearTimeout(el._cpsFade);
        if (el._cpsRemove) clearTimeout(el._cpsRemove);
        el._cpsFade = null;
        el._cpsRemove = null;
        if (el.parentNode) el.parentNode.removeChild(el);
        if (root.__cpsOverlay === el) root.__cpsOverlay = null;
    }

    // Best-effort toast. Failures here must not undo a speed change or leak nodes.
    function showSpeedOverlay(text) {
        try {
            if (typeof document === 'undefined' || !document.documentElement || !document.createElement) return;
            if (typeof setTimeout !== 'function') return;
            dismissOverlay();
            var el = document.createElement('div');
            el.setAttribute('data-custom-playback-speed', '1');
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            el.textContent = text;
            var decls = [
                'all:initial',
                'display:block',
                'position:fixed',
                'top:12px',
                'left:50%',
                'transform:translateX(-50%)',
                'z-index:2147483647',
                'width:max-content',
                'max-width:80vw',
                'box-sizing:border-box',
                'margin:0',
                'background:rgba(32,33,36,0.92)',
                'color:#fff',
                'font-family:system-ui,-apple-system,Segoe UI,sans-serif',
                'font-size:14px',
                'font-weight:600',
                'line-height:1.2',
                'padding:8px 12px',
                'border-radius:8px',
                'pointer-events:none',
                'white-space:nowrap',
                'opacity:1',
                'transition:opacity 180ms ease'
            ];
            // Inline !important so a page stylesheet cannot restyle or hide the toast.
            el.style.cssText = decls.join(';');
            if (typeof el.style.setProperty === 'function') {
                decls.forEach(function (decl) {
                    var split = decl.indexOf(':');
                    el.style.setProperty(decl.slice(0, split).trim(), decl.slice(split + 1).trim(), 'important');
                });
            }
            document.documentElement.appendChild(el);
            root.__cpsOverlay = el;
            el._cpsFade = setTimeout(function () {
                if (typeof el.style.setProperty === 'function') el.style.setProperty('opacity', '0', 'important');
                else el.style.opacity = '0';
                el._cpsRemove = setTimeout(dismissOverlay, FADE_MS);
            }, OVERLAY_MS);
        } catch (err) {
            // The page is still usable without the toast.
        }
    }

    // findVideos is installed by find-videos.js, injected just before this file.
    // Light-DOM videos come first, so videos[0] stays the first top-level one.
    function collectVideos() {
        try {
            var finder = root && typeof root.findVideos === 'function' ? root.findVideos : null;
            if (!finder && typeof findVideos === 'function') finder = findVideos;
            if (typeof finder === 'function') {
                var found = finder(document);
                if (found && typeof found.length === 'number') return Array.prototype.slice.call(found);
            }
        } catch (err) {}
        try {
            return Array.prototype.slice.call(document.querySelectorAll('video'));
        } catch (err2) {
            return [];
        }
    }

    // The popup reads this. The first video is the first top-level one, even
    // when a later video is the one actually playing.
    function readCurrentSpeed() {
        var videos = collectVideos();
        if (!videos.length) return { speed: null, text: 'No video', badge: '' };
        var speed = roundSpeed(videos[0].playbackRate);
        if (!isFinite(speed)) speed = 1;
        return { speed: speed, text: formatSpeed(speed), badge: badgeText(speed) };
    }

    // Absolute speed from the popup's input or a preset. Invalid input changes
    // nothing. The return shape matches runSpeedCommand so the badge code is shared.
    function runSetSpeed(speed) {
        var parsed = parseSpeedInput(speed);
        if (!parsed.ok) return { speed: null, text: '', badge: '' };
        var videos = collectVideos();
        if (!videos.length) {
            showSpeedOverlay('No video');
            return { speed: null, text: 'No video', badge: '' };
        }
        videos.forEach(function (video) { video.playbackRate = parsed.speed; });
        var text = formatSpeed(parsed.speed);
        showSpeedOverlay(text);
        return { speed: parsed.speed, text: text, badge: badgeText(parsed.speed) };
    }

    // Reads the first <video>, writes every video, and shows a short toast.
    // Returns { speed, text, badge } for the service worker. speed is null
    // when there is nothing to change.
    function runSpeedCommand(command, stored) {
        var videos = collectVideos();
        if (!videos.length) {
            showSpeedOverlay('No video');
            return { speed: null, text: 'No video', badge: '' };
        }
        var speed = nextSpeed(videos[0].playbackRate, command, stored);
        if (speed == null) return { speed: null, text: '', badge: '' };
        videos.forEach(function (video) { video.playbackRate = speed; });
        var text = formatSpeed(speed);
        showSpeedOverlay(text);
        return { speed: speed, text: text, badge: badgeText(speed) };
    }

    var api = {
        MIN_SPEED: MIN_SPEED,
        MAX_SPEED: MAX_SPEED,
        SPEED_STEP: SPEED_STEP,
        STEP_CHOICES: STEP_CHOICES,
        PRESETS: PRESETS,
        MAX_PRESETS: MAX_PRESETS,
        PRESETS_ERROR: PRESETS_ERROR,
        roundSpeed: roundSpeed,
        parseSpeed: parseSpeed,
        parseSpeedInput: parseSpeedInput,
        matchingPreset: matchingPreset,
        parsePresets: parsePresets,
        formatPresets: formatPresets,
        resolvePresets: resolvePresets,
        resolveSettings: resolveSettings,
        explainSettings: explainSettings,
        clampSpeed: clampSpeed,
        stepSpeed: stepSpeed,
        formatSpeed: formatSpeed,
        badgeText: badgeText,
        nextSpeed: nextSpeed,
        readCurrentSpeed: readCurrentSpeed,
        runSetSpeed: runSetSpeed,
        runSpeedCommand: runSpeedCommand,
        showSpeedOverlay: showSpeedOverlay,
        dismissOverlay: dismissOverlay
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    root.CustomPlaybackSpeed = api;
    root.runSpeedCommand = runSpeedCommand;
    root.readCurrentSpeed = readCurrentSpeed;
    root.runSetSpeed = runSetSpeed;
})(typeof globalThis !== 'undefined' ? globalThis : this);
