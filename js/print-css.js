/* print-css.js – laedt css/print.css erst, wenn wirklich gedruckt wird
   (beforeprint / matchMedia('print')), nicht schon beim Seitenaufruf.
   Pfad-Präfix (root vs. koordinaten/) wird am manifest-Link abgeleitet. */
(function () {
  var loaded = false;
  function loadPrintCss() {
    if (loaded || document.querySelector('link[data-printcss]')) { return; }
    loaded = true;
    var m = document.querySelector('link[rel="manifest"]');
    var pre = m ? String(m.getAttribute('href')).replace(/manifest\.webmanifest.*$/, '') : '';
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.media = 'print';
    l.href = pre + 'css/print.css';
    l.setAttribute('data-printcss', '1');
    document.head.appendChild(l);
  }
  window.addEventListener('beforeprint', loadPrintCss);
  if (window.matchMedia) {
    var mq = window.matchMedia('print');
    var h = function (e) { if (e.matches) { loadPrintCss(); } };
    if (mq.addEventListener) { mq.addEventListener('change', h); }
    else if (mq.addListener) { mq.addListener(h); } // aeltere Browser
  }
})();
