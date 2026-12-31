// Renders popup.html and options.html and writes PNGs into demo/.
// chrome.* is stubbed here only. Nothing in this file is loaded by the extension.
// No websites are opened and no video is loaded.
//
// Requires Google Chrome on the machine (Playwright channel "chrome"):
//   npm install
//   npm run screenshots

import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = path.join(root, 'demo');

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon'
};

function serve(dir) {
    const rootResolved = path.resolve(dir);
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        const file = path.resolve(rootResolved, rel);
        if (file !== rootResolved && !file.startsWith(rootResolved + path.sep)) {
            res.writeHead(403);
            res.end('forbidden');
            return;
        }
        fs.readFile(file, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('not found');
                return;
            }
            const type = TYPES[path.extname(file)] || 'application/octet-stream';
            res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
            res.end(data);
        });
    });
    return new Promise((resolve, reject) => {
        server.listen(0, '127.0.0.1', () => resolve(server));
        server.on('error', reject);
    });
}

// Installed in the page before popup.js / options.js run.
// `state` is "ready" (a video at 1.5x) or "empty" (no video).
function installChromeStub(state) {
    var readResult = state === 'empty'
        ? { speed: null, text: 'No video', badge: '' }
        : { speed: 1.5, text: '1.5x', badge: '1.5x' };
    var stored = { speedStep: 0.25, minSpeed: 0.0625, maxSpeed: 16 };

    globalThis.chrome = {
        storage: {
            sync: {
                get: function () { return Promise.resolve(stored); },
                set: function () { return Promise.resolve(); }
            }
        },
        tabs: {
            query: function () { return Promise.resolve([{ id: 1 }]); }
        },
        scripting: {
            executeScript: function (details) {
                if (details && details.files) return Promise.resolve([]);
                var message = details && details.args && details.args[0];
                if (message && message.read) return Promise.resolve([{ result: readResult }]);
                if (message && typeof message.speed === 'number') {
                    return Promise.resolve([{ result: {
                        speed: message.speed,
                        text: String(message.speed) + 'x',
                        badge: String(message.speed)
                    } }]);
                }
                return Promise.resolve([{ result: readResult }]);
            }
        },
        runtime: {
            sendMessage: function () { return Promise.resolve({ ok: true }); }
        }
    };
}

async function shoot(browser, url, state, outfile, ready) {
    const context = await browser.newContext({
        deviceScaleFactor: 2,
        colorScheme: 'light',
        reducedMotion: 'reduce',
        viewport: { width: 960, height: 1200 },
        locale: 'en-US'
    });
    await context.addInitScript(installChromeStub, state);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(ready, null, { timeout: 5000 });
    await page.evaluate(() => {
        var active = document.activeElement;
        if (active && typeof active.blur === 'function') active.blur();
    });
    await page.locator('body').screenshot({ path: outfile });
    await context.close();
    if (errors.length) {
        throw new Error(outfile + ' had page errors:\n' + errors.join('\n'));
    }
}

function readyPopup() {
    var input = document.getElementById('speed');
    var current = document.querySelector('button.preset.current');
    var form = document.getElementById('speed-form');
    return !!(input && input.value === '1.5' && input.readOnly === false
        && current && current.textContent === '1.5x'
        && form && form.hidden === false);
}

function readyEmpty() {
    var notice = document.getElementById('notice');
    var form = document.getElementById('speed-form');
    return !!(notice && notice.hidden === false
        && notice.textContent === 'No video on this page'
        && form && form.hidden === true);
}

function readyOptions() {
    var step = document.getElementById('speed-step');
    var min = document.getElementById('min-speed');
    var max = document.getElementById('max-speed');
    var presets = document.getElementById('presets');
    return !!(step && step.value === '0.25'
        && min && min.value === '0.0625'
        && max && max.value === '16'
        && presets && presets.value === '0.5, 1, 1.25, 1.5, 1.75, 2, 2.5, 3');
}

async function main() {
    fs.mkdirSync(demoDir, { recursive: true });
    const server = await serve(root);
    const port = server.address().port;
    const origin = 'http://127.0.0.1:' + port;
    let browser;
    try {
        browser = await chromium.launch({
            channel: 'chrome',
            headless: true,
            args: ['--no-sandbox', '--disable-dev-shm-usage']
        });
        const shots = [
            [origin + '/popup.html', 'ready', path.join(demoDir, 'popup.png'), readyPopup],
            [origin + '/popup.html', 'empty', path.join(demoDir, 'popup-no-video.png'), readyEmpty],
            [origin + '/options.html', 'ready', path.join(demoDir, 'options.png'), readyOptions]
        ];
        for (const [url, state, outfile, ready] of shots) {
            await shoot(browser, url, state, outfile, ready);
            console.log('wrote', path.relative(root, outfile));
        }
    } finally {
        if (browser) await browser.close();
        await new Promise((resolve) => server.close(resolve));
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
