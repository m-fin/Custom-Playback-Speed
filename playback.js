// The toolbar action no longer injects this file; the popup asks for the speed.
// This prompt stays so its behavior remains tested beside the unchanged bookmarklet.
// Asks for a speed and applies it to every <video> the page exposes:
// the top document, open shadow roots, and same-origin iframes.
// Chrome supports playback rates from 0.0625 to 16.
(function () {
    var MIN = 0.0625, MAX = 16;

    // findVideos is installed by find-videos.js, injected just before this file.
    // Without it, stay on the light DOM so a missed injection still does something.
    function collectVideos(doc) {
        try {
            if (typeof findVideos === 'function') {
                var found = findVideos(doc);
                if (found && typeof found.length === 'number') return Array.prototype.slice.call(found);
            }
        } catch (err) {}
        try {
            return Array.prototype.slice.call(doc.querySelectorAll('video'));
        } catch (err2) {
            return [];
        }
    }

    var videos = collectVideos(document);
    if (!videos.length) {
        alert('No video found on this page.');
        return;
    }
    var playing = videos.filter(function (v) { return !v.paused; })[0];
    var current = (playing || videos[0]).playbackRate;
    var input = prompt('Speed? (' + MIN + ' to ' + MAX + ')', String(current));
    if (input === null || input.trim() === '') {
        return; // cancelled or left empty: keep the current speed
    }
    var speed = parseFloat(input.trim().replace(',', '.').replace(/x$/i, ''));
    if (!isFinite(speed) || speed < MIN || speed > MAX) {
        alert('Please enter a number from ' + MIN + ' to ' + MAX + '.');
        return;
    }
    videos.forEach(function (v) { v.playbackRate = speed; });
})();
