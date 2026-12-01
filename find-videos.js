// Collects <video> elements under a document, element, or shadow root.
// Light-DOM videos of each root come first, in querySelectorAll order, so the
// first video stays the first top-level one whenever the page has any.
// Open shadow roots and same-origin iframes are walked after that.
// Closed shadow roots expose no shadowRoot. Cross-origin frames throw on
// contentDocument and are skipped. This function does not throw.
(function (root) {
    function snapshot(list) {
        var copy = [];
        try {
            if (!list || typeof list.length !== 'number') return copy;
            for (var i = 0; i < list.length; i++) copy.push(list[i]);
        } catch (err) {}
        return copy;
    }

    function query(node, selector) {
        try {
            if (node && typeof node.querySelectorAll === 'function') {
                return snapshot(node.querySelectorAll(selector));
            }
        } catch (err) {}
        return [];
    }

    function shadowOf(el) {
        try {
            return el && el.shadowRoot ? el.shadowRoot : null;
        } catch (err) {
            return null;
        }
    }

    function frameDocument(el) {
        var tag = '';
        try {
            tag = el && (el.tagName || el.nodeName) || '';
        } catch (err) {
            return null;
        }
        if (String(tag).toLowerCase() !== 'iframe') return null;
        try {
            return el.contentDocument || null;
        } catch (err) {
            return null;
        }
    }

    function findVideos(node) {
        var videos = [];
        var seenVideos = [];
        var seenRoots = [];

        function addVideo(video) {
            if (!video || seenVideos.indexOf(video) !== -1) return;
            seenVideos.push(video);
            videos.push(video);
        }

        function walk(current) {
            if (current == null) return;
            if (typeof current !== 'object' && typeof current !== 'function') return;
            if (seenRoots.indexOf(current) !== -1) return;
            seenRoots.push(current);

            var light = query(current, 'video');
            for (var i = 0; i < light.length; i++) addVideo(light[i]);

            // An element passed as root has its own shadow; a document does not.
            var ownShadow = shadowOf(current);
            if (ownShadow) walk(ownShadow);

            var elements = query(current, '*');
            for (var j = 0; j < elements.length; j++) {
                var shadow = shadowOf(elements[j]);
                if (shadow) walk(shadow);
                var doc = frameDocument(elements[j]);
                if (doc) walk(doc);
            }
        }

        try {
            walk(node);
        } catch (err) {}
        return videos;
    }

    var api = { findVideos: findVideos };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.findVideos = findVideos;
})(typeof globalThis !== 'undefined' ? globalThis : this);
