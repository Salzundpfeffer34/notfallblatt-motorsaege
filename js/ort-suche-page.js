/* ort-suche-page.js – Ort-Suche über ort-db.php (q/plz/lat-lon) mit Koordinaten-Parser
 * (dezimal, DMS, Dezimalminuten, LV95), Detailkarte (Leaflet), Ortszeit/UTC-Offset und SVG-Illustration. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var qEl = $('osQ'), resEl = $('osRes'), detEl = $('osDetail'), infoEl = $('osInfo'), mapEl = $('osMap'), illu = $('osIllu');
  var map = null, marker = null, clockTimer = null, cur = null;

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
  function search() {
    var q = qEl.value.trim();
    resEl.innerHTML = '';
    detEl.style.display = 'none';
    if (!q) { return; }
    var c = parseCoords(q);
    if (c && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180) {
      api('ort-db.php?lat=' + c.lat + '&lon=' + c.lon + '&maxkm=60').then(function (j) {
        if (j && j.name) { showDetail({ name: j.name, lat: j.lat, lon: j.lon, cc: j.cc, dem: j.dem, distKm: j.distKm }); }
        else { resEl.innerHTML = '<li>kein Ort im Umkreis (60 km)</li>'; }
      });
      return;
    }
    var up = q.toUpperCase();
    if (/^[A-Z]{3}$/.test(up)) { api('ort-db.php?q=' + encodeURIComponent(up) + sprachParam()).then(render); return; }       // IATA
    if (/^\d{4,6}$/.test(q)) { api('ort-db.php?plz=' + encodeURIComponent(q)).then(render); return; }             // PLZ
    api('ort-db.php?q=' + encodeURIComponent(q) + sprachParam()).then(render);                                                  // Name/alt
  }
  // andere Namen (alt) fuer die Trefferliste: ohne den Hauptnamen selbst, hoechstens zwei
  function altKurz(alt, name) {
    var own = String(name || '').toLowerCase();
    var l = String(alt || '').split(',').filter(function (a) {
      a = a.trim();
      return a && a.toLowerCase() !== own;
    });
    return l.slice(0, 2).join(', ');
  }
  function render(list) {
    resEl.innerHTML = '';
    if (!list || !list.length) { resEl.innerHTML = '<li>keine Treffer</li>'; return; }
    list.forEach(function (r) {
      var li = document.createElement('li');
      var auch = altKurz(r.alt, r.name);
      li.innerHTML = '<span class="pl">' + esc(r.name) + '</span> <span class="meta">' +
        (r.plz ? esc(r.plz) + ' ' : '') + esc(r.cc || '') + (r.iata ? ' · IATA ' + esc(r.iata) : '') +
        ' · ' + (+r.lat).toFixed(4) + ', ' + (+r.lon).toFixed(4) + (r.dem != null ? ' · ' + r.dem + ' m' : '') +
        (auch ? ' · auch: ' + esc(auch) : '') + '</span>';
      li.onclick = function () { showDetail(r); };
      resEl.appendChild(li);
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---------- Detail ----------
  function showDetail(r) {
    cur = r;
    detEl.style.display = 'grid';
    var tz = r.tz || null;
    var rows = [
      ['Ort', esc(r.name)],
      ['Koordinaten', (+r.lat).toFixed(6) + ', ' + (+r.lon).toFixed(6)],
      ['Land', esc(r.cc || '') + (r.admin1 ? ' · ' + esc(r.admin1) : '')],
      ['Höhe', r.dem != null ? r.dem + ' m' : '–'],
      ['PLZ', esc(r.plz || '–')],
      ['IATA', esc(r.iata || '–')],
      ['Alternativnamen', esc((r.alt || '').split(',').slice(0, 8).join(', ')) || '–'],
      ['Zeitzone', esc(tz || '–')]
    ];
    infoEl.innerHTML = '<h2>' + esc(r.name) + '</h2><div class="kv">' +
      rows.map(function (kv) { return '<b>' + kv[0] + '</b><span>' + kv[1] + '</span>'; }).join('') + '</div>' +
      '<div style="margin-top:8px">Ortszeit: <span id="osClock">–</span> <span id="osOff"></span></div>';
    startClock(tz);
    drawMap(+r.lat, +r.lon);
    drawIllu(r, tz);
  }
  function startClock(tz) {
    if (clockTimer) { clearInterval(clockTimer); }
    var tick = function () {
      var now = new Date();
      var t = '–', off = '';
      try {
        if (tz) {
          t = new Intl.DateTimeFormat('de-CH', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now);
          var p = new Intl.DateTimeFormat('de-CH', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(now);
          var z = p.find(function (x) { return x.type === 'timeZoneName'; });
          off = z ? z.value : '';
        } else {
          t = now.toLocaleTimeString('de-CH');
        }
      } catch (e) { t = now.toLocaleTimeString('de-CH'); }
      var c = $('osClock'); if (c) { c.textContent = t; }
      var o = $('osOff'); if (o) { o.textContent = off; }
    };
    tick(); clockTimer = setInterval(tick, 1000);
  }
  function drawMap(lat, lon) {
    if (typeof L === 'undefined') { mapEl.textContent = 'Karte lädt…'; return; }
    if (!map) {
      map = L.map(mapEl).setView([lat, lon], 11);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' }).addTo(map);
    } else { map.setView([lat, lon], 11); }
    if (marker) { marker.setLatLng([lat, lon]); } else { marker = L.marker([lat, lon]).addTo(map); }
  }

  // ---------- SVG-Illustration (Sonne/Mond je Ortszeit, Berge mit Höhe) ----------
  function drawIllu(r, tz) {
    var hour = new Date().getHours();
    try { if (tz) { hour = +new Intl.DateTimeFormat('de-CH', { timeZone: tz, hour: 'numeric', hour12: false }).format(new Date()); } } catch (e) {}
    var day = hour >= 6 && hour < 19;
    var sky = day ? ['#7ec8ff', '#dff3ff'] : ['#0b1035', '#2c3e70'];
    var ang = (hour - 6) / 12 * Math.PI; // 0..π über Tag
    var cx = 200 + Math.cos(Math.PI - ang) * 150, cy = 150 - Math.sin(ang) * 110;
    var body = day ? '#ffd54a' : '#e8e8f0';
    var dem = r.dem != null ? r.dem : 0;
    var mh = Math.min(90, Math.max(18, 30 + dem / 60)); // Berghöhe skaliert mit Höhe
    illu.innerHTML =
      '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="' + sky[0] + '"/><stop offset="1" stop-color="' + sky[1] + '"/></linearGradient></defs>' +
      '<rect width="400" height="190" rx="12" fill="url(#sky)"/>' +
      '<circle cx="' + cx.toFixed(1) + '" cy="' + Math.max(18, cy).toFixed(1) + '" r="16" fill="' + body + '"/>' +
      (day ? '' : '<circle cx="' + (cx - 6).toFixed(1) + '" cy="' + (Math.max(18, cy) - 4).toFixed(1) + '" r="13" fill="' + sky[0] + '" opacity=".8"/>') +
      '<path d="M0 190 L90 ' + (190 - mh) + ' L150 150 L230 ' + (190 - mh * 0.7) + ' L310 120 L400 190 Z" fill="#3d5a45"/>' +
      '<path d="M0 190 L90 ' + (190 - mh) + ' L150 150 L230 ' + (190 - mh * 0.7) + ' L310 120 L400 190" fill="none" stroke="#2c4030" stroke-width="2"/>' +
      '<text x="200" y="182" text-anchor="middle" font-size="13" fill="' + (day ? '#333' : '#eee') + '">' + esc(r.name) + ' · ' + dem + ' m ü. M. · ' + (day ? '☀ Tag' : '☾ Nacht') + '</text>';
  }

  qEl.addEventListener('input', function () { clearTimeout(qEl._t); qEl._t = setTimeout(search, 250); });
  qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { search(); } });
})();
