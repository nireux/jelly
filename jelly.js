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

// Online Mod (nb557), CDNVideoHub. Keep the provider's own playback and playlist.
(function (app) {
    'use strict';
    if (!app || !app.Component || !app.Component.create || !app.Reguest || window.jellyHub) return;

    var endpoint = /^https:\/\/plapi\.cdnvideohub\.com\/api\/v1\/player\/sv\/(playlist|video\/([^?#]+))(?:\?|$)/;
    var fields = ['mpeg2kUrl', 'mpeg4kUrl', 'mpegQhdUrl', 'mpegFullHdUrl', 'mpegHighUrl',
        'mpegMediumUrl', 'mpegLowUrl', 'mpegLowestUrl', 'mpegTinyUrl', 'hlsUrl'];

    function unpack(value) {
        if (typeof value === 'string') {
            try { value = JSON.parse(value); } catch (ignore) { return null; }
        }
        if (value && !value.items && !value.sources && value.data) value = value.data;
        return value;
    }

    function stream(value) {
        var obj = unpack(value);
        var src = obj && obj.sources;
        if (!src) return null;
        var clean = {};
        var found = false;
        fields.forEach(function (key) {
            var url = src[key];
            if (url && typeof url === 'object') url = url.url;
            if (typeof url === 'string' && /^(https?:)?\/\/\S+$/i.test(url.trim())) {
                clean[key] = url.trim();
                found = true;
            }
        });
        return found ? {sources: clean} : null;
    }

    function playlist(raw) {
        var json = unpack(raw);
        if (!json || !Array.isArray(json.items)) return null;
        json.items.forEach(function (item) {
            if (item && !item.vkId && item.vk_id && /^[a-zA-Z0-9_-]+$/.test(item.vk_id)) {
                item.vkId = item.vk_id;
            }
        });
        return json;
    }

    function voice(row) { return row.voiceStudio || row.voiceType || ''; }

    function reason(problem) {
        var status = problem && Number(problem.status);
        if (status > 0) return 'HTTP ' + status;
        if (status === 0) return problem.statusText === 'timeout' ? 'тайм-аут' : 'ошибка сети';
        return 'нет данных';
    }

    // Keep diagnostics local. Never log URLs, tokens, response bodies or headers.
    function notify(message) {
        if (app.Noty && app.Activity && (app.Activity.active() || {}).component === 'online_mod') {
            app.Noty.show('Jelly · CDNVideoHub · ' + message, {time: 9000});
        }
    }

    function attach(net) {
        var native = net.native;
        if (typeof native !== 'function') return;
        var list, listUrl, listOptions;
        net.native = function (url, done, fail, post, options) {
            var match = typeof url === 'string' && endpoint.exec(url);
            if (!match || post || typeof done !== 'function' || typeof fail !== 'function') {
                return native.apply(this, arguments);
            }

            function read(address, params, ok, bad) {
                net.timeout(10000);
                return native.call(net, address, ok, bad, false, params);
            }

            if (match[1] === 'playlist') {
                list = null;
                return read(url, options, function (raw) {
                    var json = playlist(raw);
                    if (json) {
                        list = json;
                        listUrl = url;
                        listOptions = options;
                    }
                    if (!json) notify('плейлист · неверный формат');
                    done(json);
                }, function (problem) {
                    notify('плейлист · ' + reason(problem));
                    return fail.apply(this, arguments);
                });
            }

            var rows = list && list.items.filter(function (row) {
                return row && String(row.vkId) === match[2];
            });
            var row = rows && rows.length === 1 && rows[0];
            if (!row || row.season == null || row.episode == null) {
                var args = Array.prototype.slice.call(arguments);
                args[2] = function (problem) {
                    notify('видео · ' + reason(problem) + ' · без привязки к серии');
                    return fail.apply(this, arguments);
                };
                return native.apply(this, args);
            }
            var first, change;
            var started = Date.now();
            var context = (/[?&]vt=./.test(url) ? 'vt+' : 'vt−') +
                (options && options.headers && options.headers.Origin ? ' · Origin+' : ' · Origin−');

            function report(problem, detail) {
                fail(problem || {});
                notify(first + ' · ' + context + (detail ? ' → ' + detail : ''));
            }

            function fetchVideo(address, bad) {
                return read(address, options, function (raw) {
                    var video = stream(raw);
                    if (!video) return bad(null, 'нет ссылки');
                    if (change) notify(first + ' → ' + change + ' · ссылка получена');
                    done(video);
                }, bad);
            }

            function refresh(problem, detail) {
                var status = problem && Number(problem.status);
                first = 'видео ' + (problem ? reason(problem) : detail || 'нет ссылки') +
                    ' (' + (Date.now() - started) + ' мс)';
                if (status === 401 || status === 429 || (problem && problem.statusText === 'abort')) {
                    return report(problem);
                }
                // Ask the original playlist for updated metadata once, using the same options.
                return read(listUrl, listOptions, function (raw) {
                    var fresh = playlist(raw);
                    if (!fresh) return report(problem, 'плейлист: неверный формат');
                    var candidates = fresh.items.filter(function (other) {
                        return other && String(other.season) === String(row.season) &&
                            String(other.episode) === String(row.episode) && voice(other) === voice(row) &&
                            other.vkId && /^[a-zA-Z0-9_-]+$/.test(other.vkId);
                    });
                    if (candidates.length !== 1) return report(problem, 'совпадений: ' + candidates.length);
                    var id = String(candidates[0].vkId);
                    var next = url.split('/video/')[0] + '/video/' + id;
                    // Same URL builder and vt representation as Online Mod getStream().
                    if (fresh.vt) next = app.Utils.addUrlComponent(next, 'vt=' + fresh.vt);
                    var newId = id !== match[2];
                    var newVt = String(fresh.vt || '') !== String(list.vt || '');
                    if (status === 403 && ((!newId && !newVt) || next === url || (list.vt && !fresh.vt))) {
                        return report(problem, list.vt && !fresh.vt ? 'нет нового vt' : 'ID и vt прежние');
                    }
                    change = newId ? (newVt ? 'новые ID и vt' : 'новый ID') : (newVt ? 'новый vt' : 'повтор');
                    return fetchVideo(next, function (error) {
                        report(error, change + ' · ' + (error ? reason(error) : 'нет ссылки'));
                    });
                }, function (error) {
                    report(error, 'обновление плейлиста · ' + reason(error));
                });
            }
            return fetchVideo(url, refresh);
        };
    }

    // Only decorate requests constructed synchronously by Online Mod.
    var create = app.Component.create;
    app.Component.create = function (object) {
        if (!object || object.component !== 'online_mod') return create.apply(this, arguments);
        var Request = app.Reguest;
        app.Reguest = function () {
            var net = new Request();
            attach(net);
            return net;
        };
        try { return create.apply(this, arguments); }
        finally { app.Reguest = Request; }
    };
    window.jellyHub = true;
}(window.Lampa));
