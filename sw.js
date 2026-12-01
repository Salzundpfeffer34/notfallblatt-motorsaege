/* sw.js – Service Worker: cached die statischen Seiten/App-Dateien (same-origin, GET)
   und liefert sie offline aus dem Cache (Cache-first, Netzwerk als Fallback).
   Externe APIs (Nominatim, Photon, Open-Meteo, worldtimeapi, Cloudflare, unpkg …)
   werden NICHT gecacht und gehen bei Netz normal durch; ohne Netz schlagen sie fehl
   (die Seiten haben eigene Offline-Fallbacks). Grosse lazy-Dateien (js/ort-db.js,
   js/etopo1.js) werden nicht precached, aber beim Laden gecacht. */
var CACHE = 'notfallblatt-v1';
var ROOT = new URL('./', self.location.href);
var CORE = [
  'index.html', 'sonne-mond.html', 'gpx-reduce.html', 'notfallblatt.html', 'bokeh.html',
  'ort-db-editor.html', 'impressum.html', '404.html', 'manifest.webmanifest',
  'css/style.css', 'css/hub.css', 'css/sonne-mond.css', 'css/bokeh.css', 'css/ort-db-editor.css',
  'js/framebust.js', 'js/sw-register.js', 'js/print-css.js', 'css/print.css', 'js/coords.js', 'js/i18n.js', 'js/texte-de.js',
  'js/app.js', 'js/hub.js', 'js/counter.js', 'js/sonne-mond.js', 'js/gpx-reduce.js',
  'js/bokeh.js', 'js/bokeh-linsen.js', 'js/ort-db-editor.js', 'js/koordinaten.js', 
  'js/datenschutz.js', 'js/konv-texte-en.js', 'js/konv-texte-fr.js', 'js/konv-texte-it.js', 'js/konv-texte-es.js',
  'js/texte-en.js', 'js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js',
  'js/tz-cities.js', 'js/ort-suche-data.js',
  'img/motorsaege.svg', 'img/sonne-mond.svg', 'img/pepe.svg', 'img/favicon.ico', 'img/apple-touch-icon.png',
  'koordinaten/index.html', 'koordinaten/datenschutz.html', 'koordinaten/meer.css', 'js/meer.js'
].map(function (p) { return new URL(p, ROOT); });

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(CORE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') { return; }
  var u = new URL(req.url);
  if (u.origin !== self.location.origin) { return; } // cross-origin (APIs, CDNs) durchlassen
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) { return hit; }
      return fetch(req).then(function (res) {
        if (res && res.ok && u.protocol !== 'http:' && u.protocol !== 'https:') { return res; }
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        if (req.mode === 'navigate') {
          return caches.match(new URL('index.html', ROOT)).then(function (m) { return m || caches.match(new URL('404.html', ROOT)); });
        }
        return new Response('', { status: 504, statusText: 'offline' });
      });
    })
  );
});
