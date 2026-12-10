/* sw.js – Service Worker: cached die statischen Seiten/App-Dateien (same-origin, GET)
   und liefert sie offline aus dem Cache (Cache-first, Netzwerk als Fallback).
   Externe APIs (Nominatim, Photon, Open-Meteo, worldtimeapi, Cloudflare, unpkg …)
   werden NICHT gecacht und gehen bei Netz normal durch; ohne Netz schlagen sie fehl
   (die Seiten haben eigene Offline-Fallbacks). Grosse lazy-Datei (js/ort-db.js, ca. 18 MB) wird NICHT precached, aber beim Laden gecacht.
   Zaehler: Offline-Hits landen in IndexedDB (Outbox) und werden per Background Sync
   ('counter-outbox') bzw. 'flush-counter'-Message nachgesendet (siehe unten). */
var CACHE = 'notfallblatt-v57';
var ROOT = new URL('./', self.location.href);
/* ort-db-editor.html/js/css duerfen NICHT im Precache stehen: die Seite ist per
   Basic Auth geschuetzt (.htaccess), ein SW-Cache wuerde sie ohne Server-Abfrage
   (und damit ohne Passwort) ausliefern. */
var CORE = [
  'index.html', 'sonne-mond.html', 'gpx-reduce.html', 'notfallblatt.html', 'bokeh.html',
  'impressum.html', '404.html', 'manifest.webmanifest',
  'css/style.css', 'css/hub.css', 'css/sonne-mond.css', 'css/bokeh.css',
  'js/framebust.js', 'js/theme.js', 'js/sw-register.js', 'js/print-css.js', 'css/print.css', 'js/coords.js', 'js/wetter.js', 'js/texte-de.js',
  'js/app.js', 'js/hub.js', 'js/counter.js', 'js/sonne-mond.js', 'js/gpx-reduce.js',
  'js/bokeh.js', 'js/bokeh-linsen.js', 'js/koordinaten.js', 'js/wmm.js',
  'js/datenschutz.js', 'js/konv-texte-en.js', 'js/konv-texte-fr.js', 'js/konv-texte-it.js', 'js/konv-texte-es.js', 'js/konv-texte-pt.js',
  'js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js', 'js/texte-en.js',
  'js/tz-cities.js', 'js/ort-suche-data.js', 'ort-suche.html', 'js/ort-suche-page.js', 'js/ort-reverse.js', 'css/ort-suche.css', 'css/spinner.css', 'js/spinner.js',
  'ort-suche-desktop.html', 'js/ort-suche-desktop.js', 'css/ort-suche-desktop.css', 'js/sonnenstand.js',
  'img/motorsaege.svg', 'img/kompassrose.svg', 'img/sonne-mond.svg', 'img/eule.svg', 'img/reiterin.svg', 'img/pepe.svg', 'img/favicon.ico', 'img/apple-touch-icon.png', 'img/icon-192.png', 'img/icon-512.png', 'img/icon-512-maskable.png',
  'koordinaten/index.html', 'koordinaten/datenschutz.html', 'koordinaten/meer.css', 'js/meer.js',
  'belichtungsmessung.html', 'blitz-verschluss.html', 'fokus.html', 'foto-konv.html', 'foto-theorie.html',
  'gefahrenermittlung.html', 'karnivoren.html', 'komposition.html', 'koordinaten-lernen.html', 'raw-jpeg.html', 'reitplatz.html', 't-stop.html', 'weissabgleich.html',
  'schweizer-orte-usa.html', 'js/schweizer-orte-usa.js', 'css/schweizer-orte-usa.css',
  '', 'koordinaten/',
  'js/bild-konv.js', 'js/blitz.js', 'js/etopo1.js', 'js/exif-gps.js', 'js/foto-theorie.js', 'js/gefahrenermittlung.js', 'js/koordinaten-lernen.js', 'js/karnivoren.js',
  'js/navi.js', 'js/navi-suche.js', 'js/polylingo.js', 'js/komposition.js', 'js/reitplatz.js', 'js/t-stop.js', 'js/tiff-decode.js',
  'css/buttons.css', 'css/foto-konv.css', 'css/foto-theorie.css', 'css/komposition.css', 'css/karnivoren.css', 'css/fuss.css', 'css/gefahrenermittlung.css', 'css/koordinaten-lernen.css', 'css/navi.css', 'css/reitplatz.css',
  'img/foto-konv.svg', 'img/foto-theorie.svg', 'img/koordinaten-lernen.svg', 'img/samtreitkappe.png',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/leaflet/images/marker-icon.png',
  'vendor/leaflet/images/marker-icon-2x.png', 'vendor/leaflet/images/marker-shadow.png', 'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'img/reithelm-icon.webp', 'img/samtreitkappe.webp', 'img/reiterin-samt-pferd.svg', 'img/demo-3-hund-wiese.jpg', 'img/demo-4-motorrad-wald.jpg'
].map(function (p) { return new URL(p, ROOT).href; });

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(CORE.map(function (p) { return c.add(p).catch(function () { /* einzeln fehlschlagend: egal */ }); }));
    }).then(function () { return self.skipWaiting(); })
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
  /* Privat geschuetzte Seiten (Basic Auth in .htaccess) nie cachen und nie aus dem
     Cache bedienen - ohne respondWith geht die Anfrage normal ans Netz, inklusive
     Passwort-Abfrage. */
  if (/\/ort-db-editor\.html$/.test(u.pathname)) { return; }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) { return hit; }
      return fetch(req).then(function (res) {
        if (res && res.ok && u.protocol !== 'http:' && u.protocol !== 'https:') { return res; }
        /* no-store (z. B. ort-db.php: Antwort haengt an lat/lon) NICHT cachen – sonst
           liefert caches.match(..., {ignoreSearch:true}) die erste Antwort auch fuer
           andere Koordinaten. */
        var cc = '';
        try { cc = String((res.headers && res.headers.get('cache-control')) || '').toLowerCase(); } catch (e2) { cc = ''; }
        if (res && res.ok && cc.indexOf('no-store') < 0) {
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


/* --- Offline-Puffer fuer den Besucherzaehler (Background Sync) ---
   js/counter.js legt bei offline einen Eintrag in IndexedDB ('notfallblatt-counter'/'outbox') ab
   und registriert den Sync-Tag 'counter-outbox'. Hier werden die gepufferten Hits per POST
   nachgesendet (identisches Payload wie counter.js: site/tz/lang/ref an counter.php).
   404 (z. B. GitHub Pages ohne PHP) loescht den Eintrag; Netzfehler behaelt ihn fuer den naechsten Sync. */
function counterIdbOpen() {
  return new Promise(function (res, rej) {
    var r = indexedDB.open('notfallblatt-counter', 1);
    r.onupgradeneeded = function () { r.result.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true }); };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
}
function flushCounterOutbox() {
  return counterIdbOpen().then(function (db) {
    return new Promise(function (resolve) {
      var tx;
      try { tx = db.transaction('outbox', 'readwrite'); } catch (e) { resolve(); return; }
      var store = tx.objectStore('outbox');
      var req = store.getAll();
      req.onsuccess = function () {
        var items = req.result || [];
        if (!items.length) { resolve(); return; }
        Promise.all(items.map(function (it) {
          return fetch(it.url, {
            method: 'POST',
            keepalive: true,
            body: new URLSearchParams({ site: it.site || '', tz: it.tz || '', lang: it.lang || '', ref: it.ref || '' })
          }).then(function (r) {
            if (r.ok || r.status === 404) { store.delete(it.id); } /* 404 = kein PHP hier: verwerfen */
            return r.ok;
          }).catch(function () { return false; }); /* offline: bleibt in der Outbox */
        })).then(function () { resolve(); });
      };
      req.onerror = function () { resolve(); };
    });
  }).catch(function () {});
}
self.addEventListener('sync', function (e) {
  if (e.tag === 'counter-outbox') { e.waitUntil(flushCounterOutbox()); }
});
self.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'flush-counter') { e.waitUntil(flushCounterOutbox()); }
});
