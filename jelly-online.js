// Jelly Online 3.0.0 | Lampa 3.5.8 | ES5
(function (w, $) {
  'use strict';
  var L = w.Lampa;
  if (!L || !$ || w.JellyOnline || !L.Listener || !L.Select) return;
  var api = 'https://aniliberty.top/api/v1/',
    arc = 'https://archive.org/';
  var version = '3.0.0',
    serial = 0,
    stats = {},
    probeCache = {},
    nextTimer;
  function get(k, d) {
    return L.Storage.get('jelly_online_' + k, d);
  }
  function put(k, v) {
    L.Storage.set('jelly_online_' + k, v);
  }
  function safe(x) {
    return String(x == null ? '' : x)
      .replace(/[<>&"'\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 150);
  }
  function norm(x) {
    return safe(x)
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-z0-9а-я]+/g, ' ')
      .trim();
  }
  function urlOK(s) {
    return typeof s === 'string' && /^https:\/\/[a-z0-9.-]+(?::\d+)?\/[^\s<>"'\\]+$/i.test(s);
  }
  function num(x) {
    return /^\d{1,5}$/.test(String(x)) ? Number(x) : 0;
  }
  function note(s) {
    L.Noty.show('Jelly Online · ' + safe(s), { time: 4800 });
  }
  function item(title, subtitle, run, selected) {
    return { title: safe(title), subtitle: safe(subtitle), run: run, selected: !!selected };
  }
  function menu(title, items, back) {
    L.Select.show({
      title: safe(title),
      items: items,
      onSelect: function (x) {
        if (x.run) x.run();
      },
      onBack: back
    });
  }
  function call(url, kind, cb) {
    var x = new XMLHttpRequest(),
      sent = false;
    function finish(err, val) {
      if (sent) return;
      sent = true;
      cb(err, val);
    }
    try {
      x.open(kind === 'head' ? 'HEAD' : 'GET', url, true);
      x.timeout = kind === 'json' ? 9000 : 3200;
      x.onerror = function () {
        finish('сеть или CORS');
      };
      x.ontimeout = function () {
        finish('тайм-аут');
      };
      x.onabort = function () {
        finish('отменено');
      };
      x.onprogress = function (e) {
        if (e.loaded > (kind === 'json' ? 12582912 : 2097152)) {
          finish('слишком большой ответ');
          x.abort();
        }
      };
      x.onload = function () {
        if (x.status < 200 || x.status >= 300) return finish('HTTP ' + x.status);
        if (kind === 'embed') return finish(null, x.responseText);
        if (kind === 'head')
          return finish(null, !/text\/html/i.test(x.getResponseHeader('Content-Type') || ''));
        if (kind === 'hls')
          return finish(
            null,
            /^\s*#EXTM3U/.test(x.responseText) && /#EXT(INF|-X-STREAM-INF):/.test(x.responseText)
          );
        var obj;
        try {
          obj = JSON.parse(x.responseText);
        } catch (e) {
          return finish('неверный ответ');
        }
        finish(null, obj);
      };
      x.send();
    } catch (e) {
      if (sent) throw e;
      finish('запрос недоступен');
    }
  }
  function json(url, cb) {
    call(url, 'json', cb);
  }
  function parallel(tasks, done) {
    var left = tasks.length,
      result = [];
    if (!left) return done([]);
    tasks.forEach(function (task, i) {
      task(function (v) {
        result[i] = v;
        if (!--left) done(result);
      });
    });
  }
  function probe(s, cb) {
    var key = s.url,
      entry = probeCache[key];
    if (entry && Date.now() - entry.at < 60000) return cb(entry.value);
    if (!/\.m3u8(?:[?#]|$)|\.mp4(?:[?#]|$)/i.test(key)) return cb(0);
    var hls = /\.m3u8(?:[?#]|$)/i.test(key);
    call(key, hls ? 'hls' : 'head', function (err, valid) {
      // A blocked browser probe says nothing about native LG playback.
      var value = err
        ? (hls && /^HTTP /.test(err)) || /^HTTP (404|410)$/.test(err)
          ? -1
          : 0
        : valid
          ? 1
          : -1;
      if (Object.keys(probeCache).length >= 50) probeCache = {};
      probeCache[key] = { at: Date.now(), value: value };
      cb(value);
    });
  }
  function score(s) {
    return stats['@' + s.source] || 0;
  }
  function rank(list, max, preferred) {
    return list.slice().sort(function (a, b) {
      var ap = max && a.q > max,
        bp = max && b.q > max;
      return (
        Number(blocked(a)) - Number(blocked(b)) ||
        Number(ap) - Number(bp) ||
        Number(b.source === preferred) - Number(a.source === preferred) ||
        (!max ? Number(!!b.adaptive) - Number(!!a.adaptive) : 0) ||
        (ap ? a.q - b.q : b.q - a.q) ||
        score(b) - score(a)
      );
    });
  }
  function blocked(s) {
    var p = probeCache[s.url];
    return !!(p && p.value < 0 && Date.now() - p.at < 60000);
  }
  function pick(list, done) {
    var head = list
      .filter(function (s) {
        return !blocked(s);
      })
      .slice(0, 3);
    if (!head.length) return done(list[0], true);
    // Check independent candidates concurrently, but prefer the selected quality.
    parallel(
      head.map(function (s) {
        return function (cb) {
          probe(s, cb);
        };
      }),
      function (states) {
        var i = states.indexOf(1);
        if (i < 0) i = states.indexOf(0);
        if (i >= 0) return done(head[i], false);
        var other = list.filter(function (s) {
          return !blocked(s);
        });
        done(other[0] || list[0], !other.length);
      }
    );
  }
  function row(source, voice, season, episode, q, url) {
    return {
      source: safe(source),
      voice: safe(voice),
      season: num(season),
      ep: num(episode),
      q: num(q),
      url: url
    };
  }
  function uniq(rows) {
    var seen = {};
    return rows.filter(function (s) {
      if (!s.voice || !s.source || !urlOK(s.url) || /uaflix/i.test(s.source + ' ' + s.url)) return false;
      var k = [s.season, s.ep, s.voice, s.url].join('|');
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }
  function values(rows, prop) {
    var all = [];
    rows.forEach(function (s) {
      if (all.indexOf(s[prop]) === -1) all.push(s[prop]);
    });
    return all;
  }
  // Public guest catalog. Never read credentials from Lampa or other extensions.
  var filmixSession = '';
  function filmixQuery(action, story, cb) {
    if (!filmixSession) {
      for (var i = 0; i < 16; i++) filmixSession += Math.floor(Math.random() * 16).toString(16);
    }
    var scheme = w.location && w.location.protocol === 'http:' ? 'http:' : 'https:';
    var url =
      scheme +
      '//filmixapp.cyou/api/v2/' +
      action +
      '?user_dev_id=' +
      filmixSession +
      '&user_dev_name=Jelly%20Online&user_dev_token=&user_dev_vendor=Lampa&user_dev_os=webOS&user_dev_apk=3.0.0&app_lang=ru-rRU';
    if (story) url += '&story=' + encodeURIComponent(story);
    json(url, function (err, obj) {
      if (err && scheme === 'https:' && err === 'сеть или CORS') err = 'HTTPS API недоступен';
      cb(err, obj);
    });
  }
  function studio(label, originalRu) {
    var v = safe(label),
      k = ' ' + norm(v) + ' ';
    if (
      !v ||
      /заблокир|правообладател|трейлер|субтит|укр|укра|[іїєґ]|польск|английск|белорус|казах|татар|узбек|грузин|комментар|commentary|delete|subtitle|trailer|uaflix|1\s*\+\s*1/i.test(
        v
      ) ||
      / (ukr|uk|ua|eng|en|de|pl|jpn|jap|fr|ger|pol|kaz|ita|tur|uzb|esp|subs|vip) /.test(k)
    )
      return '';
    if (/оригинал|original| orig /.test(k) && !originalRu && !/ рус |русск| rus /.test(k)) return '';
    if (/оригинал/.test(k)) return 'Оригинал (русский)';
    if (/ (?:стс|ctc) /.test(k)) return 'СТС';
    if (/param(?:o|a)unt comedy/.test(k)) return 'Paramount Comedy';
    if (/кураж бамбей|куражбамбей/.test(k)) return 'Кураж-Бамбей';
    if (/ lostfilm | lost film /.test(k)) return 'LostFilm';
    if (/ tvshows | tv shows /.test(k)) return 'TVShows';
    if (
      !/[а-яё]/i.test(v) &&
      !/ (?:rus|ru|newstudio|alexfilm|baibako|hdrezka|ideafilm|coldfilm|ams|dubstudio|dubbing|redheadsound|jaskier|kerob|anidub|anilibria) /.test(
        k
      )
    )
      return '';
    return v;
  }
  function filmixRows(post) {
    var rows = [],
      p = post && post.player_links;
    if (!p || post.blocked || post.paid) return rows;
    var ru =
      post.original_language === 'ru' ||
      [].concat(post.countries || []).some(function (c) {
        return /^(Россия|СССР)$/i.test(c);
      });
    function one(file, voice, s, e) {
      if (!file || file.blocked || typeof file.link !== 'string') return;
      var address = file.link;
      if (
        !/^https:\/\/(?:[a-z0-9-]+\.)+(?:werkecdn\.me|cdnsqu\.com)\//i.test(address) ||
        /\/abuse_|\/preview\//i.test(address)
      )
        return;
      voice = studio(voice, ru);
      if (!voice) return;
      var fmt = address.match(/\[([\d,]+)\](?=\.mp4(?:\?|$))/i);
      var qs = fmt ? fmt[1].split(',') : file.qualities;
      if (!Array.isArray(qs)) return;
      qs.forEach(function (value) {
        var q = num(value);
        if (!q || q > 480) return;
        var link = fmt
          ? address.replace(fmt[0], String(q))
          : address.replace(/%s(?=\.mp4(?:\?|$))/i, String(q));
        if (!/_\d+\.mp4(?:\?|$)/i.test(link) || !new RegExp('_' + q + '\\.mp4(?:\\?|$)', 'i').test(link))
          return;
        var direct = row('Filmix', voice, s, e, q, link);
        direct.issued = Date.now();
        rows.push(direct);
      });
    }
    Object.keys(p.playlist || {}).forEach(function (s) {
      if (!num(s)) return;
      var season = p.playlist[s];
      Object.keys(season || {}).forEach(function (voice) {
        var files = season[voice];
        Object.keys(files || {}).forEach(function (e) {
          if (num(e)) one(files[e], voice, s, e);
        });
      });
    });
    if (!rows.length)
      Object.keys(p.movie || {}).forEach(function (key) {
        var f = p.movie[key];
        if (f) one(f, f.translation, 0, 0);
      });
    return uniq(rows);
  }
  function filmix(query, done) {
    filmixQuery('search', query, function (err, items) {
      var hits = [];
      if (Array.isArray(items))
        items.slice(0, 30).forEach(function (r) {
          if (!r || !numId(r.id) || !r.title || r.blocked || r.paid) return;
          hits.push({
            name: safe(r.title),
            year: num(r.year),
            id: 'fx:' + r.id,
            label: 'Filmix · до 480p',
            load: function (cb) {
              filmixQuery('post/' + r.id, '', function (problem, post) {
                var rows =
                  post &&
                  String(post.id) === String(r.id) &&
                  norm(post.title) === norm(r.title) &&
                  (!r.year || Number(post.year) === Number(r.year))
                    ? filmixRows(post)
                    : [];
                cb(problem || (!rows.length ? 'Нет русских потоков в гостевом режиме' : null), rows);
              });
            }
          });
        });
      done({ name: 'Filmix', hits: hits, err: err || (!Array.isArray(items) ? 'Нет ответа каталога' : '') });
    });
  }
  // Read plain JSON fields only. Never execute scripts or insert provider markup.
  function collapseRows(text) {
    var list = [],
      fields = {},
      section = '';
    if (typeof text !== 'string' || /^\s*blocked\s*:\s*true\b/im.test(text)) return list;
    text.split(/\r?\n/).forEach(function (line) {
      var part = line.match(/^\s*(seasons|source|playlist|hls|audio)\s*:\s*(.+)$/);
      if (!part) return;
      var k = part[1];
      if (k === 'source' || k === 'playlist') {
        section = k;
        return;
      }
      if (!section) return;
      try {
        fields[k] = JSON.parse(part[2].trim().replace(/,$/, ''));
      } catch (ignore) {}
    });
    function add(d, s, e) {
      if (
        !d ||
        d.blocked ||
        !d.audio ||
        !Array.isArray(d.audio.names) ||
        !urlOK(d.hls) ||
        !/\.m3u8(?:[?#]|$)/i.test(d.hls)
      )
        return;
      d.audio.names.forEach(function (name, i) {
        var v = studio(name, false);
        if (!v) return;
        var r = row('Collaps', v, s, e, 0, d.hls);
        r.issued = Date.now();
        r.trackIndex = i;
        r.trackName = name;
        r.adaptive = true;
        list.push(r);
      });
    }
    if (Array.isArray(fields.seasons)) {
      fields.seasons.forEach(function (s) {
        if (!s || s.blocked || !num(s.season) || !Array.isArray(s.episodes)) return;
        s.episodes.forEach(function (e) {
          if (e && num(e.episode)) add(e, s.season, e.episode);
        });
      });
    } else if (section === 'source') add(fields, 0, 0);
    return uniq(list);
  }
  function collapseId(movie) {
    var imdb = movie.imdb_id || (movie.external_ids || {}).imdb_id;
    var kp = movie.kinopoisk_id || movie.kp_id || (movie.source === 'kinopoisk' ? movie.id : 0);
    if (/^tt\d{5,12}$/.test(imdb)) return 'imdb/' + imdb;
    if (numId(kp) && Number(kp)) return 'kp/' + kp;
    return '';
  }
  function collaps(movie, done) {
    var id = collapseId(movie);
    if (!id) return done({ name: 'Collaps', hits: [], err: 'У карточки нет IMDb или Кинопоиск ID' });
    var hit = {
      id: 'co:' + id,
      name: safe(movie.title || movie.name),
      year: String(movie.release_date || movie.first_air_date || '').slice(0, 4),
      label: 'Collaps · HLS',
      load: function (cb) {
        call('https://api.delivembd.ws/embed/' + id, 'embed', function (err, html) {
          var rows = collapseRows(html);
          cb(err || (!rows.length ? 'Нет открытых русских потоков Collaps' : null), rows);
        });
      }
    };
    done({ name: 'Collaps', hits: [hit] });
  }
  function pairDirect(movie, hits) {
    var col = hits.filter(function (h) {
      return /^co:/.test(h.id);
    })[0];
    if (!col || !num(col.year)) return;
    var same = hits.filter(function (h) {
      return /^fx:/.test(h.id) && norm(h.name) === norm(col.name) && String(h.year) === String(col.year);
    });
    if (same.length !== 1) return;
    var tv = !!(movie.name || movie.first_air_date || movie.number_of_seasons || movie.media_type === 'tv');
    return {
      id: col.id,
      name: 'Filmix + Collaps · ' + col.name,
      label: 'Общий выбор озвучек и резерв',
      load: function (cb, refresh) {
        parallel(
          [col, same[0]].map(function (h) {
            return function (next) {
              h.load(function (err, rows) {
                next(
                  (rows || []).filter(function (s) {
                    return !!s.ep === tv;
                  })
                );
              }, refresh);
            };
          }),
          function (results) {
            var a = results[0],
              b = results[1];
            if (!a.length && !b.length) return cb('Оба источника недоступны', []);
            if (!refresh && (!a.length || !b.length))
              note('Ответил только ' + (a.length ? 'Collaps' : 'Filmix'));
            cb(null, uniq(a.concat(b)));
          }
        );
      }
    };
  }
  function setAudio(work, s) {
    work.jellyAudio =
      typeof s.trackIndex === 'number' ? { index: s.trackIndex, name: s.trackName, url: s.url } : null;
  }
  if (L.PlayerVideo && L.PlayerVideo.listener && typeof L.PlayerVideo.listener.follow === 'function') {
    L.PlayerVideo.listener.follow('tracks', function (event) {
      var work = L.Player.playdata && L.Player.playdata(),
        want = work && work.jellyOnline && work.jellyAudio;
      if (!want || work.url !== want.url || !event || !event.tracks || !event.tracks.length) return;
      var tracks = Array.prototype.slice.call(event.tracks);
      var choice =
        tracks.filter(function (t) {
          return (
            norm(t.name || t.label) === norm(want.name) || norm(t.name || t.label) === 'rus' + want.index
          );
        })[0] || tracks[want.index];
      if (!choice || !/^(?:ru|rus|und|)(?:[-_]\w+)?$/i.test(choice.language || choice.lang || '')) {
        note('Проверьте дорожку в меню плеера');
        return;
      }
      work.jellyAudio = null;
      try {
        tracks.forEach(function (t) {
          if (t !== choice && t.enabled === true) t.enabled = false;
        });
        choice.enabled = true;
        tracks.forEach(function (t) {
          try {
            t.selected = t === choice;
          } catch (ignore) {}
        });
      } catch (e) {
        note('Выберите озвучку в меню плеера');
      }
    });
  }

  function release(r) {
    var a = [];
    if (!r || r.is_blocked_by_geo || r.is_blocked_by_copyrights || !Array.isArray(r.episodes)) return a;
    r.episodes.forEach(function (e) {
      if (!e) return;
      var movie = r.type && r.type.value === 'MOVIE' && r.episodes.length === 1;
      if (!movie && !num(e.ordinal)) return;
      [1080, 720, 480].forEach(function (q) {
        if (e['hls_' + q])
          a.push(row('AniLibria', 'AniLibria', movie ? 0 : 1, movie ? 0 : e.ordinal, q, e['hls_' + q]));
      });
    });
    return uniq(a);
  }
  function anime(query, done) {
    json(api + 'app/search/releases?query=' + encodeURIComponent(query), function (err, data) {
      var hits = [];
      if (Array.isArray(data))
        data.slice(0, 24).forEach(function (r) {
          if (
            !r ||
            !r.name ||
            !r.name.main ||
            !numId(r.id) ||
            r.is_blocked_by_geo ||
            r.is_blocked_by_copyrights
          )
            return;
          hits.push({
            name: r.name.main,
            year: r.year,
            label: 'AniLibria',
            id: 'ani:' + r.id,
            load: function (cb) {
              json(api + 'anime/releases/' + r.id, function (error, obj) {
                cb(error, release(obj));
              });
            }
          });
        });
      done({ name: 'AniLibria', err: err, hits: hits });
    });
  }
  function numId(id) {
    return /^\d{1,12}$/.test(String(id));
  }
  function dub(text) {
    var tag = norm(text),
      key = tag.replace(/ /g, '');
    var names = [
      'LostFilm',
      'Кураж-Бамбей',
      'Кубик в Кубе',
      'HDRezka Studio',
      'NewStudio',
      'AniLibria',
      'AniDub',
      'StudioBand',
      'Дубляж',
      'Русская озвучка'
    ];
    return (
      names.filter(function (name) {
        return key.indexOf(norm(name).replace(/ /g, '')) >= 0;
      })[0] || 'Русская дорожка'
    );
  }
  function archived(meta, id) {
    if (
      !meta ||
      !meta.metadata ||
      !Array.isArray(meta.files) ||
      meta.is_dark ||
      String(meta.metadata['access-restricted-item']) === 'true'
    )
      return [];
    var audio = [].concat(meta.metadata.language || []).map(norm);
    if (
      !audio.some(function (x) {
        return /^(ru|rus|russian|русский)$/.test(x);
      })
    )
      return [];
    var out = [],
      files = meta.files.filter(function (f) {
        return (
          f &&
          !f.private &&
          typeof f.name === 'string' &&
          /\.mp4$/i.test(f.name) &&
          !/(trailer|тизер|трейлер|sample|preview)/i.test(f.name) &&
          !/(^|\/)\.\.?(\/|$)/.test(f.name)
        );
      });
    function base(n) {
      return n.replace(/(?:\.ia)?\.mp4$/i, '');
    }
    var multi =
      files.length &&
      files.some(function (f) {
        return base(f.name) !== base(files[0].name);
      });
    var servers = [];
    // Only use mirrors declared by the archive for this particular public item.
    if (
      typeof meta.dir === 'string' &&
      /^\/[0-9]+\/items\/[^/]+$/.test(meta.dir) &&
      meta.dir.split('/').pop() === id &&
      Array.isArray(meta.workable_servers)
    ) {
      servers = meta.workable_servers
        .filter(function (h) {
          return /^ia\d+\.[a-z0-9-]+\.archive\.org$/i.test(h);
        })
        .slice(0, 2);
    }
    var folder = /^archive-(.+)-youtube-channel$/i.exec(id);
    var owner = folder ? folder[1] : safe([].concat(meta.metadata.creator || [])[0]);
    files.forEach(function (f) {
      var n = f.name,
        match =
          n.match(/(?:s|сезон[ ._-]*)(\d{1,2})[ ._-]*(?:e|серия[ ._-]*)(\d{1,4})/i) ||
          n.match(/(?:^|[ ._-])(\d{1,2})x(\d{1,3})(?:\D|$)/i);
      var title = dub(n + ' ' + meta.metadata.title);
      if (owner && /дубляж|озвучка|русская дорожка/i.test(title)) title += ' · ' + owner;
      if (!match && multi) title = base(n).split('/').pop();
      var path = n
        .split('/')
        .map(function (p) {
          return encodeURIComponent(p).replace(/'/g, '%27');
        })
        .join('/');
      function add(source, link) {
        var r = row(source, title, match ? match[1] : 0, match ? match[2] : 0, f.height, link);
        r.seconds = Number(f.length) || 0;
        out.push(r);
      }
      if (servers.length < 2) servers = [];
      servers.forEach(function (host, i) {
        add('Архив RU · ' + (i + 1), 'https://' + host + meta.dir + '/' + path);
      });
      if (servers.length < 2)
        add('Internet Archive', arc + 'download/' + encodeURIComponent(id) + '/' + path);
    });
    return uniq(out);
  }
  function peer(query, done) {
    var url =
      'https://sepiasearch.org/api/v1/search/videos?search=' +
      encodeURIComponent(query) +
      '&languageOneOf=ru&nsfw=false&count=20';
    function valid(v) {
      return (
        v && !v.nsfw && !v.isLive && v.language && v.language.id === 'ru' && v.privacy && v.privacy.id === 1
      );
    }
    json(url, function (err, data) {
      var hits = [];
      if (data && Array.isArray(data.data))
        data.data.forEach(function (v) {
          if (!valid(v) || !v.channel || !v.name || !/^[a-f0-9-]{36}$/i.test(v.uuid)) return;
          var host = v.channel.host;
          if (
            !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(host) ||
            /(?:\.local|\.localhost|\.internal|\.lan)$|uaflix/i.test(host)
          )
            return;
          var full = norm(v.name),
            q = norm(query);
          if (!q || (' ' + full + ' ').indexOf(' ' + q + ' ') < 0) return;
          hits.push({
            name: v.name,
            id: 'pt:' + v.uuid,
            label: 'PeerTube · ' + safe(v.channel.displayName || host),
            load: function (cb) {
              json('https://' + host + '/api/v1/videos/' + v.uuid, function (error, obj) {
                if (error || !valid(obj) || obj.uuid !== v.uuid) return cb(error || 'Видео недоступно', []);
                var rows = [],
                  voice = dub(obj.name) + ' · ' + safe(v.channel.displayName || host);
                function add(s, n, u) {
                  if (urlOK(u)) {
                    var r = row(s, voice, 0, 0, n, u);
                    r.seconds = Number(obj.duration) || 0;
                    rows.push(r);
                  }
                }
                function video(f) {
                  return f && f.hasVideo !== false && f.hasAudio !== false && num(f.height);
                }
                if (Array.isArray(obj.streamingPlaylists))
                  obj.streamingPlaylists.forEach(function (p) {
                    if (!p) return;
                    if (Array.isArray(p.files))
                      p.files.filter(video).forEach(function (f) {
                        add('PeerTube HLS', f.height, f.playlistUrl);
                      });
                    add('PeerTube Авто', 0, p.playlistUrl);
                  });
                if (Array.isArray(obj.files))
                  obj.files.filter(video).forEach(function (f) {
                    if (/\.mp4(?:[?#]|$)/i.test(f.fileUrl)) add('PeerTube MP4', f.height, f.fileUrl);
                  });
                cb(null, uniq(rows));
              });
            }
          });
        });
      done({ name: 'PeerTube', err: err, hits: hits });
    });
  }
  function bundle(hits, names, year) {
    var titles = names.map(norm).filter(function (n) {
      return n.length >= 4;
    });
    var selected = hits
      .filter(function (h) {
        var name = norm(h.name);
        if (year && h.year && String(h.year) !== year && !/дубляж|озвучка/.test(norm(h.name))) return false;
        return titles.some(function (t) {
          if (t === name) return true;
          if (!/дубляж|озвучка|перевод/.test(name)) return false;
          var head = name.split(/(?:русский |русская )?(?:дубляж|озвучка|перевод)/)[0].trim();
          return head === t || head.indexOf(t + ' ') === 0 || head.slice(-t.length - 1) === ' ' + t;
        });
      })
      .slice(0, 6);
    if (selected.length < 2) return;
    return {
      name: 'Все версии · ' + names[0],
      label: 'Сопоставить озвучки · ' + selected.length + ' релиза',
      id: 'mix:' + titles[0] + ':' + year,
      load: function (cb, refresh) {
        parallel(
          selected.map(function (h) {
            return function (next) {
              h.load(function (err, rows) {
                next({ hit: h, rows: rows || [], err: err });
              }, refresh);
            };
          }),
          function (results) {
            var out = [];
            results.forEach(function (res, i) {
              res.rows.forEach(function (r) {
                var copy = {};
                Object.keys(r).forEach(function (k) {
                  copy[k] = r[k];
                });
                // Independently uploaded cuts may have different timing. Keep releases isolated.
                copy.voice = '№' + (i + 1) + ' · ' + r.voice;
                copy.releaseId = res.hit.id;
                copy.track = r.voice;
                out.push(copy);
              });
            });
            cb(out.length ? null : 'Нет доступных версий', uniq(out));
          }
        );
      }
    };
  }
  function archive(query, done) {
    var terms = query
      .map(norm)
      .filter(function (x, i, a) {
        return x && a.indexOf(x) === i;
      })
      .map(function (x) {
        return 'title:"' + x + '"';
      });
    if (!terms.length) return done({ name: 'Архив', hits: [] });
    var q =
      'mediatype:movies AND (language:rus OR language:ru OR language:Russian) AND (' +
      terms.join(' OR ') +
      ') AND format:"MPEG4"';
    json(
      arc +
        'advancedsearch.php?q=' +
        encodeURIComponent(q) +
        '&fl[]=identifier&fl[]=title&fl[]=year&rows=24&output=json',
      function (err, data) {
        var docs = data && data.response && data.response.docs,
          hits = [];
        if (Array.isArray(docs))
          docs.forEach(function (d) {
            if (!d || !/^[a-z0-9][a-z0-9_.-]*$/i.test(d.identifier) || !d.title) return;
            hits.push({
              name: d.title,
              year: d.year,
              label: 'Архив RU',
              id: 'ia:' + d.identifier,
              load: function (cb) {
                json(arc + 'metadata/' + d.identifier, function (error, meta) {
                  cb(error, archived(meta, d.identifier));
                });
              }
            });
          });
        done({ name: 'Архив RU', err: err, hits: hits });
      }
    );
  }

  // Optional HTTPS catalogs: only Russian rows matching this card may be merged.
  function catalogs(movie, query, manual, done) {
    var links = get('feeds', []),
      groups = {};
    parallel(
      links.map(function (link) {
        return function (cb) {
          json(link, function (err, data) {
            if (!data || !Array.isArray(data.items)) return cb(err || 'неверный каталог');
            data.items.slice(0, 6000).forEach(function (it) {
              if (!it || it.lang !== 'ru' || !it.voice || !it.source || it.paid || !it.title) return;
              var tv =
                movie.name || movie.first_air_date || movie.number_of_seasons || movie.media_type === 'tv';
              var type = tv ? 'tv' : 'movie',
                year = (movie.release_date || movie.first_air_date || '').slice(0, 4);
              if (it.type && it.type !== type) return;
              if (it.tmdb && !manual) {
                if (!it.type || String(it.tmdb) !== String(movie.id)) return;
              } else if (
                norm(query) !== norm(it.title) ||
                (!manual && year && it.year && year !== String(it.year))
              )
                return;
              if ((it.season || it.episode) && (!num(it.season) || !num(it.episode))) return;
              var key =
                'feed:' + (it.tmdb && it.type ? it.type + it.tmdb : norm(it.title) + ':' + (it.year || ''));
              if (!groups[key]) groups[key] = { name: it.title, year: it.year, rows: [] };
              groups[key].rows.push(row(it.source, it.voice, it.season, it.episode, it.quality, it.url));
            });
            cb('');
          });
        };
      }),
      function (errors) {
        var hits = [];
        Object.keys(groups).forEach(function (k) {
          var g = groups[k],
            rows = uniq(g.rows);
          if (rows.length)
            hits.push({
              name: g.name,
              year: g.year,
              id: k,
              label: values(rows, 'source').length + ' ист. · озвучек ' + values(rows, 'voice').length,
              load: function (cb, refresh) {
                if (!refresh) return cb(null, rows);
                catalogs(movie, query, manual, function (batch) {
                  var hit = batch.hits.filter(function (h) {
                    return h.id === k;
                  })[0];
                  if (hit) hit.load(cb);
                  else cb(batch.err, []);
                });
              }
            });
        });
        done({ name: 'Мои каталоги', hits: hits, err: errors.filter(Boolean).join(', ') });
      }
    );
  }
  function timeline(hit, s) {
    return L.Timeline.view(L.Utils.hash(['jelly-online', s.releaseId || hit.id, s.season, s.ep].join(':')));
  }
  function cell(hit, list, first) {
    var s = first || list[0],
      tried = {},
      current = s,
      refreshed = false,
      busy = false;
    var data = {
      url: s.url,
      title: safe(hit.name) + (s.ep ? ' · Серия ' + s.ep : '') + ' · ' + safe(s.voice),
      timeline: timeline(hit, s),
      jellyOnline: true,
      season: s.season,
      episode: s.ep
    };
    setAudio(data, s);
    data.error = function (work, swap) {
      if (busy || typeof swap !== 'function') return;
      var failed = work.url;
      function active() {
        return work.url === failed && (!L.Player.playdata || L.Player.playdata() === work);
      }
      if (!active()) return;
      busy = true;
      tried[failed] = true;
      probeCache[failed] = { at: Date.now(), value: -1 };
      stats['@' + current.source] = Math.max(-20, score(current) - 2);
      var at = Number(work.timeline && work.timeline.time) || 0;
      var video = L.PlayerVideo && L.PlayerVideo.video && L.PlayerVideo.video();
      if (video && Number(video.currentTime) > 0) at = Number(video.currentTime);
      function change(other) {
        if (!active()) {
          busy = false;
          return;
        }
        current = other;
        work.url = other.url;
        setAudio(work, other);
        if (at > 0 && work.timeline) {
          work.timeline.time = at;
          work.timeline.continued = false;
          if (work.timeline.duration > 0)
            work.timeline.percent = Math.min(100, Math.round((100 * at) / work.timeline.duration));
        }
        note('Резерв · ' + other.source + (other.q ? ' · ' + other.q + 'p' : ''));
        busy = false;
        swap(other.url);
      }
      function fail() {
        busy = false;
        if (active()) note('Для этой озвучки больше нет доступных потоков');
      }
      function refresh() {
        if (refreshed) return fail();
        refreshed = true;
        hit.load(function (err, rows) {
          if (!active()) {
            busy = false;
            return;
          }
          var fresh = (rows || []).filter(function (t) {
            return (
              t.season === s.season &&
              t.ep === s.ep &&
              (t.track || t.voice) === (s.track || s.voice) &&
              t.releaseId === s.releaseId &&
              list.some(function (o) {
                return o.source === t.source;
              }) &&
              !tried[t.url] &&
              !blocked(t)
            );
          });
          if (err || !fresh.length) return fail();
          list = uniq(list.concat(fresh));
          attempt();
        }, true);
      }
      function attempt() {
        var alternatives = list.filter(function (t) {
          return !tried[t.url] && !blocked(t);
        });
        if (!alternatives.length) return refresh();
        var servers = alternatives.filter(function (t) {
          return t.source !== current.source;
        });
        pick(servers.length ? servers : alternatives, function (next, failedAll) {
          if (!active()) {
            busy = false;
            return;
          }
          if (failedAll) return attempt();
          change(next);
        });
      }
      attempt();
    };
    return data;
  }
  function start(movie, hit, rows, ep, quality, show, preferred) {
    var ids = values(rows, 'ep').sort(function (a, b) {
      return a - b;
    });
    function list(n) {
      return rank(
        rows.filter(function (r) {
          return r.ep === n;
        }),
        quality,
        preferred
      );
    }
    var token = ++serial;
    function cancel() {
      serial++;
      show();
    }
    menu('Проверяю поток', [item('Отменить', 'Назад к выбору', cancel)], cancel);
    function renew(n, cb) {
      var initial = list(n),
        anchor = initial[0];
      if (!anchor || !anchor.issued) return cb(initial);
      hit.load(function (error, offers) {
        var fresh = (offers || []).filter(function (t) {
          return (
            t.season === anchor.season &&
            t.ep === n &&
            t.voice === anchor.voice &&
            t.releaseId === anchor.releaseId
          );
        });
        if (!error && fresh.length)
          rows = rows
            .filter(function (r) {
              return r.ep !== n;
            })
            .concat(fresh);
        cb(list(n));
      }, true);
    }
    function prepare(n, cb) {
      var options = list(n),
        first = options[0];
      if (first && first.issued && Date.now() - first.issued > 90000)
        return renew(n, function (newList) {
          pick(newList, cb);
        });
      pick(options, function (poor, failed) {
        if (failed && first && first.issued)
          return renew(n, function (newList) {
            pick(newList, cb);
          });
        cb(poor, failed);
      });
    }
    prepare(ep, function (first, unavailable) {
      if (serial !== token) return;
      L.Select.hide();
      L.Controller.toggle('full');
      if (
        L.Activity &&
        L.Activity.active &&
        L.Activity.active() &&
        L.Activity.active().movie &&
        movie.id &&
        L.Activity.active().movie.id &&
        L.Activity.active().movie.id !== movie.id
      )
        return;
      if (unavailable)
        return menu(
          'Плейлисты не загрузились',
          [
            item('Попробовать в плеере', 'Телевизор может открыть поток напрямую', function () {
              L.Controller.toggle('full');
              play(first);
            }),
            item('Выбрать другой вариант', '', show)
          ],
          show
        );
      play(first);
    });
    function play(first) {
      var playlist = ids.map(function (n) {
        return cell(hit, list(n), n === ep ? first : null);
      });
      var index = ids.indexOf(ep),
        track = playlist[index];
      if (movie.id && L.Favorite) L.Favorite.add('history', movie, 100);
      if (probeCache[first.url] && probeCache[first.url].value === 1)
        stats['@' + first.source] = Math.min(20, score(first) + 1);
      note(first.source + ' · ' + first.voice + (first.q ? ' · ' + first.q + 'p' : ''));
      function warm(index) {
        clearTimeout(nextTimer);
        if (!ids[index + 1] || first.issued) return;
        nextTimer = setTimeout(function () {
          if (serial !== token || (L.Player.playdata && L.Player.playdata() !== playlist[index])) return;
          var next = list(ids[index + 1]);
          pick(next, function (best) {
            if (
              serial === token &&
              best !== next[0] &&
              (!L.Player.playdata || L.Player.playdata() === playlist[index])
            ) {
              var updated = cell(hit, next, best);
              playlist[index + 1].url = updated.url;
              playlist[index + 1].error = updated.error;
              playlist[index + 1].jellyAudio = updated.jellyAudio;
            }
          });
        }, 3500);
      }
      playlist.forEach(function (entry, i) {
        entry.callback = function () {
          warm(i);
        };
        if (i === index || !first.issued) return;
        // Lampa resolves function URLs as the episode is selected, before switching players.
        entry.url = function (ready) {
          prepare(ids[i], function (best) {
            var resolved = cell(hit, list(ids[i]), best);
            entry.url = resolved.url;
            entry.jellyAudio = resolved.jellyAudio;
            entry.error = resolved.error;
            ready();
          });
        };
      });
      L.Player.play(track);
      L.Player.playlist(playlist);
      warm(index);
    }
  }
  function choices(movie, hit, all, back) {
    var seasonList = values(all, 'season').sort(function (a, b) {
      return a - b;
    });
    var saved = get('choices', {}),
      pref = saved[hit.id] || {};
    var season = seasonList.indexOf(pref.season) >= 0 ? pref.season : seasonList[0];
    var voice = pref.voice || get('voice', ''),
      source = '',
      quality = Number(get('quality', 0)) || 0;
    function choose(title, options, selected, label, set) {
      menu(
        title,
        options.map(function (k) {
          return item(
            label(k),
            '',
            function () {
              set(k);
              show();
            },
            k === selected
          );
        }),
        show
      );
    }
    function show() {
      var seasonRows = all.filter(function (x) {
        return x.season === season;
      });
      var voices = values(seasonRows, 'voice');
      if (voices.indexOf(voice) < 0) voice = voices[0];
      var spoken = seasonRows.filter(function (x) {
        return x.voice === voice;
      });
      var sources = values(spoken, 'source');
      if (sources.indexOf(source) < 0) source = '';
      var rows = spoken;
      var menuItems = [];
      if (seasonList.length > 1)
        menuItems.push(
          item('Сезон', season || 'Фильм', function () {
            choose(
              'Сезон',
              seasonList,
              season,
              function (n) {
                return n ? 'Сезон ' + n : 'Фильм';
              },
              function (n) {
                season = n;
              }
            );
          })
        );
      menuItems.push(
        item('Озвучка', voice + ' · вариантов ' + voices.length, function () {
          choose(
            'Озвучка',
            voices,
            voice,
            function (v) {
              return v;
            },
            function (v) {
              voice = v;
              source = '';
              put('voice', v);
            }
          );
        })
      );
      menuItems.push(
        item(
          'Источник',
          source ? source + ' · с резервом' : 'Авто · доступно ' + sources.length,
          function () {
            choose(
              'Источник',
              [''].concat(sources),
              source,
              function (s) {
                return s || 'Автоматически';
              },
              function (s) {
                source = s;
              }
            );
          }
        )
      );
      if (values(rows, 'q').some(Boolean))
        menuItems.push(
          item('Качество', quality ? 'До ' + quality + 'p' : 'Максимальное', function () {
            choose(
              'Предпочтительное качество',
              [0].concat(
                values(rows, 'q')
                  .filter(Boolean)
                  .sort(function (a, b) {
                    return b - a;
                  })
              ),
              quality,
              function (q) {
                return q ? 'До ' + q + 'p' : 'Максимальное';
              },
              function (q) {
                quality = q;
                put('quality', q);
              }
            );
          })
        );
      var eps = values(rows, 'ep').sort(function (a, b) {
        return a - b;
      });
      eps.forEach(function (ep) {
        var opts = rows.filter(function (r) {
          return r.ep === ep;
        });
        var s = rank(opts, quality, source)[0],
          progress = timeline(hit, s);
        var info =
          (s.adaptive ? 'HLS · ' : s.q ? s.q + 'p · ' : '') +
          s.source +
          (opts.length > 1 ? ' · потоков ' + opts.length : '');
        if (progress.percent) info += ' · ' + Math.floor(progress.percent) + '%';
        menuItems.push(
          item(
            ep ? 'Серия ' + ep : 'Смотреть фильм',
            info,
            function () {
              saved[hit.id] = { season: season, ep: ep, voice: voice };
              if (Object.keys(saved).length > 100) delete saved[Object.keys(saved)[0]];
              put('choices', saved);
              start(movie, hit, rows, ep, quality, show, source);
            },
            ep === pref.ep && season === pref.season
          )
        );
      });
      menu(hit.name, menuItems, back);
    }
    show();
  }
  function spinner(title, back, task) {
    var id = ++serial;
    function cancel() {
      serial++;
      back();
    }
    menu(title, [item('Отменить', 'Назад к выбору', cancel)], cancel);
    task(function (render) {
      if (id !== serial) return;
      serial++;
      L.Select.hide();
      render();
    });
  }
  function search(movie, mode, query, back, manual) {
    var tasks = [];
    if (mode === 'direct' || mode === 'filmix')
      tasks.push(function (cb) {
        filmix(query, cb);
      });
    if (!manual && (mode === 'direct' || mode === 'collaps'))
      tasks.push(function (cb) {
        collaps(movie, cb);
      });
    if ((!mode || mode === 'feeds') && get('feeds', []).length)
      tasks.push(function (cb) {
        catalogs(movie, query, manual, cb);
      });
    if (!mode || mode === 'ani')
      tasks.push(function (cb) {
        anime(query, cb);
      });
    if (!mode || mode === 'pt')
      tasks.push(function (cb) {
        peer(query, cb);
      });
    if (!mode || mode === 'ia')
      tasks.push(function (cb) {
        archive([query, manual ? '' : movie.original_title || movie.original_name || ''], cb);
      });
    spinner('Поиск · ' + query, back, function (ready) {
      parallel(tasks, function (results) {
        ready(function () {
          var hits = [],
            errors = [];
          results.forEach(function (batch) {
            hits = hits.concat(batch.hits);
            if (batch.err) errors.push(batch.name + ' · ' + batch.err);
          });
          function weight(h) {
            return (
              (norm(h.name) === norm(query) ? 0 : 5) +
              (String(h.year) === (movie.release_date || movie.first_air_date || '').slice(0, 4) ? 0 : 1)
            );
          }
          hits.sort(function (a, b) {
            return weight(a) - weight(b);
          });
          var combined =
            mode === 'direct'
              ? pairDirect(movie, hits)
              : bundle(
                  hits,
                  [query, manual ? '' : movie.original_title || movie.original_name || ''],
                  manual ? '' : String(movie.release_date || movie.first_air_date || '').slice(0, 4)
                );
          if (combined) hits.unshift(combined);
          function display() {
            var items = hits.map(function (h) {
              return item(h.name, [h.year, h.label].filter(Boolean).join(' · '), function () {
                spinner('Загрузка · ' + h.name, display, function (show) {
                  h.load(function (err, rows) {
                    show(function () {
                      if (err || !rows.length) {
                        note(err || 'Нет доступных видеопотоков');
                        display();
                        return;
                      }
                      choices(movie, h, rows, display);
                    });
                  });
                });
              });
            });
            errors.forEach(function (e) {
              items.push(
                item(e, 'Повторить поиск', function () {
                  search(movie, mode, query, back, manual);
                })
              );
            });
            if (mode === 'collaps' || mode === 'direct')
              items.push(
                item('Указать ID фильма или сериала', 'IMDb tt… или номер Кинопоиска', function () {
                  edit(
                    'IMDb или Кинопоиск',
                    '',
                    function (text) {
                      if (!/^tt\d{5,12}$/.test(text) && !/^\d{1,12}$/.test(text)) {
                        note('Проверьте ID');
                        return display();
                      }
                      var target = {};
                      Object.keys(movie).forEach(function (k) {
                        target[k] = movie[k];
                      });
                      target.imdb_id = /^tt/.test(text) ? text : '';
                      target.kinopoisk_id = target.imdb_id ? '' : text;
                      target.external_ids = {};
                      search(target, 'collaps', query, back, false);
                    },
                    display
                  );
                })
              );
            if (mode !== 'collaps')
              items.push(
                item(
                  hits.length ? 'Изменить запрос' : 'Нет совпадений · изменить запрос',
                  query,
                  function () {
                    edit(
                      'Название',
                      query,
                      function (text) {
                        search(movie, mode, text, back, true);
                      },
                      display
                    );
                  }
                )
              );
            items.push(item('Другой источник', '', back));
            menu('Найдено · ' + hits.length, items, back);
          }
          display();
        });
      });
    });
  }
  function edit(title, value, ok, cancel) {
    var used = false;
    function finish(v) {
      if (used) return;
      used = true;
      v = String(v || '').trim();
      if (v) ok(v);
      else cancel();
    }
    L.Input.edit(
      {
        title: title,
        value: value,
        free: true,
        nosave: true,
        keyboard: 'lampa',
        confirmOnly: true,
        onCancel: function () {
          finish('');
        }
      },
      finish
    );
  }
  function feeds(back) {
    function show() {
      var urls = get('feeds', []),
        items = urls.map(function (u, i) {
          return item(u.split('/')[2], 'Каталог ' + (i + 1), function () {
            menu(
              'Каталог ' + (i + 1),
              [
                item('Назад', '', show),
                item('Отключить', u.split('/')[2], function () {
                  urls.splice(i, 1);
                  put('feeds', urls);
                  show();
                })
              ],
              show
            );
          });
        });
      if (urls.length < 5)
        items.push(
          item('Подключить каталог', 'HTTPS · JSON с русскими дорожками', function () {
            edit(
              'Адрес каталога',
              'https://',
              function (u) {
                if (!urlOK(u) || urls.indexOf(u) >= 0 || /uaflix/i.test(u)) {
                  note('Проверьте адрес каталога');
                  return show();
                }
                spinner('Проверка каталога', show, function (done) {
                  json(u, function (err, data) {
                    done(function () {
                      if (
                        err ||
                        !data ||
                        !Array.isArray(data.items) ||
                        !data.items.some(function (i) {
                          return (
                            i &&
                            i.lang === 'ru' &&
                            i.title &&
                            i.source &&
                            i.voice &&
                            !i.paid &&
                            urlOK(i.url) &&
                            !/uaflix/i.test(i.source + i.url)
                          );
                        })
                      )
                        note(err || 'Нет русских дорожек в формате Jelly');
                      else {
                        urls.push(u);
                        put('feeds', urls);
                        note('Каталог подключён');
                      }
                      show();
                    });
                  });
                });
              },
              show
            );
          })
        );
      menu('Мои каталоги · ' + urls.length + ' из 5', items, back);
    }
    show();
  }
  function open(movie) {
    if (!movie) return;
    serial++;
    var title = safe(movie.title || movie.name || movie.original_title || movie.original_name);
    function back() {
      serial++;
      L.Controller.toggle('full');
    }
    function home() {
      function direct(mode) {
        return function () {
          search(movie, mode, title, home, false);
        };
      }
      var items = [
        item('Filmix + Collaps', 'Поиск по названию и ID · автоматический резерв', direct('direct')),
        item(
          'Filmix',
          w.location && w.location.protocol === 'http:'
            ? 'Гостевой доступ · до 480p · HTTP'
            : 'Гостевой доступ · до 480p · HTTPS',
          direct('filmix')
        ),
        item(
          'Collaps',
          collapseId(movie) ? 'Русские дорожки · адаптивный HLS' : 'Нужен ID Кинопоиска или IMDb',
          direct('collaps')
        ),
        item('Автопоиск', 'Архив RU · AniLibria · PeerTube · каталоги', direct('')),
        item('Архив RU', 'Internet Archive · видео на русском', direct('ia')),
        item('AniLibria', 'Аниме · до 1080p', direct('ani')),
        item('PeerTube RU', 'Публичные видео на русском', direct('pt'))
      ];
      if (get('feeds', []).length)
        items.push(item('Мои источники', 'Общий список озвучек и серий', direct('feeds')));
      items.push(
        item('Настроить каталоги', 'Подключено ' + get('feeds', []).length + ' из 5', function () {
          feeds(home);
        })
      );
      menu('Jelly Online ' + version + ' · ' + title, items, back);
    }
    home();
  }
  L.Listener.follow('full', function (e) {
    if (!e || (e.type !== 'complite' && e.type !== 'complete') || !e.data || !e.data.movie) return;
    var view = e.object.activity.render();
    if (view.find('.view--jelly-online').length) return;
    var btn = $(
      '<div class="full-start__button selector view--jelly-online" data-subtitle="Jelly Online ' +
        version +
        '"><svg viewBox="0 0 32 32" width="32" height="32" fill="none"><circle cx="16" cy="16" r="14" stroke="currentColor" stroke-width="2.5"/><path d="M12 9L24 16L12 23Z" fill="currentColor"/></svg><span>Jelly Online</span></div>'
    );
    btn.on('hover:enter', function () {
      open(e.data.movie);
    });
    var anchor = view.find('.view--torrent').first();
    if (!anchor.length) anchor = view.find('.full-start__button').first();
    if (anchor.length) anchor.after(btn);
    else view.find('.full-start-new__buttons,.full-start__buttons').first().append(btn);
  });
  w.JellyOnline = { version: version, open: open };
})(window, window.jQuery || window.$);
