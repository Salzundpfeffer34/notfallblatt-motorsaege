/* foto-theorie.html – interaktive Iris-Blende, mechanisch wie im echten Objektiv nachgebaut:
   9 Lamellen, jede dreht sich um einen festen Pivot-Stift am Gehaeuse (R_PIN); ihre gerade
   Kante bleibt dabei tangential zur Oeffnung (Inkreisradius r) – das Neun-Eck dreht sich beim
   Schliessen leicht mit, wie bei einer echten Blende. Oeffnungsflaeche A = π·r².
   Extern wegen CSP (script-src 'self'). */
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

    var shownR = null, rafId = null;
    var reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

    function renderBlades(r) {
      for (var i = 0; i < BLADES; i++) {
        blades[i].setAttribute('d', bladePath(r, PHI0 + i * (2 * Math.PI / BLADES)));
      }
    }

    function setN(n, animate) {
      var r = rFuerN(n);
      if (nOut) nOut.textContent = fLabel(n);
      var dMm = F_MM / n;
      var rMm = dMm / 2;
      var aMm = Math.PI * rMm * rMm;
      if (dOut) dOut.textContent = 'bei ' + F_MM + ' mm: d ≈ ' + fmt(dMm, 1) + ' mm';
      if (rOut) rOut.textContent = 'r = d/2 ≈ ' + fmt(rMm, 2) + ' mm';
      if (aOut) aOut.textContent = 'π · ' + fmt(rMm, 2) + '² ≈ ' + fmt(aMm, 1) + ' mm²';
      if (lOut) lOut.textContent = fmt(100 * Math.pow(N_MIN / n, 2), 1) + ' % von f/1,2 · ' +
                                  fmt(2 * Math.log(n / N_MIN) / Math.LN2, 1) + ' EV dunkler';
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
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
