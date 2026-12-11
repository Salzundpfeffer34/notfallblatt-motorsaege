/* ort-reverse.js – Reverse-Geocoding für Fotos/GPX: nächster Ort zu lat/lon.
 * Reihenfolge: lokale JS-DB (js/ort-db.js, lazy) -> SQL-Endpunkt ort-db.php (mit dem/Höhe)
 * -> null (kein Treffer). Wiederverwendbar in bild-konv.js, gpx-reduce.js, sonne-mond.js.
 * window.ortReverse(lat, lon, maxKm, cb) -> cb({name, distKm, dem} | null)
 */
(function () {
  function haversineKm(a, b) {
    var fx = Math.PI / 180, dLa = (b.lat - a.lat) * fx, dLo = (b.lon - a.lon) * fx;
    var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * fx) * Math.cos(b.lat * fx) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  }
  function lookupJs(lat, lon, maxKm) {
    if (typeof ORT_DB === 'undefined') { return null; }
    var best = null, bd = maxKm;
    var lines = String(ORT_DB).split('\n');
    for (var i = 0; i < lines.length; i++) {
      var p = lines[i].split('|');
      if (p.length < 4) { continue; }
      var la = parseFloat(p[1]), lo = parseFloat(p[2]);
      if (!isFinite(la) || !isFinite(lo)) { continue; }
      var d = haversineKm({ lat: lat, lon: lon }, { lat: la, lon: lo });
      if (d <= bd) { bd = d; best = { name: p[0], distKm: d, dem: (p.length > 4 && p[4] !== '' ? parseInt(p[4], 10) : null) }; }
    }
    return best;
  }
  function loadJsDb(cb) {
    if (typeof ORT_DB !== 'undefined') { cb(true); return; }
    var sc = document.createElement('script');
    sc.src = 'js/ort-db.js';
    sc.onload = function () { cb(true); };
    sc.onerror = function () { cb(false); };
    document.head.appendChild(sc);
  }
  function sqlLookup(lat, lon, maxKm, cb) {
    if (!(location.protocol === 'http:' || location.protocol === 'https:')) { cb(null); return; }
    var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, 4000) : null;
    fetch('ort-db.php?lat=' + lat + '&lon=' + lon + '&maxkm=' + maxKm, ctl ? { signal: ctl.signal } : {})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (t) { clearTimeout(t); } cb(j && j.name ? j : null); })
      .catch(function () { if (t) { clearTimeout(t); } cb(null); });
  }
  window.ortReverse = function (lat, lon, maxKm, cb) {
    maxKm = maxKm || 60;
    // Reihenfolge wie sonne-mond: SQL-DB (voll, mit Hoehe) zuerst, JS-DB als Offline-Fallback
    sqlLookup(lat, lon, maxKm, function (hit) {
      if (hit) { cb(hit); return; }
      loadJsDb(function (ok) { cb(ok ? lookupJs(lat, lon, maxKm) : null); });
    });
  };
})();
