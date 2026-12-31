// Jelly Online 1.0.0 | Lampa 3.5.8 | ES5
(function (w, $) {
  'use strict';
  var L = w.Lampa;
  if (!L || !$ || w.JellyOnline || !L.Listener || !L.Select) return;
  var api = 'https://aniliberty.top/api/v1/',
    arc = 'https://archive.org/';
  var version = '1.0.0',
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
      var value = err ? (hls && /^HTTP /.test(err) ? -1 : 0) : valid ? 1 : -1;
      if (Object.keys(probeCache).length >= 50) probeCache = {};
      probeCache[key] = { at: Date.now(), value: value };
      cb(value);
    });
  }
  function score(s) {
    return stats['@' + s.source] || 0;
  }
  function rank(list, max) {
    return list.slice().sort(function (a, b) {
      var ap = max && a.q > max,
        bp = max && b.q > max;
      return Number(ap) - Number(bp) || (ap ? a.q - b.q : b.q - a.q) || score(b) - score(a);
    });
  }
  function pick(list, done) {
    var best = null,
      i = 0;
    function step() {
      if (i >= Math.min(3, list.length)) return done(best || list[i] || list[0], !best && i >= list.length);
      var s = list[i++];
      probe(s, function (v) {
        if (v === 1) return done(s);
        if (!best && v === 0) best = s;
        step();
      });
    }
    step();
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
  function archived(meta, id) {
    if (
      !meta ||
      !meta.metadata ||
      !Array.isArray(meta.files) ||
      meta.is_dark ||
      meta.metadata['access-restricted-item'] === 'true'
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
    files.forEach(function (f) {
      var n = f.name,
        match = n.match(/(?:s|сезон[ ._-]*)(\d{1,2})[ ._-]*(?:e|серия[ ._-]*)(\d{1,4})/i);
      var title = match || files.length === 1 ? 'Русская дорожка' : n.replace(/\.mp4$/i, '');
      var link =
        arc + 'download/' + encodeURIComponent(id) + '/' + n.split('/').map(encodeURIComponent).join('/');
      out.push(row('Internet Archive', title, match ? match[1] : 0, match ? match[2] : 0, f.height, link));
    });
    return uniq(out);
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
    return L.Timeline.view(L.Utils.hash(['jelly-online', hit.id, s.season, s.ep].join(':')));
  }
  function cell(hit, list, first) {
    var s = first || list[0],
      tried = {},
      current = s,
      refreshed = false;
    var data = {
      url: s.url,
      title: safe(hit.name) + (s.ep ? ' · Серия ' + s.ep : '') + ' · ' + safe(s.voice),
      timeline: timeline(hit, s),
      jellyOnline: true,
      season: s.season,
      episode: s.ep
    };
    data.error = function (work, swap) {
      tried[work.url] = true;
      stats['@' + current.source] = Math.max(-20, score(current) - 1);
      var other = list.filter(function (t) {
        var p = probeCache[t.url];
        return !tried[t.url] && !(p && p.value < 0 && Date.now() - p.at < 60000);
      })[0];
      if (!other) {
        if (refreshed) {
          note('Нет других потоков для этой озвучки');
          return;
        }
        refreshed = true;
        hit.load(function (err, rows) {
          if (L.Player.playdata && L.Player.playdata() !== work) return;
          var fresh = rank(
            rows.filter(function (t) {
              var p = probeCache[t.url];
              return (
                !(p && p.value < 0 && Date.now() - p.at < 60000) &&
                t.season === s.season &&
                t.ep === s.ep &&
                t.voice === s.voice &&
                list.some(function (o) {
                  return o.source === t.source;
                }) &&
                !tried[t.url]
              );
            }),
            s.q
          )[0];
          if (!fresh) {
            note(err || 'Нет других потоков для этой озвучки');
            return;
          }
          current = fresh;
          work.url = fresh.url;
          note('Ссылка обновлена');
          swap(fresh.url);
        }, true);
        return;
      }
      current = other;
      work.url = other.url;
      note(other.source + ' · ' + (other.q ? other.q + 'p' : 'резерв'));
      swap(other.url);
    };
    return data;
  }
  function start(movie, hit, rows, ep, quality, show) {
    var ids = values(rows, 'ep').sort(function (a, b) {
      return a - b;
    });
    function list(n) {
      return rank(
        rows.filter(function (r) {
          return r.ep === n;
        }),
        quality
      );
    }
    var token = ++serial;
    function cancel() {
      serial++;
      show();
    }
    menu('Проверяю поток', [item('Отменить', 'Назад к карточке', cancel)], cancel);
    pick(list(ep), function (first, unavailable) {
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
        if (!ids[index + 1]) return;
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
            }
          });
        }, 3500);
      }
      playlist.forEach(function (entry, i) {
        entry.callback = function () {
          warm(i);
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
      var rows = spoken.filter(function (x) {
        return !source || source === x.source;
      });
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
        item('Источник', source || 'Авто · доступно ' + sources.length, function () {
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
        })
      );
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
        var s = rank(opts, quality)[0],
          progress = timeline(hit, s);
        var info =
          (s.q ? s.q + 'p · ' : '') + s.source + (opts.length > 1 ? ' · потоков ' + opts.length : '');
        if (progress.percent) info += ' · ' + Math.floor(progress.percent) + '%';
        menuItems.push(
          item(
            ep ? 'Серия ' + ep : 'Смотреть фильм',
            info,
            function () {
              saved[hit.id] = { season: season, ep: ep, voice: voice };
              if (Object.keys(saved).length > 100) delete saved[Object.keys(saved)[0]];
              put('choices', saved);
              start(movie, hit, rows, ep, quality, show);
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
    if ((!mode || mode === 'feeds') && get('feeds', []).length)
      tasks.push(function (cb) {
        catalogs(movie, query, manual, cb);
      });
    if (!mode || mode === 'ani')
      tasks.push(function (cb) {
        anime(query, cb);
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
            items.push(
              item(hits.length ? 'Изменить запрос' : 'Нет совпадений · изменить запрос', query, function () {
                edit(
                  'Название',
                  query,
                  function (text) {
                    search(movie, mode, text, back, true);
                  },
                  display
                );
              })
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
  function online() {
    var plugins = L.Manifest && L.Manifest.plugins;
    if (!Array.isArray(plugins)) return;
    return plugins.filter(function (p) {
      return p && p.component === 'online_mod' && typeof p.onContextLauch === 'function';
    })[0];
  }
  function launch(movie, id, plugin) {
    // Mirror Online Mod's own source selection, including its per-title setting.
    L.Storage.set('online_mod_balanser', id);
    if (movie.id && L.Storage.field('online_mod_save_last_balanser') === true) {
      var saved = L.Storage.cache('online_mod_last_balanser', 200, {});
      saved[movie.id] = id;
      L.Storage.set('online_mod_last_balanser', saved);
    }
    L.Controller.toggle('full');
    plugin.onContextLauch(movie);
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
      var plug = online();
      function direct(mode) {
        return function () {
          search(movie, mode, title, home, false);
        };
      }
      var items = [
        item('Автопоиск', 'Все каталоги Jelly · русские дорожки', direct('')),
        item('Архив RU', 'Internet Archive · видео на русском', direct('ia')),
        item('AniLibria', 'Аниме · до 1080p', direct('ani'))
      ];
      if (get('feeds', []).length)
        items.push(item('Мои источники', 'Общий список озвучек и серий', direct('feeds')));
      if (plug) {
        [
          ['Filmix', 'filmix'],
          ['HDRezka', 'rezka2'],
          ['Kodik', 'kodik']
        ].forEach(function (pair) {
          items.push(
            item(pair[0], 'Открыть в Online Mod', function () {
              launch(movie, pair[1], plug);
            })
          );
        });
      }
      items.push(
        item('Настроить каталоги', 'Подключено ' + get('feeds', []).length + ' из 5', function () {
          feeds(home);
        })
      );
      menu('Jelly Online · ' + title, items, back);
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
