/* blitz-verschluss.html – Leitzahl-Rechner: GN(ISO) = GN(100)·√(ISO/100); Blende = GN(ISO)/Distanz.
   Extern wegen CSP (script-src 'self'). */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function fmt(x, p) { return x.toFixed(p).replace('.', ','); }
  function T(key) {
    return window.NotfallI18n ? window.NotfallI18n.t(key) : key;
  }
  function Tp(key, map) {
    var s = T(key);
    for (var k in map) s = s.split('{' + k + '}').join(map[k]);
    return s;
  }

  function init() {
    var gn = $('blGn'), dist = $('blDist'), iso = $('blIso');
    if (!gn || !dist || !iso) return;
    var out = $('blOut'), out2 = $('blOut2');

    function update() {
      var g = parseFloat(gn.value);
      if (!isFinite(g) || g <= 0) g = 36;
      var d = parseFloat(dist.value);
      if (!isFinite(d) || d <= 0) d = 3;
      var i = parseFloat(iso.value) || 100;
      var gIso = g * Math.sqrt(i / 100);
      var f = gIso / d;
      if (out) out.textContent = Tp('blcOut', { f: fmt(f, 1), iso: fmt(i, 0), g: fmt(gIso, 1) });
      if (out2) out2.textContent = fmt(gIso / 8, 1) + ' m';
      gn.setAttribute('aria-valuetext', 'GN ' + fmt(g, 0));
      dist.setAttribute('aria-valuetext', fmt(d, 1) + ' m');
    }

    gn.addEventListener('input', update);
    dist.addEventListener('input', update);
    iso.addEventListener('change', update);
    document.addEventListener('spracheGeaendert', update);
    update();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
