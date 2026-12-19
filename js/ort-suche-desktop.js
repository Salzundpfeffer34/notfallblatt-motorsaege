/* ort-suche-desktop.js – Ort-Suche in der ausfuehrlichen Ansicht fuer grosse Bildschirme.
   Holt die Daten wie die Smartphone-Fassung (js/ort-suche-page.js: ort-db.php?q=/plz=/lat-lon,
   Open-Meteo fuer das Wetter, Sonnenzeiten lokal gerechnet) und baut daraus: Trefferkarten,
   Karte ueber die volle Breite, «Ortsprofil» und «Zeit & Licht». Eigener Aufbau, weil das
   Layout ein anderes ist (Karten statt Liste, zwei Spalten unter der Karte) - die Datenwege
   und die Bedeutung der Felder sind aber dieselben wie in js/ort-suche-page.js. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var qEl = $('ovQ'), statusEl = $('ovStatus'), chipsEl = $('ovChips');
  var listeEl = $('ovListe'), trefferEl = $('ovTreffer'), anzahlEl = $('ovAnzahl'), einEl = $('ovEin'), aufEl = $('ovAuf');
  var detailEl = $('ovDetail'), nameEl = $('ovName'), profilEl = $('ovProfil'), sonneEl = $('ovSonne');
  var uhrEl = $('ovUhr'), zoneEl = $('ovZone'), diffEl = $('ovDiff'), wetterEl = $('ovWetter');
  var messungEl = $('ovMessung'), favEl = $('ovFav');

  /* Texte in der eingestellten Sprache (js/polylingo.js) mit {platzhaltern};
     ohne Polylingo (Datei direkt geoeffnet) gilt Deutsch. */
  function tx(k, vars) {
    var s;
    var w = (typeof window !== 'undefined') ? window : {};
    if (w.Polylingo && w.Polylingo.t) { s = w.Polylingo.t(k); }
    else { var d = w.NOTFALL_TEXTE && w.NOTFALL_TEXTE.de && w.NOTFALL_TEXTE.de.texte; s = (d && d[k] !== undefined) ? d[k] : k; }
    if (vars) { for (var v in vars) { s = s.split('{' + v + '}').join(String(vars[v])); } }
    return s;
  }
  /* Uhrzeiten in der Landessprache; de bleibt schweizerisch (de-CH). */
  function sprachLocale() {
    var l = String(document.documentElement.lang || 'de').slice(0, 2).toLowerCase();
    return l === 'de' ? 'de-CH' : l;
  }

  var FAV_KEY = 'ovFavs', RECENT_KEY = 'ovRecent', MAX_CHIPS = 6;
  var state = { cur: null, treffer: [], map: null, marker: null, uhr: null, wetterGen: 0, gen: 0 };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function liste(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function merke(key, wert, max) {
    var l = liste(key).filter(function (x) { return x.name !== wert.name; });
    l.unshift(wert);
    try { localStorage.setItem(key, JSON.stringify(l.slice(0, max))); } catch (e) {}
  }
  function vergiss(key, name) {
    try { localStorage.setItem(key, JSON.stringify(liste(key).filter(function (x) { return x.name !== name; }))); } catch (e) {}
  }
  function istFav(name) { return liste(FAV_KEY).some(function (x) { return x.name === name; }); }

  // ---------- Chips: Favoriten und Verlauf ----------
  function chipsZeichnen() {
    chipsEl.innerHTML = '';
    liste(FAV_KEY).forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ov-chip fav';
      b.innerHTML = '⭐ ' + esc(r.name) + '<span class="ov-x" title="' + esc(tx('osFavEntfernen')) + '">✕</span>';
      b.addEventListener('click', function (ev) {
        if (ev.target.className === 'ov-x') {
          ev.stopPropagation();
          vergiss(FAV_KEY, r.name);
          chipsZeichnen();
          if (state.cur && state.cur.name === r.name) { favKnopf(); }
          return;
        }
        detailZeigen(r);
      });
      chipsEl.appendChild(b);
    });
    liste(RECENT_KEY).forEach(function (r) {
      if (istFav(r.name)) { return; }
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ov-chip';
      b.textContent = r.name;
      b.addEventListener('click', function () { detailZeigen(r); });
      chipsEl.appendChild(b);
    });
    if (liste(RECENT_KEY).length || liste(FAV_KEY).length) {
      var c = document.createElement('button');
      c.type = 'button';
      c.className = 'ov-chip';
      c.textContent = tx('osVerlaufLoeschen');
      c.addEventListener('click', function () {
        try { localStorage.removeItem(RECENT_KEY); } catch (e) {}
        chipsZeichnen();
      });
      chipsEl.appendChild(c);
    }
  }

  // ---------- Koordinaten ----------
  function parseKoordinate(roh) {
    var s = String(roh).trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
    var lv = s.match(/^(\d{6,7})\s+(\d{6,7})$/);
    if (lv) {
      var e = parseFloat(lv[1]), n = parseFloat(lv[2]);
      var y = (e - 2600000) / 1000000, x = (n - 1200000) / 1000000;
      var la = 16.9023892 + 3.238272 * x + 0.791484 * x * y + 0.1306 * x * y * y - 0.0436 * x * x * x;
      var lo = 2.6779094 + 4.728982 * y + 0.791484 * y * y + 0.1306 * y * y * y - 0.0436 * x * x * y;
      return { lat: la * 100 / 36, lon: lo * 100 / 36 };
    }
    var dms = s.match(/^(\d{1,3})[°d]\s*(\d{1,2})['′m]?\s*([\d.]+)?["″s]?\s*([NS])\s+(\d{1,3})[°d]\s*(\d{1,2})['′m]?\s*([\d.]+)?["″s]?\s*([EOEW])$/i);
    if (dms) {
      var la2 = (+dms[1]) + (+dms[2]) / 60 + (parseFloat(dms[3] || 0)) / 3600;
      var lo2 = (+dms[5]) + (+dms[6]) / 60 + (parseFloat(dms[7] || 0)) / 3600;
      return { lat: dms[4].toUpperCase() === 'S' ? -la2 : la2, lon: dms[8].toUpperCase() === 'W' ? -lo2 : lo2 };
    }
    var dm = s.match(/^(\d{1,3})[°\s]\s*(\d{1,2}\.\d+)['′]?\s*([NS])\s+(\d{1,3})[°\s]\s*(\d{1,2}\.\d+)['′]?\s*([EOEW])$/i);
    if (dm) {
      var la3 = (+dm[1]) + (+dm[2]) / 60, lo3 = (+dm[5]) + (+dm[6]) / 60;
      return { lat: dm[3].toUpperCase() === 'S' ? -la3 : la3, lon: dm[7].toUpperCase() === 'W' ? -lo3 : lo3 };
    }
    var dec = s.match(/^(-?\d{1,3}\.\d+)\s+(-?\d{1,3}\.\d+)$/);
    if (dec) { return { lat: +dec[1], lon: +dec[2] }; }
    return null;
  }

  // ---------- Suche ----------
  function hole(url) {
    return fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  // ---------- Trefferliste: nach der Auswahl zuklappen, Pfeil klappt sie wieder auf ----------
  /* Ein Klick auf eine Trefferkarte erledigt beides: Detail zeigen und Liste zu. Sonst
     bliebe die Liste über dem Detail stehen und man müsste erst «einklappen» drücken.
     Der Knopf «▸ Trefferliste einblenden (n)» steht ausserhalb der Liste (in der Liste
     waere er mit ihr versteckt) und erscheint nur, wenn es zugeklappte Treffer gibt. */
  function listeZeigen(offen) {
    state.listeOffen = offen;
    listeEl.hidden = !offen;
    if (!aufEl) { return; }
    var n = state.treffer.length;
    aufEl.hidden = offen || n < 1;
    aufEl.setAttribute('aria-expanded', offen ? 'true' : 'false');
    aufEl.textContent = tx('osAufklappen', { n: n });
  }

  function suche() {
    var q = qEl.value.trim();
    state.gen++;
    var gen = state.gen;
    trefferEl.innerHTML = '';
    state.treffer = [];
    listeZeigen(false);
    detailEl.hidden = true;
    statusEl.textContent = '';
    if (!q) { return; }
    statusEl.textContent = tx('osSucheLaeuft');
    var c = parseKoordinate(q);
    if (c && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180) {
      hole('ort-db.php?lat=' + c.lat + '&lon=' + c.lon + '&maxkm=60').then(function (j) {
        if (gen !== state.gen) { return; }
        if (!j || !j.name) { statusEl.textContent = tx('osKeinOrtDesk'); return; }
        statusEl.textContent = '';
        detailZeigen({ name: j.name, lat: j.lat, lon: j.lon, cc: j.cc, dem: j.dem, tz: j.tz, admin1: j.admin1, plz: j.plz, pop: j.pop, feat: j.feat, distKm: j.distKm });
      });
      return;
    }
    var istPlz = /^\d{4,6}$/.test(q);
    var url = istPlz ? 'ort-db.php?plz=' + encodeURIComponent(q) : 'ort-db.php?q=' + encodeURIComponent(q);
    hole(url).then(function (list) {
      if (gen !== state.gen) { return; }
      if (!list || !list.length) {
        statusEl.textContent = tx('osKeineTrefferTip');
        return;
      }
      statusEl.textContent = '';
      trefferZeichnen(list);
    });
  }

  function trefferZeichnen(list) {
    state.treffer = list;
    anzahlEl.textContent = list.length === 1 ? tx('osTrefferEins') : tx('osTreffer', { n: list.length });
    var flagge = function (cc) {
      var c = String(cc || '').toUpperCase();
      if (!/^[A-Z]{2}$/.test(c)) { return ''; }
      return String.fromCodePoint(0x1F1E6 + c.charCodeAt(0) - 65, 0x1F1E6 + c.charCodeAt(1) - 65) + ' ';
    };
    list.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ov-tk';
      var rechts = [];
      if (r.plz) { rechts.push(esc(r.plz)); }
      if (r.dem != null) { rechts.push(r.dem + ' m'); }
      var marken = [flagge(r.cc) + esc(r.cc || '') + (r.admin1 ? ' · ' + esc(r.admin1) : '')];
      if (r.iata) {
        marken.push('<span class="ov-tk-marke">✈ ' + esc(r.iata) + '</span>');
      } else if (r.iataNear) {
        marken.push('<span class="ov-tk-marke flughafen">✈ ' + esc(r.iataNear) + ' · ' + Math.round(+r.iataNearKm) + ' km</span>');
      }
      b.innerHTML = '<span class="ov-tk-name">' + esc(r.name) + '</span>' +
        '<span class="ov-tk-rechts">' + rechts.join(' · ') + '</span>' +
        '<span class="ov-tk-zeile2">' + marken.join('') + '</span>';
      b.addEventListener('click', function () { detailZeigen(r); });
      trefferEl.appendChild(b);
    });
    listeZeigen(true);
  }

  // ---------- Karte ----------
  function chBbox(lat, lon) { return lat >= 45.8 && lat <= 47.9 && lon >= 5.9 && lon <= 10.5; }
  function usBbox(lat, lon) { return lat >= 17 && lat <= 72 && lon >= -180 && lon <= -66; }
  function karteZeichnen(lat, lon) {
    if (typeof L === 'undefined') { $('ovKarte').textContent = tx('osKarteLaeuft'); return; }
    if (!state.map) {
      state.map = L.map('ovKarte', { scrollWheelZoom: true }).setView([lat, lon], 11);
      L.control.scale({ imperial: false }).addTo(state.map);
    } else {
      state.map.setView([lat, lon], 11);
    }
    var otm = L.tileLayer('https://tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: 'Karte: &copy; OpenStreetMap (ODbL), OpenTopoMap (CC-BY-SA)' });
    var osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' });
    var basis = { 'OpenTopoMap': otm, 'OpenStreetMap': osm };
    var regional = null, regionalName = '';
    if (chBbox(lat, lon)) {
      regional = L.tileLayer('https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg', { maxZoom: 18, attribution: '&copy; swisstopo' });
      regionalName = 'Swisstopo (CH)';
    } else if (usBbox(lat, lon)) {
      regional = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: 'USGS National Map (public domain)' });
      regionalName = 'USGS Topo (US)';
    }
    if (regional) { basis[regionalName] = regional; }
    if (state.basis) { state.map.removeLayer(state.basis); }
    state.basis = (regional || otm).addTo(state.map);
    if (state.ctl) { state.map.removeControl(state.ctl); }
    state.ctl = L.control.layers(basis, null, { position: 'topright' }).addTo(state.map);
    if (state.marker) { state.marker.setLatLng([lat, lon]); } else { state.marker = L.marker([lat, lon]).addTo(state.map); }
  }

  // ---------- Detail ----------
  function zeile(ic, text) { return '<li><span class="ov-ic" aria-hidden="true">' + ic + '</span><span class="ov-tx">' + text + '</span></li>'; }

  function detailZeigen(r) {
    state.cur = r;
    detailEl.hidden = false;
    listeZeigen(false);
    nameEl.textContent = r.name || '–';
    merke(RECENT_KEY, { name: r.name, lat: +r.lat, lon: +r.lon, cc: r.cc || '' }, MAX_CHIPS);
    chipsZeichnen();
    favKnopf();
    messungEl.textContent = '';
    karteZeichnen(+r.lat, +r.lon);
    uhrStarten(r.tz || null);
    sonneZeichnen(r);
    profilZeichnen(r);
    wetterHolen(r);
    if (!r.tz || r.pop == null) { nachladen(r); }
  }

  function nachladen(r) {
    hole('ort-db.php?lat=' + encodeURIComponent(r.lat) + '&lon=' + encodeURIComponent(r.lon) + '&maxkm=60').then(function (j) {
      if (!j || state.cur !== r) { return; }
      if (j.pop != null) { r.pop = j.pop; }
      if (j.feat) { r.feat = j.feat; }
      if (j.admin2) { r.admin2 = j.admin2; }
      if (j.dem != null) { r.dem = j.dem; }
      if (j.tz && !r.tz) { r.tz = j.tz; uhrStarten(r.tz); sonneZeichnen(r); }
      profilZeichnen(r);
    });
  }

  /* Textlabel statt Emoji: die echte Ort-Suche schreibt «Koordinaten», «Land»,
     «Höhe» usw. als Wort hin (showDetail in js/ort-suche-page.js). Ein Symbol wie
     📍 oder 🗺 muss man erst deuten und es sieht je nach Betriebssystem anders aus -
     darum hier dieselbe Beschriftung, linksbuendig in einer eigenen Spalte, damit
     die Werte untereinander stehen. */
  function wertZeile(label, wert) {
    return '<li><b class="ov-lbl">' + label + '</b><span class="ov-tx">' + wert + '</span></li>';
  }

  function profilZeichnen(r) {
    var z = [];
    z.push(wertZeile(esc(tx('osKoordinaten')), (+r.lat).toFixed(5) + ', ' + (+r.lon).toFixed(5)));
    var land = esc(r.cc || '') + (r.admin1 ? ' · ' + esc(r.admin1) : '');
    if (land) { z.push(wertZeile(esc(tx('osLand')), land)); }
    if (r.dem != null) { z.push(wertZeile(esc(tx('osHoehe')), esc(tx('osMeterUeberMeer', { m: r.dem })))); }
    if (r.pop != null) { z.push(wertZeile(esc(tx('osEinwohner')), (+r.pop).toLocaleString(sprachLocale()))); }
    if (r.plz) { z.push(wertZeile(esc(tx('osPlz')), esc(r.plz))); }
    if (r.feat) { z.push(wertZeile(esc(tx('osTyp')), esc(featText(r.feat)))); }
    if (r.iata) {
      z.push(wertZeile(esc(tx('osIata')), esc(r.iata)));
    } else if (r.iataNear) {
      z.push(wertZeile(esc(tx('osIata')), esc(tx('osNaechsterFlughafen', { code: r.iataNear, km: Math.round(+r.iataNearKm) }))));
    }
    profilEl.innerHTML = z.join('');
  }

  function featText(feat) {
    var f = String(feat || '').toUpperCase();
    if (f.indexOf('PPL') === 0) { return tx('osFeatSiedlung'); }
    if (f.indexOf('AIRP') === 0 || f === 'AIRF') { return tx('osFeatFlugplatz'); }
    if (f.indexOf('PK') === 0 || f.indexOf('MT') === 0 || f.indexOf('HLL') === 0) { return tx('osFeatGipfel'); }
    if (f.indexOf('LK') === 0 || f.indexOf('LKS') === 0) { return tx('osFeatSee'); }
    if (f.indexOf('STM') === 0 || f.indexOf('STM') === 0) { return tx('osFeatBach'); }
    if (f.indexOf('FRST') === 0) { return tx('osFeatWald'); }
    if (f.indexOf('PPLX') === 0) { return tx('osFeatOrtsteil'); }
    return f;
  }

  // ---------- Uhr, Zone, Differenz ----------
  function zoneName(tz, ms) {
    try {
      var p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date(ms));
      var z = p.filter(function (x) { return x.type === 'timeZoneName'; })[0];
      var v = z ? z.value : '';
      return (/^[A-Za-z]{2,6}$/.test(v) && v.indexOf('GMT') !== 0) ? v : tz;
    } catch (e) { return tz; }
  }
  function offsetMin(tz, ms) {
    try {
      var p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date(ms));
      var z = p.filter(function (x) { return x.type === 'timeZoneName'; })[0];
      var m = z ? /GMT([+-])(\d{2}):(\d{2})/.exec(z.value) : null;
      if (!m) { return null; }
      return (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
    } catch (e) { return null; }
  }
  function offsetText(min) {
    var v = Math.abs(min), h = Math.floor(v / 60), m = v % 60;
    return 'UTC' + (min < 0 ? '−' : '+') + h + (m ? ':' + ('0' + m).slice(-2) : '');
  }
  function dauerText(ms) {
    var min = Math.round(ms / 60000), h = Math.floor(min / 60), m = min % 60;
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  }

  function uhrStarten(tz) {
    if (state.uhr) { clearInterval(state.uhr); }
    var tick = function () {
      var jetzt = new Date();
      if (tz) {
        try {
          uhrEl.textContent = new Intl.DateTimeFormat(sprachLocale(), {
            timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit'
          }).format(jetzt);
        } catch (e) { uhrEl.textContent = '–'; }
      } else {
        uhrEl.textContent = jetzt.toLocaleTimeString(sprachLocale());
      }
      var name = tz ? zoneName(tz, jetzt.getTime()) : '';
      var off = tz ? offsetMin(tz, jetzt.getTime()) : null;
      zoneEl.textContent = [name, off == null ? '' : offsetText(off)].filter(Boolean).join(' · ') || tx('osGeraetezeit');
      var eigen = offsetMin(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', jetzt.getTime());
      if (off != null && eigen != null) {
        var d = off - eigen;
        diffEl.textContent = d === 0
          ? tx('osZeitGleich')
          : (d > 0 ? tx('osZeitVoraus', { d: dauerText(d * 60000) }) : tx('osZeitHinter', { d: dauerText(-d * 60000) }));
      } else {
        diffEl.textContent = '';
      }
    };
    tick();
    state.uhr = setInterval(tick, 1000);
  }

  // ---------- Sonne: Höhe über eine kompakte NOAA-Rechnung ----------
  function sonnenHoehe(lat, lon, ms) {
    var rad = Math.PI / 180;
    var n = ms / 86400000 + 2440587.5 - 2451545.0;
    var L = (280.460 + 0.9856474 * n) % 360;
    var g = (357.528 + 0.9856003 * n) % 360;
    var lam = L + 1.915 * Math.sin(g * rad) + 0.020 * Math.sin(2 * g * rad);
    var eps = 23.439 - 0.0000004 * n;
    var ra = Math.atan2(Math.cos(eps * rad) * Math.sin(lam * rad), Math.cos(lam * rad)) / rad;
    var dec = Math.asin(Math.sin(eps * rad) * Math.sin(lam * rad)) / rad;
    var gmst = ((18.697374558 + 24.06570982441908 * n) % 24 + 24) % 24;
    var ha = (((gmst * 15 + lon) % 360) - ra + 540) % 360 - 180;
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec * rad) +
      Math.cos(lat * rad) * Math.cos(dec * rad) * Math.cos(ha * rad)) / rad;
  }
  function uebergaenge(lat, lon, von, bis, ziel, steigend) {
    var schritt = 10 * 60000, out = [];
    var prev = sonnenHoehe(lat, lon, von) - ziel;
    for (var t = von + schritt; t <= bis; t += schritt) {
      var cur = sonnenHoehe(lat, lon, t) - ziel;
      if ((steigend && prev < 0 && cur >= 0) || (!steigend && prev > 0 && cur <= 0)) {
        var a = t - schritt, b = t;
        for (var k = 0; k < 28; k++) {
          var m = (a + b) / 2, v = sonnenHoehe(lat, lon, m) - ziel;
          if ((steigend && v < 0) || (!steigend && v > 0)) { a = m; } else { b = m; }
        }
        out.push((a + b) / 2);
      }
      prev = cur;
    }
    return out;
  }
  function zeitIn(tz, ms) {
    try {
      return new Intl.DateTimeFormat(sprachLocale(), { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
    } catch (e) { return '–'; }
  }
  function datumIn(tz, ms) {
    try {
      return new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
    } catch (e) { return ''; }
  }

  function sonneZeichnen(r) {
    var lat = +r.lat, lon = +r.lon, tz = r.tz || null;
    var jetzt = Date.now();
    var von = jetzt - 30 * 3600e3, bis = jetzt + 36 * 3600e3;
    var heute = datumIn(tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', jetzt);
    var amTag = function (ms) { return datumIn(tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', ms) === heute; };
    var auf = uebergaenge(lat, lon, von, bis, -0.833, true).filter(amTag);
    var unter = uebergaenge(lat, lon, von, bis, -0.833, false).filter(amTag);
    var p6auf = uebergaenge(lat, lon, von, bis, 6, true).filter(amTag);
    var p6aus = uebergaenge(lat, lon, von, bis, 6, false).filter(amTag);
    var m4auf = uebergaenge(lat, lon, von, bis, -4, true).filter(amTag);
    var m4aus = uebergaenge(lat, lon, von, bis, -4, false).filter(amTag);
    var m6auf = uebergaenge(lat, lon, von, bis, -6, true).filter(amTag);
    var m6aus = uebergaenge(lat, lon, von, bis, -6, false).filter(amTag);

    var z = [];
    if (auf.length && unter.length) {
      z.push(zeile('☀', esc(tx('osAufUntergang', { auf: zeitIn(tz, auf[0]), unter: zeitIn(tz, unter[0]) }))));
      z.push(zeile('⏳', esc(tx('osTageslaenge', { d: dauerText(unter[0] - auf[0]) }))));
    } else {
      z.push(zeile('☀', esc(tx('osPolartag'))));
    }
    if (p6aus.length && m4aus.length) {
      var gold = esc(tx('osGoldeneStunde', { von: zeitIn(tz, p6aus[0]), bis: zeitIn(tz, m4aus[0]) }));
      if (m4auf.length && p6auf.length) { gold += ' · ' + esc(tx('osMorgens', { von: zeitIn(tz, m4auf[0]), bis: zeitIn(tz, p6auf[0]) })); }
      z.push(zeile('🌅', gold));
    }
    if (m4aus.length && m6aus.length) {
      var blau = esc(tx('osBlaueStunde', { von: zeitIn(tz, m4aus[0]), bis: zeitIn(tz, m6aus[0]) }));
      if (m6auf.length && m4auf.length) { blau += ' · ' + esc(tx('osMorgens', { von: zeitIn(tz, m6auf[0]), bis: zeitIn(tz, m4auf[0]) })); }
      z.push(zeile('🌆', blau));
    }
    var hoehe = sonnenHoehe(lat, lon, jetzt);
    z.push(zeile(hoehe > 0 ? '🌞' : '🌙', esc(tx(hoehe > 0 ? 'osJetztTag' : 'osJetztNacht', { h: hoehe.toFixed(1) }))));
    sonneEl.innerHTML = z.join('');
  }

  // ---------- Wetter (Open-Meteo) ----------
  /* Nur die Symbole stehen hier; die Bezeichnung kommt aus den Sprachdateien
     (Schluessel osWmo<code>), damit die Wetterzeile mituebersetzt wird. */
  var WMO = {
    0: '☀️', 1: '🌤️', 2: '⛅', 3: '☁️',
    45: '🌫️', 48: '🌫️',
    51: '🌦️', 53: '🌦️', 55: '🌦️',
    61: '🌦️', 63: '🌧️', 65: '🌧️',
    71: '🌨️', 73: '🌨️', 75: '❄️', 77: '❄️',
    80: '🌦️', 81: '🌧️', 82: '⛈️',
    85: '🌨️', 86: '❄️',
    95: '⛈️', 96: '⛈️', 99: '⛈️'
  };
  function wetterHolen(r) {
    var gen = ++state.wetterGen;
    wetterEl.hidden = true;
    wetterEl.innerHTML = '';
    if (!isFinite(r.lat) || !isFinite(r.lon)) { return; }
    /* Anbieterwahl steckt in js/wetter.js: USA -> NWS/NOAA, Schweiz -> MeteoSchweiz
       ICON-CH1, sonst Open-Meteo. Ohne das Modul bleibt die Wetterzeile weg. */
    if (!window.Wetter) { return; }
    window.Wetter.jetzt(r.lat, r.lon, r.cc).then(function (j) {
      /* JMA (Japan) und IPMA (Portugal) liefern keine aktuelle Temperatur,
         nur Hoechst- und Tiefstwert – die Zeile erscheint dann mit «–». */
      if (!j || gen !== state.wetterGen) { return; }
      var temp = isFinite(+j.temp) ? Math.round(+j.temp) : null;
      if (temp === null && !(isFinite(+j.max) && isFinite(+j.min))) { return; }
      var ic = WMO[j.code];
      var w = [ic || '🌡️', ic ? tx('osWmo' + j.code) : tx('osWetter')];
      var rest = [w[1]];
      if (isFinite(+j.gefuehlt)) { rest.push(tx('osGefuehlt', { c: Math.round(+j.gefuehlt) })); }
      if (isFinite(+j.wind)) { rest.push(tx('osWind', { v: Math.round(+j.wind) })); }
      if (isFinite(+j.max) && isFinite(+j.min)) {
        rest.push(tx('osHeute', { min: Math.round(+j.min), max: Math.round(+j.max) }));
      }
      wetterEl.innerHTML = '<span class="ov-w-ic" aria-hidden="true">' + w[0] + '</span>' +
        '<span class="ov-w-temp">' + (temp === null ? '–' : temp) + ' °C</span>' +
        '<span class="ov-w-rest">' + esc(rest.join(' · ')) + '</span>' +
        '<span class="ov-w-src">' + esc(j.quelle || 'Open-Meteo') + '</span>';
      wetterEl.hidden = false;
    }).catch(function () {});
  }

  // ---------- Aktionen ----------
  function favKnopf() {
    if (!state.cur) { return; }
    var an = istFav(state.cur.name);
    favEl.textContent = (an ? '★' : '☆') + ' ' + tx('osFavorit');
    favEl.classList.toggle('ist-fav', an);
  }
  function messen() {
    var r = state.cur;
    if (!r || !navigator.geolocation) { messungEl.textContent = tx('osGeoNichtVerfuegbar'); return; }
    messungEl.textContent = tx('osStandortLaeuft');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var R = 6371, p = Math.PI / 180;
      var dLat = (r.lat - pos.coords.latitude) * p, dLon = (r.lon - pos.coords.longitude) * p;
      var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(pos.coords.latitude * p) * Math.cos(r.lat * p) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
      var km = 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
      var y = Math.sin(dLon) * Math.cos(r.lat * p);
      var x = Math.cos(pos.coords.latitude * p) * Math.sin(r.lat * p) - Math.sin(pos.coords.latitude * p) * Math.cos(r.lat * p) * Math.cos(dLon);
      var brg = (Math.atan2(y, x) / p + 360) % 360;
      var himmel = ['N', 'NNO', 'NO', 'ONO', 'O', 'OSO', 'SO', 'SSO', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(brg / 22.5) % 16];
      messungEl.textContent = tx('osVonHierErg', { km: km.toFixed(1), grad: Math.round(brg), richtung: himmel });
    }, function () { messungEl.textContent = tx('osStandortFehler'); }, { timeout: 10000 });
  }
  function linkTeilen() {
    var r = state.cur;
    if (!r) { return; }
    var url = location.origin + location.pathname + '?lat=' + (+r.lat).toFixed(5) + '&lon=' + (+r.lon).toFixed(5) + '&name=' + encodeURIComponent(r.name || '');
    var fertig = function () { messungEl.textContent = tx('osLinkKopiert', { url: url }); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(fertig, fertig);
    } else {
      fertig();
    }
  }

  // ---------- Start ----------
  $('ovSuchen').addEventListener('click', suche);
  $('ovLeeren').addEventListener('click', function () {
    qEl.value = '';
    statusEl.textContent = '';
    trefferEl.innerHTML = '';
    state.treffer = [];
    listeZeigen(false);
    detailEl.hidden = true;
    state.cur = null;
    qEl.focus();
  });
  qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); suche(); } });
  einEl.addEventListener('click', function () {
    listeZeigen(false);
    statusEl.textContent = tx('osTrefferEingeklappt', { n: state.treffer.length });
  });
  if (aufEl) { aufEl.addEventListener('click', function () { listeZeigen(true); }); }
  $('ovZentrieren').addEventListener('click', function () {
    if (state.cur && state.map) { state.map.setView([+state.cur.lat, +state.cur.lon], 12); }
  });
  favEl.addEventListener('click', function () {
    var r = state.cur;
    if (!r) { return; }
    if (istFav(r.name)) { vergiss(FAV_KEY, r.name); } else { merke(FAV_KEY, { name: r.name, lat: +r.lat, lon: +r.lon, cc: r.cc || '' }, 20); }
    favKnopf();
    chipsZeichnen();
  });
  $('ovHier').addEventListener('click', messen);
  $('ovLink').addEventListener('click', linkTeilen);
  $('ovDruck').addEventListener('click', function () { window.print(); });

  var klebend = document.querySelector('.ov-suchbereich');
  window.addEventListener('scroll', function () {
    if (klebend) { klebend.classList.toggle('ist-fest', window.scrollY > 4); }
  });

  /* Sprache gewechselt: Chips, Trefferzahl/Pfeil und der offene Ort neu beschriften.
     Die Karte bleibt stehen (Leaflet-Objekte ueberstehen den Sprachwechsel). */
  document.addEventListener('spracheGeaendert', function () {
    chipsZeichnen();
    listeZeigen(!!state.listeOffen);
    if (state.cur) {
      profilZeichnen(state.cur);
      sonneZeichnen(state.cur);
      favKnopf();
      wetterHolen(state.cur);
    }
  });

  chipsZeichnen();

  var p = new URLSearchParams(location.search);
  if (p.get('lat') && p.get('lon')) {
    detailZeigen({ name: p.get('name') || tx('osKoordinate'), lat: +p.get('lat'), lon: +p.get('lon') });
  }
})();
