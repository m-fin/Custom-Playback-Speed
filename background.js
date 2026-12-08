// The toolbar button and Alt+Shift+S open popup.html (action.default_popup).
// _execute_action is that shortcut, so Chrome opens the popup instead of a page prompt.
// The popup messages this worker to set the speed badge, or the blocked-page "!".
// The step shortcuts (speed up, slow down, reset) run speed.js instead, with no prompt.
// Their step and limits come from chrome.storage.sync (the options page). speed.js applies
// them and falls back to its defaults when storage is missing or invalid.
// Chrome blocks extensions on some pages (chrome://, the Chrome Web Store, the New Tab page, PDFs).
// There, show a "!" badge with an explanation instead of failing silently.
// A keyboard command grants activeTab, so scripting.executeScript needs no extra host permission.
const BLOCKED_TITLE = "Chrome doesn't let extensions change videos on this page";
const DEFAULT_TITLE = 'Set playback speed';
const SPEED_COMMANDS = { 'speed-up': true, 'speed-down': true, 'speed-reset': true };
const SPEED_KEYS = ['speedStep', 'minSpeed', 'maxSpeed'];

async function readStoredSpeedSettings() {
    try {
        if (!chrome.storage || !chrome.storage.sync || typeof chrome.storage.sync.get !== 'function') return {};
        const items = await chrome.storage.sync.get(SPEED_KEYS);
        if (!items || typeof items !== 'object') return {};
        const stored = {};
        for (const key of SPEED_KEYS) {
            if (items[key] != null) stored[key] = items[key];
        }
        return stored;
    } catch (err) {
        return {};
    }
}

async function showBlocked(tabId) {
    await chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: '#b00020' });
    await chrome.action.setBadgeText({ tabId: tabId, text: '!' });
    await chrome.action.setTitle({ tabId: tabId, title: BLOCKED_TITLE });
}

// Same badge the step shortcuts show. The popup sends the page's result here
// so a typed speed, a preset, and a shortcut cannot drift apart.
async function presentSpeedResult(tabId, result) {
    if (result && typeof result.speed === 'number') {
        await chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: '#202124' });
        if (chrome.action.setBadgeTextColor) {
            await chrome.action.setBadgeTextColor({ tabId: tabId, color: '#ffffff' });
        }
        await chrome.action.setBadgeText({ tabId: tabId, text: String(result.badge || '').slice(0, 4) });
        await chrome.action.setTitle({ tabId: tabId, title: 'Playback speed ' + (result.text || result.speed) });
    } else if (result && result.text === 'No video') {
        await chrome.action.setBadgeText({ tabId: tabId, text: '' });
        await chrome.action.setTitle({ tabId: tabId, title: DEFAULT_TITLE });
    }
}

// The badge belongs to the page that blocked us: clear it when the tab navigates.
chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === 'loading') {
        chrome.action.setBadgeText({ tabId, text: '' });
        chrome.action.setTitle({ tabId, title: DEFAULT_TITLE });
    }
});

async function nudgeSpeed(tab, command) {
    const stored = await readStoredSpeedSettings();
    try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['find-videos.js', 'speed.js'] });
        const injected = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: function (command, stored) {
                var run = globalThis.runSpeedCommand;
                return run ? run(command, stored) : { speed: null, text: '', badge: '' };
            },
            args: [command, stored]
        });
        const result = injected && injected[0] && injected[0].result;
        await presentSpeedResult(tab.id, result);
    } catch (err) {
        await showBlocked(tab.id);
    }
}

chrome.commands.onCommand.addListener(async function (command) {
    if (!SPEED_COMMANDS[command]) return;
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs && tabs[0];
    if (!tab || tab.id == null) return;
    await nudgeSpeed(tab, command);
});

function fromThisExtension(sender) {
    if (!sender || !sender.id || !chrome.runtime || !chrome.runtime.id) return true;
    return sender.id === chrome.runtime.id;
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || typeof message !== 'object' || !fromThisExtension(sender)) return;
    if (message.type === 'show-blocked') {
        showBlocked(message.tabId).then(function () { sendResponse({ ok: true }); }, function () { sendResponse({ ok: false }); });
        return true;
    }
    if (message.type === 'present-speed') {
        presentSpeedResult(message.tabId, message.result).then(function () { sendResponse({ ok: true }); }, function () { sendResponse({ ok: false }); });
        return true;
    }
});
