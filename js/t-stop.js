/* t-stop.html – Mini-Rechner f-Nummer -> T-Stop: T = N / sqrt(τ), Verlust = 2·log2(T/N) EV.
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
    var f = $('tsF'), tau = $('tsTau');
    if (!f || !tau) return;
    var tauOut = $('tsTauOut'), tOut = $('tsT'), evOut = $('tsEv'), backOut = $('tsTauBack');

    function update() {
      var n = parseFloat(f.value);
      if (!isFinite(n) || n <= 0) n = 2.8;
      var tr = (parseFloat(tau.value) || 90) / 100;
      var t = n / Math.sqrt(tr);
      if (tauOut) tauOut.textContent = fmt(tr * 100, 0) + ' %';
      if (tOut) tOut.textContent = 'T' + fmt(t, 1);
      if (evOut) evOut.textContent = fmt(2 * Math.log(t / n) / Math.LN2, 1) + ' EV';
      if (backOut) backOut.textContent = Tp('tscBack', { p: fmt((n / t) * (n / t) * 100, 0) });
      tau.setAttribute('aria-valuetext', fmt(tr * 100, 0) + ' %');
    }

    f.addEventListener('input', update);
    tau.addEventListener('input', update);
    document.addEventListener('spracheGeaendert', update);
    update();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
