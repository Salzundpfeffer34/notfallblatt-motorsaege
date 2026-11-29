/* foto-theorie.html – interaktive Iris-Blende: 9 Lamellen, f/1.2 bis f/22,
   Öffnungsfläche A = π·r². Extern wegen CSP (script-src 'self').
   Baut das SVG in #ftIrisSvg und steuert Slider + Blendenstufen-Chips. */
(function () {
  'use strict';

  var STOPS = [1.2, 1.4, 1.8, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
  var N_MIN = 1.2, N_MAX = 22;
  var F_MM = 50;          /* Beispiel-Brennweite für die mm-Angaben */
  var BLADES = 9;
  var R = 88;             /* Aussenradius der Lamellen im viewBox (-100..100) */
  var R_MIN = 5;          /* minimale sichtbare Öffnung */
  var SVGNS = 'http://www.w3.org/2000/svg';

  function $(id) { return document.getElementById(id); }
  function fmt(x, p) { return x.toFixed(p).replace('.', ','); }
  function fLabel(n) { return 'f/' + fmt(n, n < 10 ? 1 : 0); }

  function nFuerT(t) { return N_MIN * Math.pow(N_MAX / N_MIN, t); }
  function tFuerN(n) { return Math.log(n / N_MIN) / Math.log(N_MAX / N_MIN); }
  function rFuerN(n) { return Math.max(Math.min(R * (N_MIN / n), R), R_MIN); }

  /* Eine Lamelle: Streifen = Kappe (Sehne im Abstand r vom Mittelpunkt) geschnitten mit einem
     Winkelsektor um theta (Breite 2*beta mit beta knapp ueber 20°), aussen am Gehaeuse-Rand.
     9 solcher Streifen um je 40° versetzt ueberlappen sich spiralförmig (jede deckt die
     vorherige teilweise) und lassen genau ein Neun-Eck (Inkreisradius r) offen. */
  function bladePath(r, theta) {
    var s = Math.sqrt(Math.max(R * R - r * r, 0));
    if (s < 0.5) return '';
    var phi = Math.atan2(s, r);
    var beta = Math.min(Math.PI / BLADES + 0.25, phi);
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

    /* Hintergrund-Kreis (Öffnung sichtbar, auch ohne CSS) – Presentation-Attribute
       statt nur CSS-Klassen, damit das SVG auch bei gecachter/fehlender CSS korrekt rendert */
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

    function update(n) {
      var r = rFuerN(n);
      for (var i = 0; i < BLADES; i++) {
        blades[i].setAttribute('d', bladePath(r, 0.35 + i * (2 * Math.PI / BLADES)));
      }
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
    }

    if (chipsBox) {
      for (var s = 0; s < STOPS.length; s++) {
        (function (n) {
          var b = document.createElement('button');
          b.type = 'button';
          b.textContent = fLabel(n);
          b.addEventListener('click', function () {
            slider.value = Math.round(tFuerN(n) * 1000);
            update(n);
          });
          chipsBox.appendChild(b);
          chipBtns.push(b);
        })(STOPS[s]);
      }
    }

    function onSlider() { update(nFuerT(slider.value / 1000)); }
    slider.addEventListener('input', onSlider);
    slider.addEventListener('change', onSlider);

    /* Klick auf a[href="#ft-iris"] oeffnet das Ausklapp-Menue */
    document.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('a[href="#ft-iris"]')) {
        var d = $('ft-iris');
        if (d) d.open = true;
      }
    });

    var start = 2.8;
    slider.value = Math.round(tFuerN(start) * 1000);
    update(start);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
