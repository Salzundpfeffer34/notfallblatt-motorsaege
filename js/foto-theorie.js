/* foto-theorie.html – interaktive Iris-Blende, mechanisch wie im echten Objektiv nachgebaut:
   9 Lamellen, jede dreht sich um einen festen Pivot-Stift am Gehaeuse (R_PIN); ihre gerade
   Kante bleibt dabei tangential zur Oeffnung (Inkreisradius r) – das Neun-Eck dreht sich beim
   Schliessen leicht mit, wie bei einer echten Blende. Oeffnungsflaeche A = π·r².
   Extern wegen CSP (script-src 'self'). */
function ftT(key) {
  return window.NotfallI18n ? window.NotfallI18n.t(key) : key;
}
function ftTp(key, map) {
  var s = ftT(key);
  for (var k in map) s = s.split('{' + k + '}').join(map[k]);
  return s;
}
(function () {
  'use strict';

  var STOPS = [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
  var N_MIN = 1.2, N_MAX = 22;
  var F_MM = 50;          /* Beispiel-Brennweite für die mm-Angaben */
  var BLADES = 9;
  var R = 88;             /* Aussenkreis der Lamellen im viewBox (-100..100) */
  var R_PIN = 93;         /* Radius der festen Pivot-Stifte am Gehaeuse */
  var E_PIN = 4;          /* Abstand Pivot-Stift -> gerade Lamellenkante */
  var PHI0 = 0.35;        /* Winkel des ersten Stifts */
  var R_MIN = 5;          /* minimale sichtbare Öffnung */
  var SVGNS = 'http://www.w3.org/2000/svg';

  function $(id) { return document.getElementById(id); }
  function fmt(x, p) { return x.toFixed(p).replace('.', ','); }
  function fLabel(n) { return 'f/' + fmt(n, n < 10 ? 1 : 0); }

  function nFuerT(t) { return N_MIN * Math.pow(N_MAX / N_MIN, t); }
  function tFuerN(n) { return Math.log(n / N_MIN) / Math.log(N_MAX / N_MIN); }
  function rFuerN(n) { return Math.max(Math.min(R * (N_MIN / n), R), R_MIN); }

  /* Drehwinkel der Lamelle um ihren Stift bei Oeffnungs-Inkreisradius r:
     Stift liegt auf der Aussenseite der Kante im Abstand E_PIN, also R_PIN*cos(delta) = r + E_PIN. */
  function delta(r) {
    var c = (r + E_PIN) / R_PIN;
    if (c > 1) c = 1;
    if (c < -1) c = -1;
    return Math.acos(c);
  }

  /* Eine Lamelle: Streifen = Kappe (Kante n·p = r) geschnitten mit einem Winkelsektor um die
     Kanten-Normale theta = phi + delta(r); aussen am Aussenkreis R. 9 Streifen um je 40°
     versetzt ueberlappen sich spiralförmig und lassen genau ein Neun-Eck (Inkreisradius r) offen. */
  function bladePath(r, phi) {
    var s = Math.sqrt(Math.max(R * R - r * r, 0));
    if (s < 0.5) return '';
    var theta = phi + delta(r);
    var phiEdge = Math.atan2(s, r);
    var beta = Math.min(Math.PI / BLADES + 0.25, phiEdge);
    var cb = Math.cos(beta);
    var u0 = theta - beta, u1 = theta + beta;
    var pts = [];
    var steps = 24;
    for (var k = 0; k <= steps; k++) {
      var a = u0 + (2 * beta * k) / steps;
      pts.push((R * Math.cos(a)).toFixed(2) + ' ' + (R * Math.sin(a)).toFixed(2));
    }
    return 'M' + pts.join('L') +
           'L' + ((r / cb) * Math.cos(u1)).toFixed(2) + ' ' + ((r / cb) * Math.sin(u1)).toFixed(2) +
           'L' + ((r / cb) * Math.cos(u0)).toFixed(2) + ' ' + ((r / cb) * Math.sin(u0)).toFixed(2) +
           'Z';
  }

  function init() {
    var svg = $('ftIrisSvg');
    var slider = $('ftBlende');
    if (!svg || !slider) return;

    /* Presentation-Attribute statt nur CSS-Klassen: rendert auch bei gecachter/fehlender CSS korrekt */
    var bg = document.createElementNS(SVGNS, 'circle');
    bg.setAttribute('r', '95');
    bg.setAttribute('fill', '#fffbe8');
    svg.appendChild(bg);
    var blades = [];
    for (var i = 0; i < BLADES; i++) {
      var p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('class', 'ft-iris-lamelle');
      p.setAttribute('fill', '#3a3f44');
      p.setAttribute('stroke', '#14171a');
      p.setAttribute('stroke-width', '1');
      svg.appendChild(p);
      blades.push(p);
    }
    for (var j = 0; j < BLADES; j++) {
      var phi = PHI0 + j * (2 * Math.PI / BLADES);
      var pin = document.createElementNS(SVGNS, 'circle');
      pin.setAttribute('cx', (R_PIN * Math.cos(phi)).toFixed(2));
      pin.setAttribute('cy', (R_PIN * Math.sin(phi)).toFixed(2));
      pin.setAttribute('r', '3.4');
      pin.setAttribute('class', 'ft-iris-pin');
      pin.setAttribute('fill', '#14171a');
      svg.appendChild(pin);
    }
    var ring = document.createElementNS(SVGNS, 'circle');
    ring.setAttribute('r', '96');
    ring.setAttribute('class', 'ft-iris-ring');
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#1c1c1c');
    ring.setAttribute('stroke-width', '3');
    svg.appendChild(ring);

    var nOut = $('ftNOut'), dOut = $('ftD'), rOut = $('ftR'), aOut = $('ftA'), lOut = $('ftL');
    var chipsBox = $('ftChips');
    var chipBtns = [];

    var shownR = null, rafId = null, lastN = 1.2;
    var reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

    function renderBlades(r) {
      for (var i = 0; i < BLADES; i++) {
        blades[i].setAttribute('d', bladePath(r, PHI0 + i * (2 * Math.PI / BLADES)));
      }
    }

    function setN(n, animate) {
      lastN = n;
      var r = rFuerN(n);
      if (nOut) nOut.textContent = fLabel(n);
      var dMm = F_MM / n;
      var rMm = dMm / 2;
      var aMm = Math.PI * rMm * rMm;
      if (dOut) dOut.textContent = ftTp('ftcD', { f: F_MM, d: fmt(dMm, 1) });
      if (rOut) rOut.textContent = ftTp('ftcR', { r: fmt(rMm, 2) });
      if (aOut) aOut.textContent = ftTp('ftcA', { r: fmt(rMm, 2), a: fmt(aMm, 1) });
      if (lOut) lOut.textContent = ftTp('ftcL', { p: fmt(100 * Math.pow(N_MIN / n, 2), 1), ev: fmt(2 * Math.log(n / N_MIN) / Math.LN2, 1) });
      for (var c = 0; c < chipBtns.length; c++) {
        chipBtns[c].classList.toggle('aktiv', Math.abs(STOPS[c] - n) < 0.05);
      }
      slider.setAttribute('aria-valuetext', fLabel(n));
      if (!animate || reduced || typeof requestAnimationFrame !== 'function') {
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        shownR = r;
        renderBlades(r);
        return;
      }
      var from = (shownR === null ? r : shownR);
      if (rafId) cancelAnimationFrame(rafId);
      var t0 = null;
      var step = function (ts) {
        if (t0 === null) t0 = ts;
        var k = Math.min((ts - t0) / 260, 1);
        var e = 1 - Math.pow(1 - k, 3);
        shownR = from + (r - from) * e;
        renderBlades(shownR);
        if (k < 1) { rafId = requestAnimationFrame(step); } else { rafId = null; }
      };
      rafId = requestAnimationFrame(step);
    }

    if (chipsBox) {
      for (var s = 0; s < STOPS.length; s++) {
        (function (n) {
          var b = document.createElement('button');
          b.type = 'button';
          b.textContent = fLabel(n);
          b.addEventListener('click', function () {
            slider.value = Math.round(tFuerN(n) * 1000);
            setN(n, true);
          });
          chipsBox.appendChild(b);
          chipBtns.push(b);
        })(STOPS[s]);
      }
    }

    slider.addEventListener('input', function () { setN(nFuerT(slider.value / 1000), false); });
    slider.addEventListener('change', function () { setN(nFuerT(slider.value / 1000), true); });

    /* Klick auf a[href="#ft-iris"] oeffnet das Ausklapp-Menue */
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('a[href="#ft-iris"]')) {
        var d = $('ft-iris');
        if (d) d.open = true;
      }
    });

    var start = 2.8;
    slider.value = Math.round(tFuerN(start) * 1000);
    setN(start, false);
    document.addEventListener('spracheGeaendert', function () { setN(lastN, false); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/* Histogramm-Grafik (#ft-histo): Helligkeitsverteilung als Kurve; der Belichtungs-Schieber (EV)
   verschiebt sie, Clipping an den Rändern wird angezeigt. Sweet Spot = ETTR (rechts, ohne Clipping). */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  var SVGNS = 'http://www.w3.org/2000/svg';
  var X0 = 14, X1 = 306, Y0 = 156, YTOP = 16;
  var DOM = 300;

  function gauss(x, m, s) { var d = (x - m) / s; return Math.exp(-0.5 * d * d); }
  function modelY(x, ev) {
    var m = 150 + ev * 38;
    return gauss(x, m, 42) * 0.9 + gauss(x, m + 55, 26) * 0.35 + gauss(x, m - 70, 30) * 0.4;
  }
  function px(x) { return X0 + (x / DOM) * (X1 - X0); }
  function py(y) { return Y0 - (y / 1.3) * (Y0 - YTOP); }
  function el(name, attrs) {
    var e = document.createElementNS(SVGNS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function text(x, y, str, attrs) {
    var t = el('text', attrs || {});
    t.setAttribute('x', x);
    t.setAttribute('y', y);
    t.textContent = str;
    return t;
  }
  function fmt(x, p) { return x.toFixed(p).replace('.', ','); }

  function init() {
    var svg = $('ftHistoSvg');
    var slider = $('ftHistoEv');
    if (!svg || !slider) return;

    var defs = el('defs', {});
    var grad = el('linearGradient', { id: 'ftHistoGrad', x1: '0', y1: '0', x2: '1', y2: '0' });
    grad.appendChild(el('stop', { offset: '0', 'stop-color': '#0a0a0a' }));
    grad.appendChild(el('stop', { offset: '0.5', 'stop-color': '#8a8a86' }));
    grad.appendChild(el('stop', { offset: '1', 'stop-color': '#ffffff' }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    svg.appendChild(el('rect', { x: X0, y: YTOP, width: X1 - X0, height: Y0 - YTOP, fill: 'url(#ftHistoGrad)', stroke: '#999', 'stroke-width': '0.5' }));
    svg.appendChild(el('rect', { x: X0, y: YTOP, width: 10, height: Y0 - YTOP, fill: '#d52b1e', opacity: '0.35' }));
    svg.appendChild(el('rect', { x: X1 - 10, y: YTOP, width: 10, height: Y0 - YTOP, fill: '#d52b1e', opacity: '0.35' }));
    var lblW = { 'font-size': '7.5', fill: '#fff', 'paint-order': 'stroke', stroke: 'rgba(0,0,0,.65)', 'stroke-width': '2' };
    svg.appendChild(text(X0 + 3, YTOP + 9, ftT('ftcHClipL'), lblW));
    svg.appendChild(text(X1 - 3, YTOP + 9, ftT('ftcHClipR'), { 'font-size': '7.5', fill: '#d52b1e', 'text-anchor': 'end', 'font-weight': '700', 'paint-order': 'stroke', stroke: 'rgba(255,255,255,.7)', 'stroke-width': '2' }));

    var sweetX = px(262);
    svg.appendChild(el('line', { x1: sweetX, y1: YTOP, x2: sweetX, y2: Y0, stroke: '#2e7d32', 'stroke-width': '1.4', 'stroke-dasharray': '4 3' }));
    svg.appendChild(text(sweetX - 4, YTOP + 9, ftT('ftcHSweet'), { 'font-size': '7.5', fill: '#2e7d32', 'text-anchor': 'end', 'font-weight': '700', 'paint-order': 'stroke', stroke: 'rgba(255,255,255,.7)', 'stroke-width': '2' }));

    var ax = { 'font-size': '8', fill: '#555' };
    svg.appendChild(text(X0, Y0 + 12, ftT('ftcHBlack'), ax));
    svg.appendChild(text(X1, Y0 + 12, ftT('ftcHWhite'), { 'font-size': '8', fill: '#555', 'text-anchor': 'end' }));
    svg.appendChild(text((X0 + X1) / 2, Y0 + 23, ftT('ftcHAxis'), { 'font-size': '8', fill: '#555', 'text-anchor': 'middle' }));

    var curve = el('path', { fill: '#d52b1e', 'fill-opacity': '0.30', stroke: '#a91e14', 'stroke-width': '1.4' });
    svg.appendChild(curve);
    var meanLine = el('line', { stroke: '#1c1c1c', 'stroke-width': '1.2' });
    svg.appendChild(meanLine);

    var out = $('ftHistoOut');
    var status = $('ftHistoStatus');

    function update() {
      var ev = parseFloat(slider.value) || 0;
      var m = 150 + ev * 38;
      var d = '';
      for (var x = 0; x <= DOM; x += 3) {
        d += (x === 0 ? 'M' : 'L') + px(x).toFixed(1) + ' ' + py(modelY(x, ev)).toFixed(1);
      }
      curve.setAttribute('d', d + 'L' + X1 + ' ' + Y0 + 'L' + X0 + ' ' + Y0 + 'Z');
      var mx = px(Math.max(0, Math.min(DOM, m)));
      meanLine.setAttribute('x1', mx);
      meanLine.setAttribute('x2', mx);
      meanLine.setAttribute('y1', YTOP);
      meanLine.setAttribute('y2', Y0);

      var tot = 0, clipL = 0, clipR = 0;
      for (var x2 = -120; x2 <= DOM + 120; x2 += 3) {
        var y = modelY(x2, ev);
        tot += y;
        if (x2 < 0) clipL += y; else if (x2 > DOM) clipR += y;
      }
      if (out) out.textContent = (ev > 0 ? '+' : '') + fmt(ev, 1) + ' EV';
      if (status) {
        var pctR = 100 * clipR / tot, pctL = 100 * clipL / tot;
        if (pctR > 0.5) {
          status.textContent = ftTp('ftcHWarnR', { p: fmt(pctR, 1) });
          status.className = 'ft-histo-status warn';
        } else if (pctL > 0.5) {
          status.textContent = ftTp('ftcHWarnL', { p: fmt(pctL, 1) });
          status.className = 'ft-histo-status warn';
        } else {
          status.textContent = ftT('ftcHOk');
          status.className = 'ft-histo-status ok';
        }
      }
      slider.setAttribute('aria-valuetext', (ev > 0 ? '+' : '') + fmt(ev, 1) + ' EV');
    }

    slider.addEventListener('input', update);
    document.addEventListener('spracheGeaendert', update);
    update();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
