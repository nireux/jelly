// Lampa 3.5.8 TV - skip the CUB preroll check for regular video.
(function (app) {
    'use strict';
    var events = app && app.Player && app.Player.listener;
    if (!events || typeof events.follow !== 'function' || window.jellyTV358) return;

    // Replace a plain field temporarily. Never overwrite another plugin's getter.
    function intercept(item, key, timeout, onWrite, onRead) {
        var saved = Object.getOwnPropertyDescriptor(item, key);
        if (saved ? !saved.configurable || !saved.writable : key in item || !Object.isExtensible(item)) return;

        function restore() {
            clearTimeout(timer);
            var current = Object.getOwnPropertyDescriptor(item, key);
            if (!current || current.get !== read) return;
            if (saved) Object.defineProperty(item, key, saved);
            else delete item[key];
        }

        function read() {
            return onRead ? onRead(restore) : saved && saved.value;
        }

        Object.defineProperty(item, key, {
            configurable: true,
            enumerable: saved ? saved.enumerable : false,
            get: read,
            set: function (value) {
                restore();
                item[key] = value;
                if (onWrite) onWrite();
            }
        });
        var timer = setTimeout(restore, timeout);
    }

    events.follow('create', function (event) {
        var item = event && event.data;
        if (!item || typeof item !== 'object' || item.iptv) return;

        // Preroll.show writes ad_region immediately before IMA.getMediaType.
        intercept(item, 'ad_region', 60000, function () {
            // Torrent/YouTube can short-circuit the second read. Leave them alone.
            if (item.torrent_hash || item.youtube || item.iptv) return;
            var reads = 0;
            intercept(item, 'iptv', 0, null, function (restore) {
                // In 3.5.8 the first read fills type.iptv, the second fills type.any.
                // Restore before the synchronous playback callback runs.
                if (++reads === 2) restore();
                return true;
            });
        });
    });
    window.jellyTV358 = true;
}(window.Lampa));
