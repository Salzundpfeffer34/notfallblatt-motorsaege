/* sw-register.js – registriert den Service Worker sw.js (nur http/https, nie file://).
   Root-Pfad wird aus dem ersten Pfad-Segment ermittelt, damit es sowohl auf
   einer Domain-Root als auch auf GitHub Pages (/ projektname /) funktioniert. */
(function () {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') { return; }
  if (!('serviceWorker' in navigator)) { return; }
  var m = location.pathname.match(/^(\/[^/]+)?\//);
  var root = (m && m[1] ? m[1] : '') + '/';
  navigator.serviceWorker.register(root + 'sw.js').catch(function () { /* offline/lokal: egal */ });
})();
