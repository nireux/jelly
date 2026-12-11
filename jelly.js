(function () {
    'use strict';

    var app = window.Lampa;
    var supportedVersions = ['3.5.1', '3.5.3'];
    if (!app || !app.Manifest || supportedVersions.indexOf(app.Manifest.app_version) === -1 ||
        !app.Player || !app.Player.listener || !app.PlayerPlaylist ||
        window.jellyInstalled) {
        return;
    }

    var playlist = app.PlayerPlaylist;

    function canWrap(data, descriptor) {
        return descriptor
            ? descriptor.configurable && descriptor.writable
            : Object.isExtensible(data);
    }

    function armPrerollSkip(data) {
        var originalFlag = Object.getOwnPropertyDescriptor(data, 'continue_play');
        var originalGet = Object.getOwnPropertyDescriptor(playlist, 'get');

        if (!canWrap(data, originalFlag) || !originalGet ||
            !originalGet.writable || typeof originalGet.value !== 'function') {
            return;
        }

        // IMA.getMediaType checks continue_play and reads the playlist twice.
        // Restore the real playlist before the player emits its start event.
        var reads = 0;
        var active = true;
        var cleanupTimer;

        function restore() {
            if (!active) return;
            active = false;
            clearTimeout(cleanupTimer);

            if (playlist.get === getPrerollPlaylist) {
                playlist.get = originalGet.value;
            }

            var flag = Object.getOwnPropertyDescriptor(data, 'continue_play');
            if (flag && flag.get === readContinueFlag) {
                if (originalFlag) Object.defineProperty(data, 'continue_play', originalFlag);
                else delete data.continue_play;
            }
        }

        function getPrerollPlaylist() {
            reads += 1;
            if (reads === 2) restore();
            return [data];
        }

        function readContinueFlag() {
            playlist.get = getPrerollPlaylist;
            return true;
        }

        Object.defineProperty(data, 'continue_play', {
            configurable: true,
            enumerable: originalFlag ? originalFlag.enumerable : false,
            get: readContinueFlag,
            set: function (value) {
                restore();
                data.continue_play = value;
            }
        });

        cleanupTimer = setTimeout(restore, 0);
    }

    function onCreate(event) {
        var data = event.data;
        if (!data || typeof data !== 'object') return;

        var originalRegion = Object.getOwnPropertyDescriptor(data, 'ad_region');
        if (!canWrap(data, originalRegion)) return;

        // Preroll.show writes ad_region immediately before checking the media type.
        // Wait for that write so other create handlers see the original playback flags.
        function readRegion() {
            return originalRegion && originalRegion.value;
        }

        function restoreRegion() {
            var region = Object.getOwnPropertyDescriptor(data, 'ad_region');
            if (!region || region.get !== readRegion) return;

            if (originalRegion) Object.defineProperty(data, 'ad_region', originalRegion);
            else delete data.ad_region;
        }

        var expiration = setTimeout(restoreRegion, 60000);
        Object.defineProperty(data, 'ad_region', {
            configurable: true,
            enumerable: originalRegion ? originalRegion.enumerable : false,
            get: readRegion,
            set: function (value) {
                clearTimeout(expiration);
                restoreRegion();
                data.ad_region = value;

                try {
                    armPrerollSkip(data);
                } catch (error) {
                    console.warn('[jelly] Could not prepare preroll skip:', error);
                }
            }
        });
    }

    window.Lampa.Player.listener.follow('create', onCreate);
    window.jellyInstalled = true;
    console.log('[jelly] Active');
}());
