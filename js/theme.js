/* theme.js – Schalter «Dark Mode aus».
   Der Dark Mode kommt aus dem System (prefers-color-scheme: dark). Wer ihn nicht
   will, schaltet ihn hier ab: dann steht auf <html> das Attribut data-theme="light"
   und alle Dark-Bloecke greifen nicht mehr (die Regel lauten
   :root:not([data-theme="light"]) …). Die Wahl liegt in localStorage.
   Wird OHNE defer im <head> geladen, damit das Umschalten nicht aufblitzt. */
(function () {
  var KEY = 'notfallblatt-theme';
  var root = document.documentElement;

  function gelesen() {
    try { return (window.localStorage.getItem(KEY) === 'light') ? 'light' : ''; } catch (e) { return ''; }
  }
  function geschrieben(v) {
    try {
      if (v === 'light') { window.localStorage.setItem(KEY, 'light'); }
      else { window.localStorage.removeItem(KEY); }
    } catch (e) { /* localStorage gesperrt: Wahl gilt nur fuer diese Seite */ }
  }
  function istHell() { return root.getAttribute('data-theme') === 'light'; }
  function systemDunkel() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }
  /* Der Schalter ist nur sinnvoll, wenn Dark Mode an ist (System dunkel) oder
     wenn er bereits abgeschaltet wurde (dann muss man ihn zurueckstellen koennen). */
  function sinnvoll() { return systemDunkel() || istHell(); }

  function knoepfe() {
    var out = [];
    var all = document.querySelectorAll('[data-theme-schalter]');
    for (var i = 0; i < all.length; i++) { out.push(all[i]); }
    return out;
  }

  function aktualisieren() {
    if (!document.body) { return; }
    var hell = istHell(), zeigen = sinnvoll(), bs = knoepfe();
    var text = hell ? 'Dark Mode einschalten (dem System folgen)' : 'Dark Mode ausschalten';
    var zeichen = hell ? '\u2600\uFE0F' : '\uD83C\uDF19';
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      b.hidden = !zeigen;
      b.setAttribute('aria-pressed', hell ? 'false' : 'true');
      b.setAttribute('aria-label', text);
      b.setAttribute('title', text);
      b.textContent = zeichen;
    }
  }

  function setzen(v) {
    if (v === 'light') { root.setAttribute('data-theme', 'light'); }
    else { root.removeAttribute('data-theme'); }
    geschrieben(v);
    aktualisieren();
  }
  function umschalten() { setzen(istHell() ? '' : 'light'); }

  /* Sofort anwenden – noch vor dem ersten Aufbau der Seite */
  if (gelesen() === 'light') { root.setAttribute('data-theme', 'light'); }

  document.addEventListener('click', function (e) {
    var t = e.target;
    while (t && t !== document && t.nodeType === 1) {
      if (t.hasAttribute('data-theme-schalter')) { e.preventDefault(); umschalten(); return; }
      t = t.parentNode;
    }
  });

  try {
    var mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    if (mq) {
      if (mq.addEventListener) { mq.addEventListener('change', aktualisieren); }
      else if (mq.addListener) { mq.addListener(aktualisieren); }
    }
  } catch (e) { /* kein matchMedia */ }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', aktualisieren);
  } else {
    aktualisieren();
  }
  window.addEventListener('load', aktualisieren);

  window.Theme = { setzen: setzen, umschalten: umschalten, aktualisieren: aktualisieren, istHell: istHell };
})();
