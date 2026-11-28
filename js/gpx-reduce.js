/* Hauptlogik fuer gpx-reduce.html (aus dem HTML ausgelagert, cachebar; CSP script-src self). */
'use strict';
function tx(k, vars) {
  var s;
  var w = (typeof window !== 'undefined') ? window : {};
  if (w.NotfallI18n && w.NotfallI18n.t) { s = w.NotfallI18n.t(k); }
  else { var d = w.NOTFALL_TEXTE && w.NOTFALL_TEXTE.de && w.NOTFALL_TEXTE.de.texte; s = (d && d[k] !== undefined) ? d[k] : k; }
  if (vars) { for (var v in vars) { s = s.split('{' + v + '}').join(String(vars[v])); } }
  return s;
}

/* ---------- Geometrie / Reduktion (rein, testbar) ---------- */
var EARTH_R = 6371000;
function haversineKm(a, b) {
  var fx = Math.PI / 180, dLat = (b.lat - a.lat) * fx, dLon = (b.lon - a.lon) * fx;
  var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * fx) * Math.cos(b.lat * fx) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_R * Math.asin(Math.sqrt(h)) / 1000;
}
function trackKm(pts) { var s = 0; for (var i = 1; i < pts.length; i++) { s += haversineKm(pts[i - 1], pts[i]); } return s; }
function gpxLayers(origPts, keptPts) {
  return {
    orig: origPts.map(function (p) { return [p.lat, p.lon]; }),
    kept: keptPts.map(function (p) { return [p.lat, p.lon]; }),
    markers: keptPts.map(function (p) { return { lat: p.lat, lon: p.lon, name: p.name || '' }; })
  };
}
function project(pts) {
  var lat0 = pts.reduce(function (m, p) { return Math.min(m, p.lat); }, 90);
  var fx = Math.PI / 180, cos0 = Math.cos((pts[0].lat) * fx);
  return pts.map(function (p) { return { x: (p.lon) * fx * EARTH_R * cos0, y: p.lat * fx * EARTH_R, i: 0 }; });
}
function distSegM(p, a, b) {
  var dx = b.x - a.x, dy = b.y - a.y;
  var len2 = dx * dx + dy * dy;
  var t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  var px = a.x + t * dx, py = a.y + t * dy;
  return Math.hypot(p.x - px, p.y - py);
}
function dpKeep(pts, eps) {
  var n = pts.length, keep = new Uint8Array(n);
  if (n < 3) { for (var i = 0; i < n; i++) { keep[i] = 1; } return keep; }
  keep[0] = 1; keep[n - 1] = 1;
  var stack = [[0, n - 1]];
  while (stack.length) {
    var ab = stack.pop(), a = ab[0], b = ab[1];
    var maxD = 0, idx = -1;
    for (var i = a + 1; i < b; i++) {
      var d = distSegM(pts[i], pts[a], pts[b]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps && idx > 0) { keep[idx] = 1; stack.push([a, idx]); stack.push([idx, b]); }
  }
  return keep;
}
function countKeep(keep) { var c = 0; for (var i = 0; i < keep.length; i++) { c += keep[i]; } return c; }
/* points: [{lat,lon,...}]; limit; forced: [indices]; epsStart -> {indices, eps} */
function reducePoints(points, limit, forced, epsStart) {
  var n = points.length;
  if (n <= limit) { return { indices: points.map(function (_, i) { return i; }), eps: 0 }; }
  var proj = project(points);
  points.forEach(function (p, i) { proj[i].i = i; });
  var maxSpan = Math.hypot(
    Math.max.apply(null, proj.map(function (p) { return p.x; })) - Math.min.apply(null, proj.map(function (p) { return p.x; })),
    Math.max.apply(null, proj.map(function (p) { return p.y; })) - Math.min.apply(null, proj.map(function (p) { return p.y; }))
  ) || 1;
  var lo = 0, hi = Math.max(maxSpan, epsStart || 0, 1), bestKeep = null, bestEps = hi;
  for (var it = 0; it < 25; it++) {
    var mid = (lo + hi) / 2;
    var keep = dpKeep(proj, mid);
    forced.forEach(function (i) { keep[i] = 1; });
    var c = countKeep(keep);
    if (c <= limit) { bestKeep = keep; bestEps = mid; hi = mid; } else { lo = mid; }
  }
  if (!bestKeep) { bestKeep = dpKeep(proj, hi); forced.forEach(function (i) { bestKeep[i] = 1; }); }
  var cnt = countKeep(bestKeep);
  if (cnt > limit) {
    // zu viele erzwungene Punkte: unbenannte gleichmaessig ausduennen
    var unforced = [];
    for (var j = 0; j < n; j++) { if (!bestKeep[j]) { continue; } if (forced.indexOf(j) >= 0) { continue; } unforced.push(j); }
    var drop = cnt - limit, step = unforced.length / Math.max(1, drop);
    var gone = {};
    for (var k = 0; k < drop; k++) { gone[Math.floor(k * step)] = 1; }
    var keep2 = new Uint8Array(n);
    for (var m = 0; m < n; m++) {
      var ui = unforced.indexOf(m);
      keep2[m] = bestKeep[m] && !(ui >= 0 && gone[ui]);
    }
    forced.forEach(function (i) { keep2[i] = 1; });
    bestKeep = keep2;
  }
  var indices = [];
  for (var q = 0; q < n; q++) { if (bestKeep[q]) { indices.push(q); } }
  return { indices: indices, eps: bestEps };
}
/* ---------- GPX parse/serialize ---------- */
function childText(el, tag) { var c = el.getElementsByTagName(tag); return c.length ? (c[0].textContent || '').trim() : ''; }
function parseGpx(text) {
  var doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length) { throw new Error(tx('gxjNoXml')); }
  var trkpts = [], tp = doc.getElementsByTagName('trkpt');
  for (var i = 0; i < tp.length; i++) {
    trkpts.push({
      lat: parseFloat(tp[i].getAttribute('lat')), lon: parseFloat(tp[i].getAttribute('lon')),
      ele: childText(tp[i], 'ele'), time: childText(tp[i], 'time'), name: childText(tp[i], 'name'), desc: childText(tp[i], 'desc'), sym: childText(tp[i], 'sym'), type: childText(tp[i], 'type')
    });
  }
  var wpts = [], wp = doc.getElementsByTagName('wpt');
  for (var j = 0; j < wp.length; j++) {
    wpts.push({
      lat: parseFloat(wp[j].getAttribute('lat')), lon: parseFloat(wp[j].getAttribute('lon')),
      ele: childText(wp[j], 'ele'), time: childText(wp[j], 'time'), name: childText(wp[j], 'name'), desc: childText(wp[j], 'desc'), sym: childText(wp[j], 'sym'), type: childText(wp[j], 'type')
    });
  }
  var trkName = '';
  var trk = doc.getElementsByTagName('trk');
  if (trk.length) { trkName = childText(trk[0], 'name'); }
  if (!trkName) { var md = doc.getElementsByTagName('metadata'); if (md.length) { trkName = childText(md[0], 'name'); } }
  return { trkpts: trkpts, wpts: wpts, trkName: trkName };
}
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function ptXml(p, tag, keepMeta, extXml) {
  var s = '<' + tag + ' lat="' + p.lat + '" lon="' + p.lon + '">';
  if (keepMeta && p.ele) { s += '<ele>' + esc(p.ele) + '</ele>'; }
  if (keepMeta && p.time) { s += '<time>' + esc(p.time) + '</time>'; }
  if (p.name) { s += '<name>' + esc(p.name) + '</name>'; }
  if (p.desc) { s += '<desc>' + esc(p.desc) + '</desc>'; }
  if (p.sym) { s += '<sym>' + esc(p.sym) + '</sym>'; }
  if (p.type) { s += '<type>' + esc(p.type) + '</type>'; }
  if (extXml) { s += '<extensions>' + extXml + '</extensions>'; }
  return s + '</' + tag + '>';
}
function buildGpx(orig, keptPts, opts) {
  var direct = opts.gpxType === 'direct';
  var nsTrp = (direct && opts.asRoute) ? ' xmlns:trp="http://www.garmin.com/xmlschemas/TripExtensions/v1"' : '';
  var viaXml = (direct && opts.asRoute) ? '<trp:ViaPoint><trp:CalculationMode>Direct</trp:CalculationMode></trp:ViaPoint>' : null;
  var out = '<?xml version="1.0" encoding="UTF-8"?>\n';
  out += '<gpx version="1.1" creator="gpx-reduce.html" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' + nsTrp + ' xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n';
  out += '<metadata><name>' + esc((orig.trkName || 'Tour') + ' (reduziert auf ' + keptPts.length + ' Punkte)') + '</name><time>' + new Date().toISOString() + '</time></metadata>\n';
  orig.wpts.forEach(function (w) { out += ptXml(w, 'wpt', opts.keepMeta) + '\n'; });
  var typeXml = opts.gpxType ? '<type>' + esc(opts.gpxType) + '</type>\n' : '';
  if (opts.asRoute) {
    out += '<rte><name>' + esc(orig.trkName || 'Tour') + '</name>\n' + typeXml;
    keptPts.forEach(function (p) { out += ptXml(p, 'rtept', opts.keepMeta, viaXml) + '\n'; });
    out += '</rte>\n';
  }
  out += '<trk><name>' + esc(orig.trkName || 'Tour') + '</name>\n' + typeXml + '<trkseg>\n';
  keptPts.forEach(function (p) { out += ptXml(p, 'trkpt', opts.keepMeta) + '\n'; });
  out += '</trkseg></trk>\n';
  out += '</gpx>\n';
  return out;
}
/* ---------- UI (nur im Browser) ---------- */
if (typeof document !== 'undefined') {
  var drop = document.getElementById('drop'), file = document.getElementById('file');
  var mapEl = document.getElementById('map'), showMapEl = document.getElementById('showMap');
  var gpx = null, reduced = null;
  var mapObj = null, mapLayer = null, leafletQueue = null;
  function loadLeaflet(cb) {
    if (window.L) { cb(); return; }
    if (leafletQueue) { leafletQueue.push(cb); return; }
    leafletQueue = [cb];
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
    css.crossOrigin = '';
    document.head.appendChild(css);
    var sc = document.createElement('script');
    sc.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    sc.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
    sc.crossOrigin = '';
    sc.onload = function () { var q = leafletQueue; leafletQueue = null; q.forEach(function (f) { f(); }); };
    document.head.appendChild(sc);
  }
  function drawMap() {
    if (!mapEl || !reduced || !gpx) { return; }
    loadLeaflet(function () {
      if (!mapObj) {
        mapObj = L.map(mapEl).setView([46.8, 8.2], 8);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: tx('gxjOsm') }).addTo(mapObj);
        mapLayer = L.layerGroup().addTo(mapObj);
      }
      mapLayer.clearLayers();
      var d = gpxLayers(gpx.trkpts, reduced.pts);
      L.polyline(d.orig, { color: '#c8c8c0', weight: 2, opacity: 0.9 }).addTo(mapLayer);
      L.polyline(d.kept, { color: '#2f6db3', weight: 3.5 }).addTo(mapLayer);
      d.markers.forEach(function (m) {
        var cm = L.circleMarker([m.lat, m.lon], { radius: 4, color: '#2f6db3', fillColor: '#2f6db3', fillOpacity: 0.9 });
        if (m.name) { cm.bindTooltip(esc(m.name)); }
        cm.addTo(mapLayer);
      });
      mapObj.fitBounds(L.latLngBounds(d.orig.concat(d.kept)).pad(0.15));
      setTimeout(function () { if (mapObj) { mapObj.invalidateSize(); } }, 60);
    });
  }
  function updateMap() {
    if (!mapEl) { return; }
    if (showMapEl && showMapEl.checked && reduced && gpx) {
      mapEl.style.display = '';
      drawMap();
    } else {
      mapEl.style.display = 'none';
    }
  }
  if (showMapEl) { showMapEl.addEventListener('change', updateMap); }
  drop.addEventListener('click', function () { file.click(); });
  drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  file.addEventListener('change', function () { if (file.files[0]) { loadFile(file.files[0]); } });
  ['dragover', 'dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.toggle('drag', ev === 'dragover'); if (ev === 'drop' && e.dataTransfer.files[0]) { loadFile(e.dataTransfer.files[0]); } });
  });
  function msg(t, cls) { var m = document.getElementById('msg'); m.textContent = t; m.className = cls || ''; }
  function loadFile(f) {
    var r = new FileReader();
    r.onload = function () {
      try {
        gpx = parseGpx(r.result);
        if (!gpx.trkpts.length) { throw new Error(tx('gxjNoPts')); }
        reduced = null;
        updateMap();
        document.getElementById('result').style.display = 'none';
        document.getElementById('run').style.display = '';
        var dlBtn0 = document.getElementById('dl');
        dlBtn0.disabled = true;
        dlBtn0.classList.add('secondary');
        var named = gpx.trkpts.filter(function (p) { return p.name; }).length + gpx.wpts.length;
        var st = document.getElementById('stats');
        st.style.display = 'flex';
        st.innerHTML =
          '<div class="stat"><b>' + gpx.trkpts.length + '</b><span>' + tx('gxjTrack') + '</span></div>' +
          '<div class="stat"><b>' + gpx.wpts.length + '</b><span>' + tx('gxjWp') + '</span></div>' +
          '<div class="stat"><b>' + named + '</b><span>' + tx('gxjNamed') + '</span></div>' +
          '<div class="stat"><b>' + trackKm(gpx.trkpts).toFixed(1) + ' km</b><span>' + tx('gxjKm') + '</span></div>' +
          '<div class="stat"><b>' + esc(gpx.trkName || '–') + '</b><span>' + tx('gxjName') + '</span></div>';
        msg(tx('gxjLoadedA') + f.name + tx('gxjLoadedB'), 'ok');
      } catch (e) { msg(tx('gxjErr') + e.message, 'err'); }
    };
    r.readAsText(f);
  }
  function limitVal() {
    var c = parseInt(document.getElementById('limitCustom').value, 10);
    return isFinite(c) && c >= 2 ? c : parseInt(document.getElementById('limit').value, 10);
  }
  document.getElementById('run').addEventListener('click', function () {
    if (!gpx) { msg(tx('gxjNoGpx'), 'err'); return; }
    var limit = limitVal();
    var keepEnds = document.getElementById('keepEnds').checked;
    var keepNamed = document.getElementById('keepNamed').checked;
    var forced = [];
    if (keepEnds) { forced.push(0, gpx.trkpts.length - 1); }
    if (keepNamed) { gpx.trkpts.forEach(function (p, i) { if (p.name) { forced.push(i); } }); }
    var res = reducePoints(gpx.trkpts, limit, forced, parseFloat(document.getElementById('eps').value) || 0);
    var keptPts = res.indices.map(function (i) { return gpx.trkpts[i]; });
    if (keepEnds) {
      if (!keptPts[0].name) { keptPts[0] = Object.assign({}, keptPts[0], { name: 'Start' }); }
      if (!keptPts[keptPts.length - 1].name) { keptPts[keptPts.length - 1] = Object.assign({}, keptPts[keptPts.length - 1], { name: 'Ziel' }); }
    }
    reduced = { pts: keptPts, eps: res.eps, limit: limit };
    var km0 = trackKm(gpx.trkpts), km1 = trackKm(keptPts);
    document.getElementById('cmp').innerHTML =
      '<tr><th></th><th>' + tx('gxjThPts') + '</th><th>' + tx('gxjThLen') + '</th></tr>' +
      '<tr><td>' + tx('gxjOrig') + '</td><td>' + gpx.trkpts.length + '</td><td>' + km0.toFixed(2) + ' km</td></tr>' +
      '<tr><td>' + tx('gxjRed') + '</td><td><b>' + keptPts.length + '</b> ' + tx('gxjLimit', { n: limit }) + '</td><td>' + km1.toFixed(2) + ' km (' + (km0 ? (100 * (km1 - km0) / km0).toFixed(1) : '0') + ' %)</td></tr>' +
      '<tr><td>' + tx('gxjTol') + '</td><td colspan="2">' + res.eps.toFixed(1) + ' m</td></tr>';
    drawPreview(gpx.trkpts, keptPts);
    updateMap();
    document.getElementById('result').style.display = '';
    var dlBtn = document.getElementById('dl');
    dlBtn.disabled = false;
    dlBtn.classList.remove('secondary');
    msg(tx('gxjDoneA') + gpx.trkpts.length + tx('gxjDoneB') + keptPts.length + tx('gxjDoneC'), 'ok');
  });
  function drawPreview(origPts, keptPts) {
    var svg = document.getElementById('preview');
    var all = origPts.concat(keptPts);
    var minLat = Math.min.apply(null, all.map(function (p) { return p.lat; })), maxLat = Math.max.apply(null, all.map(function (p) { return p.lat; }));
    var minLon = Math.min.apply(null, all.map(function (p) { return p.lon; })), maxLon = Math.max.apply(null, all.map(function (p) { return p.lon; }));
    var W = 600, H = 260, pad = 16;
    function xy(p) {
      var x = pad + (maxLon === minLon ? W / 2 : (p.lon - minLon) / (maxLon - minLon) * (W - 2 * pad));
      var y = H - pad - (maxLat === minLat ? H / 2 : (p.lat - minLat) / (maxLat - minLat) * (H - 2 * pad));
      return x.toFixed(1) + ',' + y.toFixed(1);
    }
    var s = '';
    s += '<polyline points="' + origPts.map(xy).join(' ') + '" fill="none" stroke="#c8c8c0" stroke-width="1.4"/>';
    s += '<polyline points="' + keptPts.map(xy).join(' ') + '" fill="none" stroke="#2f6db3" stroke-width="2.2"/>';
    keptPts.forEach(function (p) {
      var c = xy(p).split(',');
      s += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="3" fill="#2f6db3"><title>' + esc(p.name || (p.lat + ', ' + p.lon)) + '</title></circle>';
    });
    svg.innerHTML = s;
  }
  document.getElementById('dl').addEventListener('click', function () {
    if (!reduced || !gpx) { return; }
    var opts = { keepMeta: document.getElementById('keepEle').checked, asRoute: document.getElementById('asRoute').checked, gpxType: document.getElementById('gpxType').value };
    var xml = buildGpx(gpx, reduced.pts, opts);
    var name = (gpx.trkName || 'tour').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '') || 'tour';
    var blob = new Blob([xml], { type: 'application/gpx+xml' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name + '-garmin-' + reduced.pts.length + 'p.gpx';
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 500);
    clearGpx(tx('gxjDl'));
  });
  function clearGpx(note) {
    gpx = null; reduced = null;
    try { file.value = ''; } catch (e) {}
    document.getElementById('result').style.display = 'none';
    document.getElementById('stats').style.display = 'none';
    var dlBtn0 = document.getElementById('dl');
    dlBtn0.disabled = true;
    dlBtn0.classList.add('secondary');
    updateMap();
    msg(note, 'ok');
  }
  document.getElementById('clearFile').addEventListener('click', function () {
    clearGpx(tx('gxjClear'));
  });
}
