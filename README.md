# Custom-Playback-Speed
Chrome extension that allows you to set the playback speed of any video in your browser to whatever you want.

![Playback speed popup at 1.5x](demo/popup.png)

Click the toolbar button, or press **Alt+Shift+S**, to open the speed popup. It reads the current speed of the first video on the page and shows it in the field. Type a speed (for example `1.75`, `2,5` or `3x`) and press Enter, or pick a preset. The default presets are 0.5, 1, 1.25, 1.5, 1.75, 2, 2.5, and 3; you can change that list on the Options page. The preset that matches the current speed is highlighted. **−** and **+** move by your saved step and stay inside your minimum and maximum. Every video the extension finds switches to the speed you apply. Chrome allows speeds from 0.0625 to 16. An invalid entry shows an error in the popup.

Keyboard shortcuts (change any of them at `chrome://extensions/shortcuts`):

- **Alt+Shift+S**: open the speed popup
- **Alt+Shift+Period**: speed up by one step (0.25 by default)
- **Alt+Shift+Comma**: slow down by one step (0.25 by default)
- **Alt+Shift+0**: reset to 1x

The step shortcuts and the popup's − and + buttons start from the first video's current speed and apply the result to every video on the page, staying inside your minimum and maximum (0.0625–16 by default). A small overlay shows the new speed (for example `1.75x`) for about a second. The toolbar badge shows that speed, shortened to four characters when it has to. If the page has no video, the popup says **No video on this page** and the overlay says **No video**.

![Popup when the page has no video](demo/popup-no-video.png)

On pages where Chrome doesn't let extensions run (like `chrome://` pages, the Chrome Web Store and the New Tab page), the popup shows the same explanation as the red **!** tooltip, and the button shows that badge.

Videos inside an open shadow root (a web component) or a same-origin iframe are included too. The list still starts with videos in the top-level page, in document order. Step shortcuts and the popup take the current speed from that first video when the page has one. A closed shadow root stays hidden. A cross-origin iframe is skipped, so an embedded YouTube player on another site is left alone. `allFrames` injection would still need host permissions for that other site, and this extension adds neither. The bookmarklet only sees videos in the top-level page.

## Options
Right-click the toolbar button and choose **Options**, or open this extension's details at `chrome://extensions`.

![Options page](demo/options.png)

- **Speed step**: `0.05`, `0.1`, `0.25`, or `0.5`. The default is `0.25`, which is what the shortcuts and the popup's − and + buttons do until you change it.
- **Minimum and maximum**: optional tighter limits for those shortcuts and the popup step buttons. The defaults are `0.0625` and `16`. That is the range Chrome allows for playback rate, the same bounds the popup and the step math already use. A rate outside it raises `NotSupportedError`. Leave these at the defaults if you only want to change the step. Typing a speed or choosing a preset can still use any rate from 0.0625 to 16.
- **Popup presets**: the buttons in the popup. Enter 1 to 8 speeds from 0.0625 to 16, separated by commas or spaces, for example `0.5, 1, 1.25, 1.5, 2, 3`. A trailing `x` is allowed. A comma is a decimal point only when it cannot be a list separator: a single value such as `1,5`, or a comma inside a space-separated value such as `1,5 2`. With no spaces, two or more commas separate the list, so `1,5,2` is 1, 5, and 2. Duplicates are dropped and the list is sorted. **Restore defaults** puts the original eight presets back in the field; Save writes them. An invalid list shows an error under the field and is not saved.

A saved value that is not one of those steps, that is not a number, that sits outside 0.0625–16, or that puts the minimum above the maximum is ignored and that field falls back to its default. A saved preset list that is empty, unreadable, outside 0.0625–16, or not 1 to 8 unique speeds is ignored and the popup uses the default presets. Settings are stored with `chrome.storage.sync`. Step and limits apply the next time you use a step shortcut or the popup's − and + buttons. Presets apply the next time you open the popup. The only permission added for this is `storage`. The extension still has no host permissions.

The popup accepts any speed from 0.0625 to 16. Reset targets 1x, or the nearest configured limit when 1x is outside it.

[Chrome Webstore Link](https://chrome.google.com/webstore/detail/custom-playback-speed/giolnpkidakdmghddhlikfjbakcgejld)

## Install from source
1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose this folder.

Uses Manifest V3 (`activeTab`, `scripting`, and `storage`). It only runs in the tab you click, or the active tab when you press a shortcut.

## Bookmarklet
Or, get it in bookmarklet form. Just paste the following into the "URL" section of a chrome bookmark link:

```
javascript:(function(){var v=[].slice.call(document.querySelectorAll('video'));if(!v.length){alert('No video found on this page.');return}var x=prompt('Speed? (0.0625 to 16)',String(v[0].playbackRate));if(x===null||x.trim()==='')return;var s=parseFloat(x.trim().replace(',','.').replace(/x$/i,''));if(!isFinite(s)||s<0.0625||s>16){alert('Please enter a number from 0.0625 to 16.');return}v.forEach(function(e){e.playbackRate=s})})();
```

## Tests
```sh
node --test test/*.test.js
```

## Regenerate screenshots
The pictures above are the popup and the options page, rendered in headless Chrome with stubbed `chrome.*` APIs. No websites are loaded. Google Chrome needs to be installed locally.

```sh
npm install
npm run screenshots
```
