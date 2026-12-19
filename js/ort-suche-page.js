/* ort-suche-page.js – Ort-Suche über ort-db.php (q/plz/lat-lon) mit Koordinaten-Parser
 * (dezimal, DMS, Dezimalminuten, LV95), Detailkarte (Leaflet), Ortszeit/UTC-Offset und SVG-Illustration.
 * Fällt ohne PHP (z. B. GitHub Pages) auf die lokale js/ort-db.js (ORT_DB) zurück. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var qEl = $('osQ'), resEl = $('osRes'), detEl = $('osDetail'), infoEl = $('osInfo'), mapEl = $('osMap'), illu = $('osIllu');
  var chipsEl = $('osChips'), geoBtn = $('osGeoBtn'), geoRes = $('osGeoRes'), favBtn = $('osFavBtn');
  var resToggle = $('osResToggle');
  var resAnzahl = 0;

  // ---------- Texte in der eingestellten Sprache (js/polylingo.js) ----------
  /* Alle sichtbaren Texte kommen aus js/texte-<lang>.js und werden hier mit
     {platzhalter} gefuellt. Ohne Polylingo (Datei direkt geoeffnet) gilt Deutsch. */
  function tx(k, vars) {
    var s;
    var w = (typeof window !== 'undefined') ? window : {};
    if (w.Polylingo && w.Polylingo.t) { s = w.Polylingo.t(k); }
    else { var d = w.NOTFALL_TEXTE && w.NOTFALL_TEXTE.de && w.NOTFALL_TEXTE.de.texte; s = (d && d[k] !== undefined) ? d[k] : k; }
    if (vars) { for (var v in vars) { s = s.split('{' + v + '}').join(String(vars[v])); } }
    return s;
  }
  /* Datums-/Zeitformat in der Landessprache; de bleibt schweizerisch (de-CH). */
  function sprachLocale() {
    var l = String(document.documentElement.lang || 'de').slice(0, 2).toLowerCase();
    return l === 'de' ? 'de-CH' : l;
  }

  // ---------- Trefferliste: nach der Auswahl zuklappen, Pfeil klappt sie wieder auf ----------
  function resZeigen(offen) {
    if (resEl) { resEl.hidden = !offen; }
    if (!resToggle) { return; }
    resToggle.hidden = offen || resAnzahl < 1;
    resToggle.setAttribute('aria-expanded', offen ? 'true' : 'false');
    resToggle.textContent = tx('osAufklappen', { n: resAnzahl });
  }
  var map = null, marker = null, clockTimer = null, cur = null;

  // ---------- Zuletzt gesucht + Favoriten (Chips, localStorage) ----------
  var RECENT_KEY = 'osRecentV1', RECENT_MAX = 8;
  var FAV_KEY = 'osFavsV1';
  function loadRecent() {
    try { var v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function loadFavs() {
    try { var v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return Array.isArray(v) ? v : []; }
    catch (e) { return []; }
  }
  function isFav(name) { return loadFavs().some(function (x) { return x.name === name; }); }
  function toggleFav() {
    if (!cur || !cur.name) { return; }
    var favs = loadFavs();
    if (isFav(cur.name)) {
      favs = favs.filter(function (x) { return x.name !== cur.name; });
    } else {
      favs.unshift({ name: cur.name, lat: +cur.lat, lon: +cur.lon, cc: cur.cc || '' });
    }
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) {}
    updateFavBtn();
    renderChips();
  }
  function updateFavBtn() {
    if (!favBtn || !cur) { return; }
    var aktiv = isFav(cur.name);
    favBtn.textContent = aktiv ? '⭐' : '☆';
    favBtn.classList.toggle('aktiv', aktiv);
    favBtn.title = aktiv ? tx('osFavEntfernen') : tx('osFavMarkieren');
  }
  function saveRecent(r) {
    if (!r || !r.name || !isFinite(r.lat) || !isFinite(r.lon)) { return; }
    var list = loadRecent().filter(function (x) { return x.name !== r.name; });
    list.unshift({ name: r.name, lat: +r.lat, lon: +r.lon, cc: r.cc || '' });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX))); } catch (e) {}
    renderChips();
  }
  function renderChips() {
    if (!chipsEl) { return; }
    chipsEl.innerHTML = '';
    var favs = loadFavs();
    favs.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'os-chip fav';
      b.title = (+r.lat).toFixed(4) + ', ' + (+r.lon).toFixed(4);
      b.innerHTML = '⭐ ' + esc(r.name) + '<span class="fav-x" title="' + esc(tx('osFavEntfernen')) + '">✕</span>';
      b.addEventListener('click', function (e) {
        if (e.target.classList.contains('fav-x')) {
          e.stopPropagation();
          var neu = loadFavs().filter(function (x) { return x.name !== r.name; });
          try { localStorage.setItem(FAV_KEY, JSON.stringify(neu)); } catch (ex) {}
          renderChips();
          if (cur && cur.name === r.name) { updateFavBtn(); }
          return;
        }
        showDetail(r);
      });
      chipsEl.appendChild(b);
    });
    loadRecent().forEach(function (r) {
      if (isFav(r.name)) { return; }
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'os-chip';
      b.textContent = r.name;
      b.title = (+r.lat).toFixed(4) + ', ' + (+r.lon).toFixed(4);
      b.addEventListener('click', function () { showDetail(r); });
      chipsEl.appendChild(b);
    });
    if (favs.length || loadRecent().length) {
      var clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'os-chip-clear';
      clr.textContent = tx('osVerlaufLoeschen');
      clr.addEventListener('click', function () {
        try { localStorage.removeItem(RECENT_KEY); } catch (e) {}
        renderChips();
      });
      chipsEl.appendChild(clr);
    }
  }

  // ---------- Geolocation: Distanz & Richtung ----------
  function bearingDeg(lat1, lon1, lat2, lon2) {
    var p = Math.PI / 180;
    var dLon = (lon2 - lon1) * p;
    var y = Math.sin(dLon) * Math.cos(lat2 * p);
    var x = Math.cos(lat1 * p) * Math.sin(lat2 * p) - Math.sin(lat1 * p) * Math.cos(lat2 * p) * Math.cos(dLon);
    return (Math.atan2(y, x) / p + 360) % 360;
  }
  function kompassRichtung(deg) {
    var dirs = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    return dirs[Math.round(deg / 22.5) % 16];
  }
  function measureFromHere() {
    if (!cur || !isFinite(cur.lat) || !isFinite(cur.lon)) { return; }
    if (!navigator.geolocation) { geoRes.textContent = tx('osGeoNichtVerfuegbar'); return; }
    geoRes.textContent = tx('osStandortLaeuft');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var d = haversineKm(pos.coords.latitude, pos.coords.longitude, cur.lat, cur.lon);
      var b = bearingDeg(pos.coords.latitude, pos.coords.longitude, cur.lat, cur.lon);
      geoRes.innerHTML = esc(tx('osVonHierErg', { km: '<b>' + d.toFixed(1) + '</b>', grad: Math.round(b), richtung: kompassRichtung(b) }))
        .replace('&lt;b&gt;', '<b>').replace('&lt;/b&gt;', '</b>');
    }, function (err) {
      geoRes.textContent = tx('osStandortFehler') + ' (' + (err && err.message ? err.message : 'Fehler') + ')';
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }

  // ---------- Lokale Offline-DB (js/ort-db.js) ----------
  var _ortDbLoading = null;
  function ortDbLoaded() { return typeof ORT_DB !== 'undefined'; }
  function loadOrtDb(cb) {
    if (ortDbLoaded()) { cb(true); return; }
    if (_ortDbLoading) { _ortDbLoading.push(cb); return; }
    _ortDbLoading = [cb];
    try {
      var sc = document.createElement('script');
      sc.src = 'js/ort-db.js';
      sc.onload = function () { var c = _ortDbLoading; _ortDbLoading = null; for (var i = 0; i < c.length; i++) { c[i](ortDbLoaded()); } };
      sc.onerror = function () { var c = _ortDbLoading; _ortDbLoading = null; for (var i = 0; i < c.length; i++) { c[i](false); } };
      document.head.appendChild(sc);
    } catch (e) { _ortDbLoading = null; cb(false); }
  }
  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371, p = Math.PI / 180;
    var dLat = (lat2 - lat1) * p, dLon = (lon2 - lon1) * p;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function normalizeQuery(q) {
    return String(q || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  var _ortDbCache = null;
  function ortDbParse(db) {
    if (_ortDbCache && _ortDbCache.db === db) { return _ortDbCache.list; }
    var list = [];
    String(db || '').split('\n').forEach(function (line) {
      var p = line.split('|');
      if (p.length < 3) { return; }
      var la = parseFloat(p[1]), lo = parseFloat(p[2]);
      if (!p[0] || !isFinite(la) || !isFinite(lo)) { return; }
      list.push({ name: p[0], lat: la, lon: lo, cc: p[3] || '' });
    });
    _ortDbCache = { db: db, list: list };
    return list;
  }
  function ortDbLookupLocal(lat, lon, maxKm) {
    if (!ortDbLoaded()) { return null; }
    var best = null, bd = (isFinite(maxKm) && maxKm > 0) ? maxKm : 60;
    var list = ortDbParse(ORT_DB);
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var d = haversineKm(lat, lon, e.lat, e.lon);
      if (d <= bd) { bd = d; best = { name: e.name, lat: e.lat, lon: e.lon, cc: e.cc, distKm: d }; }
    }
    return best;
  }
  var _ortDbSearchCache = null;
  function ortDbSearchLocal(q, limit) {
    if (!ortDbLoaded()) { return []; }
    if (!_ortDbSearchCache || _ortDbSearchCache.db !== ORT_DB) {
      var list = ortDbParse(ORT_DB), items = [];
      for (var i = 0; i < list.length; i++) {
        items.push({ e: list[i], hay: normalizeQuery(list[i].name) });
      }
      _ortDbSearchCache = { db: ORT_DB, items: items };
    }
    var nq = normalizeQuery(q);
    if (!nq) { return []; }
    var terms = nq.split(' ').filter(Boolean);
    var out = [];
    var items = _ortDbSearchCache.items;
    for (var j = 0; j < items.length; j++) {
      var it = items[j], score = 0, nameN = it.hay;
      for (var t = 0; t < terms.length; t++) {
        var term = terms[t];
        if (!term) { continue; }
        if (nameN === term) { score += 100; }
        else if (nameN.indexOf(term) === 0) { score += 50; }
        else if (it.hay.indexOf(term) !== -1) { score += 10; }
      }
      if (score > 0) { out.push({ name: it.e.name, lat: it.e.lat, lon: it.e.lon, cc: it.e.cc, score: score }); }
    }
    out.sort(function (a, b) { return b.score - a.score; });
    return out.slice(0, limit || 10);
  }

  // ---------- Koordinaten-Parser ----------
  function parseCoords(raw) {
    var s = String(raw).trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
    // LV95 (CH1903+): zwei grosse Zahlen
    var lv = s.match(/^(\d{6,7})\s+(\d{6,7})$/);
    if (lv) {
      var E = parseFloat(lv[1]), N = parseFloat(lv[2]);
      // CH1903+ -> WGS84 (Näherung, wie koordinaten.js)
      var y = (E - 2600000) / 1000000, x = (N - 1200000) / 1000000;
      var lat = 16.9023892 + 3.238272 * x + 0.791484 * x * y + 0.1306 * x * y * y - 0.0436 * x * x * x;
      var lon = 2.6779094 + 4.728982 * y + 0.791484 * y * y + 0.1306 * y * y * y - 0.0436 * x * x * y;
      return { lat: lat * 100 / 36, lon: lon * 100 / 36 };
    }
    // DMS: 47°22'38.5"N 8°32'30.2"O
    var dms = s.match(/^(\d{1,3})[°d]\s*(\d{1,2})['′m]?\s*([\d.]+)?["″s]?\s*([NS])\s+(\d{1,3})[°d]\s*(\d{1,2})['′m]?\s*([\d.]+)?["″s]?\s*([EOEW])$/i);
    if (dms) {
      var la = (+dms[1]) + (+dms[2]) / 60 + (parseFloat(dms[3] || 0)) / 3600;
      var lo = (+dms[5]) + (+dms[6]) / 60 + (parseFloat(dms[7] || 0)) / 3600;
      return { lat: (dms[4].toUpperCase() === 'S' ? -la : la), lon: (dms[8].toUpperCase() === 'W' ? -lo : lo) };
    }
    // Dezimalminuten: 47 22.633 N 8 32.5 E
    var dm = s.match(/^(\d{1,3})[°\s]\s*(\d{1,2}\.\d+)['′]?\s*([NS])\s+(\d{1,3})[°\s]\s*(\d{1,2}\.\d+)['′]?\s*([EOEW])$/i);
    if (dm) {
      var la2 = (+dm[1]) + (+dm[2]) / 60, lo2 = (+dm[5]) + (+dm[6]) / 60;
      return { lat: (dm[3].toUpperCase() === 'S' ? -la2 : la2), lon: (dm[7].toUpperCase() === 'W' ? -lo2 : lo2) };
    }
    // Dezimal: 47.3769 8.5417
    var dec = s.match(/^(-?\d{1,3}\.\d+)\s+(-?\d{1,3}\.\d+)$/);
    if (dec) { return { lat: +dec[1], lon: +dec[2] }; }
    return null;
  }

  // ---------- Suche ----------
  /* Oberflaechensprache mitschicken: ort-db.php sucht dann zuerst in der
     Sprachspalte (name_fr ...) und findet den Exonym-Namen ueber den Index. */
  function sprachParam() {
    var l = '';
    try { l = String(document.documentElement.lang || '').slice(0, 2).toLowerCase(); } catch (e) { l = ''; }
    return /^[a-z]{2}$/.test(l) ? '&lang=' + l : '';
  }
  function api(url) {
    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  function setLoading(on) {
    var b = $('osBtnSearch');
    if (!b) { return; }
    b.disabled = on;
    if (typeof Spinner !== 'undefined') {
      if (on) { Spinner.show(b.parentNode, tx('osSucheLaeuft')); } else { Spinner.hide(b.parentNode); }
    }
  }
  function search() {
    var q = qEl.value.trim();
    resEl.innerHTML = '';
    detEl.style.display = 'none';
    resAnzahl = 0;
    resZeigen(true);
    if (!q) { setLoading(false); return; }
    setLoading(true);
    var c = parseCoords(q);
    if (c && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180) {
      api('ort-db.php?lat=' + c.lat + '&lon=' + c.lon + '&maxkm=60').then(function (j) {
        if (j && j.name) { setLoading(false); showDetail({ name: j.name, lat: j.lat, lon: j.lon, cc: j.cc, dem: j.dem, distKm: j.distKm }); return; }
        loadOrtDb(function (ok) {
          var hit = ok ? ortDbLookupLocal(c.lat, c.lon, 60) : null;
          setLoading(false);
          if (hit) { showDetail(hit); } else { resEl.innerHTML = '<li>' + esc(tx('osKeinOrtUmkreis')) + '</li>'; }
        });
      });
      return;
    }
    var up = q.toUpperCase();
    var isIata = /^[A-Z]{3}$/.test(up);
    var isPlz = /^\d{4,6}$/.test(q);
    var url = isPlz ? 'ort-db.php?plz=' + encodeURIComponent(q) : 'ort-db.php?q=' + encodeURIComponent(q) + sprachParam();
    api(url).then(function (list) {
      if (list && list.length) { render(list); return; }
      loadOrtDb(function (ok) {
        var list2 = ok ? ortDbSearchLocal(q, 10) : [];
        render(list2);
      });
    });
  }
  function render(list) {
    setLoading(false);
    resEl.innerHTML = '';
    resAnzahl = list ? list.length : 0;
    resZeigen(true);
    if (!list || !list.length) { resEl.innerHTML = '<li>' + esc(tx('osKeineTreffer')) + '</li>'; return; }
    list.forEach(function (r) {
      var li = document.createElement('li');
      li.innerHTML = '<span class="pl">' + esc(r.name) + '</span> <span class="meta">' +
        (r.plz ? esc(r.plz) + ' ' : '') + esc(r.cc || '') + (r.admin1 ? ' · ' + esc(r.admin1) : '') +
        (r.iata ? ' · ' + esc(tx('osIata')) + ' ' + esc(r.iata) : '') +
        ' · ' + (+r.lat).toFixed(4) + ', ' + (+r.lon).toFixed(4) + (r.dem != null ? ' · ' + r.dem + ' m' : '') +
        '</span>';
      li.onclick = function () { showDetail(r); };
      resEl.appendChild(li);
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- Detail ----------
  function showDetail(r) {
    cur = r;
    detEl.style.display = 'grid';
    resZeigen(false);
    if (geoRes) { geoRes.innerHTML = ''; }
    saveRecent(r);
    updateFavBtn();
    var tz = r.tz || null;
    var iataZeile = '';
    if (r.iata) {
      iataZeile = esc(r.iata);
    } else if (r.iataNear) {
      iataZeile = esc(tx('osNaechsterFlughafen', { code: r.iataNear, km: Math.round(+r.iataNearKm) }));
    }
    var rows = [
      [esc(tx('osOrt')), esc(r.name)],
      [esc(tx('osKoordinaten')), (+r.lat).toFixed(6) + ', ' + (+r.lon).toFixed(6)],
      [esc(tx('osLand')), esc(r.cc || '') + (r.admin1 ? ' · ' + esc(r.admin1) : '')],
      [esc(tx('osHoehe')), r.dem != null ? r.dem + ' m' : '–'],
      [esc(tx('osPlz')), esc(r.plz || '–')]
    ];
    if (iataZeile) { rows.push([esc(tx('osIata')), iataZeile]); }
    rows.push([esc(tx('osZeitzone')), '<span id="osTz">' + esc(tz || '–') + '</span>']);
    infoEl.innerHTML = '<h2>' + esc(r.name) + '</h2><div class="kv">' +
      rows.map(function (kv) { return '<b>' + kv[0] + '</b><span>' + kv[1] + '</span>'; }).join('') + '</div>' +
      '<div style="margin-top:8px">' + esc(tx('osOrtszeit')) + ': <span id="osClock">–</span> <span id="osOff"></span></div>' +
      '<div id="osWetter" class="os-wetter" aria-live="polite" hidden></div>';
    startClock(tz);
    drawMap(+r.lat, +r.lon);
    drawIllu(r, tz);
    wetterLaden(r);
    if (!tz) { tzNachtragen(r); }
  }
  /* PLZ-Treffer und aeltere Fassungen von ort-db.php bringen keine Zeitzone mit.
     Sie wird ueber den naechsten Ort nachgeholt; bleibt sie unbekannt, zeigt die
     Uhr einen Strich statt stillschweigend die Geraetezeit des Besuchers. */
  function tzNachtragen(r) {
    if (!isFinite(r.lat) || !isFinite(r.lon)) { return; }
    api('ort-db.php?lat=' + encodeURIComponent(r.lat) + '&lon=' + encodeURIComponent(r.lon) + '&maxkm=250').then(function (j) {
      if (!j || !j.tz || cur !== r) { return; }
      r.tz = j.tz;
      var z = $('osTz');
      if (z) { z.textContent = j.tz; }
      startClock(j.tz);
      drawIllu(r, j.tz);
    });
  }
  /* Wetter am gewaehlten Ort ueber Open-Meteo (derselbe Dienst wie die Wetterzeile
     des Notfallblatts). Es geht nur die Koordinate raus, nichts wird gespeichert.
     Ohne Netz, bei Zeitueberschreitung oder Fehler bleibt die Zeile einfach weg. */
  /* Nur die Symbole stehen hier; die Bezeichnung kommt aus den Sprachdateien
     (Schluessel osWmo<code>), damit die Wetterzeile mituebersetzt wird. */
  var WETTER_CODES = {
    0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️',
    45: '🌫️', 48: '🌫️',
    51: '🌦️', 53: '🌦️', 55: '🌦️', 56: '🌧️', 57: '🌧️',
    61: '🌦️', 63: '🌧️', 65: '🌧️', 66: '🌧️', 67: '🌧️',
    71: '🌨️', 73: '🌨️', 75: '❄️', 77: '❄️',
    80: '🌦️', 81: '🌧️', 82: '⛈️', 85: '🌨️', 86: '❄️',
    95: '⛈️', 96: '⛈️', 99: '⛈️'
  };
  var wetterGen = 0;
  function wetterSymbol(code) {
    var ic = WETTER_CODES[code];
    return [ic || '🌡️', ic ? tx('osWmo' + code) : tx('osWetter')];
  }
  function wetterLaden(r) {
    var box = $('osWetter');
    if (!box) { return; }
    var gen = ++wetterGen;
    box.hidden = true;
    box.innerHTML = '';
    if (!isFinite(r.lat) || !isFinite(r.lon)) { return; }
    if (location.protocol === 'file:') { return; }
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent((+r.lat).toFixed(4)) +
      '&longitude=' + encodeURIComponent((+r.lon).toFixed(4)) +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
      '&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1';
    fetch(url).then(function (res) { return res.ok ? res.json() : null; }).then(function (j) {
      if (!j || gen !== wetterGen || !j.current) { return; }
      var c = j.current, tages = j.daily || {};
      var w = wetterSymbol(c.weather_code);
      var temp = Math.round(+c.temperature_2m);
      var teile = [w[1]];
      if (isFinite(+c.apparent_temperature)) { teile.push(tx('osGefuehlt', { c: Math.round(+c.apparent_temperature) })); }
      if (isFinite(+c.wind_speed_10m)) { teile.push(tx('osWind', { v: Math.round(+c.wind_speed_10m) })); }
      if (isFinite(+c.relative_humidity_2m)) { teile.push(tx('osLuftfeuchte', { p: Math.round(+c.relative_humidity_2m) })); }
      if (tages.temperature_2m_max && tages.temperature_2m_min &&
          isFinite(+tages.temperature_2m_max[0]) && isFinite(+tages.temperature_2m_min[0])) {
        teile.push(tx('osHeute', { min: Math.round(+tages.temperature_2m_min[0]), max: Math.round(+tages.temperature_2m_max[0]) }));
      }
      box.innerHTML = '<span class="os-wetter-ic" aria-hidden="true">' + w[0] + '</span>' +
        '<span class="os-wetter-temp">' + temp + ' °C</span>' +
        '<span class="os-wetter-rest">' + esc(teile.join(' · ')) + '</span>' +
        '<span class="os-wetter-src">Open-Meteo</span>';
      box.hidden = false;
    }).catch(function () {});
  }
  function startClock(tz) {
    if (clockTimer) { clearInterval(clockTimer); }
    var tick = function () {
      var now = new Date();
      var t = '–', off = tx('osZeitzoneUnbekannt');
      try {
        if (tz) {
          t = new Intl.DateTimeFormat(sprachLocale(), { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now);
          var p = new Intl.DateTimeFormat(sprachLocale(), { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(now);
          var z = p.find(function (x) { return x.type === 'timeZoneName'; });
          off = z ? z.value : '';
        }
      } catch (e) { t = '–'; off = tx('osZeitzoneUnbekannt'); }
      var c = $('osClock'); if (c) { c.textContent = t; }
      var o = $('osOff'); if (o) { o.textContent = off; }
    };
    tick(); clockTimer = setInterval(tick, 1000);
  }
  var baseLayer = null, layerCtl = null;
  function otmLayer() {
    return L.tileLayer('https://tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: 'Karte: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> (ODbL), <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA), H\u00f6he: SRTM' });
  }
  function osmLayer() {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' });
  }
  // Schweiz-BBOX (ca.): lon 5.9-10.5, lat 45.8-47.9
  function chImBbox(lat, lon) { return lat >= 45.8 && lat <= 47.9 && lon >= 5.9 && lon <= 10.5; }
  // USA-BBOX (inkl. AK/HI/PR, ca.): lon -180..-66, lat 17..72
  function usImBbox(lat, lon) { return lat >= 17 && lat <= 72 && lon >= -180 && lon <= -66; }
  // Österreich-BBOX (ca.): lon 9.5-17.2, lat 46.3-49.1
  function atImBbox(lat, lon) { return lat >= 46.3 && lat <= 49.1 && lon >= 9.5 && lon <= 17.2; }
  // Japan-BBOX (inkl. Okinawa, ca.): lon 122..154, lat 24..46
  function jpImBbox(lat, lon) { return lat >= 24 && lat <= 46 && lon >= 122 && lon <= 154; }
  function drawMap(lat, lon) {
    if (typeof L === 'undefined') { mapEl.textContent = tx('osKarteLaeuft'); return; }
    if (!map) { map = L.map(mapEl).setView([lat, lon], 11); } else { map.setView([lat, lon], 11); }
    // Regionale amtliche Karten (keyfrei): CH -> Swisstopo, US -> USGS, AT -> basemap.at,
    // JP -> GSI. Ueberall sonst Standard-Fallback OpenTopoMap (topografisch), OSM als
    // zuschaltbarer Alternativ-Layer im Layer-Control.
    var regional = null, regionalName = '';
    if (chImBbox(lat, lon)) {
      regional = L.tileLayer('https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg', { maxZoom: 18, attribution: '&copy; <a href="https://www.swisstopo.admin.ch/">swisstopo</a>' });
      regionalName = 'Swisstopo (CH)';
    } else if (usImBbox(lat, lon)) {
      regional = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: 'USGS National Map (public domain)' });
      regionalName = 'USGS Topo (US)';
    } else if (atImBbox(lat, lon)) {
      regional = L.tileLayer('https://maps.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png', { maxZoom: 19, attribution: '&copy; <a href="https://basemap.at/">basemap.at</a>' });
      regionalName = 'basemap.at (AT)';
    } else if (jpImBbox(lat, lon)) {
      regional = L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.gsi.go.jp/">GSI Japan</a>' });
      regionalName = 'GSI (JP)';
    }
    var bases = { 'OpenTopoMap': otmLayer(), 'OpenStreetMap': osmLayer() };
    if (regional) { bases[regionalName] = regional; }
    if (baseLayer) { map.removeLayer(baseLayer); }
    baseLayer = (regional ? bases[regionalName] : bases['OpenTopoMap']).addTo(map);
    if (layerCtl) { map.removeControl(layerCtl); }
    layerCtl = L.control.layers(bases, null, { position: 'topright' }).addTo(map);
    if (marker) { marker.setLatLng([lat, lon]); } else { marker = L.marker([lat, lon]).addTo(map); }
  }

  // ---------- SVG-Illustration (Sonne/Mond nach Sonnenstand am Ort, Berge mit Höhe) ----------
  /* Tag oder Nacht entscheidet die Sonnenhöhe am ORT (js/sonnenstand.js), nicht die
     Geräteuhrzeit und keine feste 6..19-Uhr-Regel: in Leadville geht die Sonne im
     Dezember kurz vor 17 Uhr unter, um 18 Uhr ist es dort längst Nacht.
     Der Stundenwert für den Bogen kommt ebenfalls von dort: Intl liefert für
     de-CH mit hour:'numeric' den String "06 Uhr", daraus wurde +"06 Uhr" = NaN und
     jeder Vergleich false – die Illustration zeigte deshalb immer "Nacht". */
  function drawIllu(r, tz) {
    var jetzt = Date.now();
    var lat = +(r.lat), lon = +(r.lon);
    var hatStand = typeof Sonnenstand !== 'undefined';
    var istTag = hatStand ? Sonnenstand.tag(lat, lon, jetzt) : true;
    var hour = hatStand ? Sonnenstand.stunde(tz, jetzt) : new Date().getHours();
    var sky = istTag ? ['#7ec8ff', '#dff3ff'] : ['#0b1035', '#2c3e70'];
    /* Bogen: Tag 6–18 Uhr, Nacht 19–6 Uhr. So läuft auch der Mond über den Himmel,
       statt bei negativer Höhe oben festzukleben. */
    var von = istTag ? 6 : 19;
    var hh = hour < von ? hour + 24 : hour;
    var ang = Math.min(Math.PI, Math.max(0, (hh - von) / (istTag ? 12 : 11) * Math.PI));
    var cx = 200 + Math.cos(Math.PI - ang) * 150, cy = 150 - Math.sin(ang) * 110;
    var body = istTag ? '#ffd54a' : '#e8e8f0';
    var dem = r.dem != null ? r.dem : 0;
    var mh = Math.min(90, Math.max(18, 30 + dem / 60)); // Berghöhe skaliert mit Höhe
    illu.innerHTML =
      '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + sky[0] + '"/><stop offset="1" stop-color="' + sky[1] + '"/></linearGradient></defs>' +
      '<rect width="400" height="190" rx="12" fill="url(#sky)"/>' +
      '<circle cx="' + cx.toFixed(1) + '" cy="' + Math.max(18, cy).toFixed(1) + '" r="16" fill="' + body + '"/>' +
      (istTag ? '' : '<circle cx="' + (cx - 6).toFixed(1) + '" cy="' + (Math.max(18, cy) - 4).toFixed(1) + '" r="13" fill="' + sky[0] + '" opacity=".8"/>') +
      '<path d="M0 190 L90 ' + (190 - mh) + ' L150 150 L230 ' + (190 - mh * 0.7) + ' L310 120 L400 190 Z" fill="#3d5a45"/>' +
      '<path d="M0 190 L90 ' + (190 - mh) + ' L150 150 L230 ' + (190 - mh * 0.7) + ' L310 120 L400 190" fill="none" stroke="#2c4030" stroke-width="2"/>' +
      '<text x="200" y="182" text-anchor="middle" font-size="13" fill="' + (istTag ? '#333' : '#eee') + '">' + esc(r.name) + ' · ' + esc(tx('osMeterUeberMeer', { m: dem })) + ' · ' + esc(istTag ? tx('osTag') : tx('osNacht')) + '</text>';
  }

  qEl.addEventListener('input', function () { clearTimeout(qEl._t); qEl._t = setTimeout(search, 250); });
  qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  var btnSearch = $('osBtnSearch'), btnClear = $('osBtnClear');
  if (btnSearch) { btnSearch.addEventListener('click', function () { search(); }); }
  if (btnClear) {
    btnClear.addEventListener('click', function () {
      qEl.value = '';
      resEl.innerHTML = '';
      resAnzahl = 0;
      resZeigen(true);
      setLoading(false);
      detEl.style.display = 'none';
      if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
      if (map) { map.remove(); map = null; marker = null; }
      if (geoRes) { geoRes.innerHTML = ''; }
      qEl.focus();
    });
  }
  if (resToggle) { resToggle.addEventListener('click', function () { resZeigen(true); }); }
  if (geoBtn) { geoBtn.addEventListener('click', measureFromHere); }
  if (favBtn) { favBtn.addEventListener('click', toggleFav); }
  /* Sprache gewechselt: Chips, Trefferzahl/Pfeil und der offene Ort neu beschriften. */
  document.addEventListener('spracheGeaendert', function () {
    renderChips();
    if (resEl && !resEl.hidden) { resAnzahl = resAnzahl || 0; resZeigen(true); } else { resZeigen(false); }
    if (cur) { showDetail(cur); }
  });
  renderChips();
})();
