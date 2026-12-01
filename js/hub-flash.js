// hub-flash.js – Reitplatz-Karte auf index.html: Reiterin "fotografiert" ihr Pferd, Blitz zufaellig alle ~4-9 s.
(function () {
  var el = document.getElementById('hubFoto');
  if (!el) { return; }
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
  function blitz() {
    el.classList.remove('blitz');
    void el.offsetWidth;
    el.classList.add('blitz');
    window.setTimeout(blitz, 4000 + Math.random() * 5000);
  }
  window.setTimeout(blitz, 2500);
})();
