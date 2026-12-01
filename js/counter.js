/* counter.js – DSGVO-konformer Besucherzaehler (POST an counter.php, relativ zur Seite).
   Online: wie bisher navigator.sendBeacon (bzw. fetch-Fallback).
   Offline: der Hit landet in einer IndexedDB-Outbox ('notfallblatt-counter'/'outbox') und wird
   vom Service Worker per Background Sync ('counter-outbox') bzw. beim naechsten Online-Event
   ('flush-counter'-Message an den SW) nachgesendet. 404 (z. B. GitHub Pages ohne PHP) loescht
   den Eintrag im SW – dort wird nichts endlos retryt. */

/* Reine Hilfsfunktionen (top-level, testbar) */
function counterSiteOf(pathname) {
  /* site = Dateiname der Seite (ohne Endung); bei index.* der Verzeichnisname,
     damit koordinaten/index.html als 'koordinaten' zaehlt und /index.html als 'index'. */
  var p = String(pathname || '').replace(/\/+$/, '');
  var seg = (p.split('/').pop() || 'index');
  var site = seg.replace(/\.(html?|php)$/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  if (site === '' || site === 'index') {
    var parts = p.split('/');
    var dir = parts.length >= 2 ? parts[parts.length - 2] : '';
    dir = dir.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
    site = dir || 'index';
  }
  return site;
}
function counterHitEntry(href, data) {
  /* Absoluter POST-Endpunkt + Payload, so wie ihn der Service Worker zum Nachsenden braucht. */
  return {
    url: new URL('counter.php', href).href,
    site: data.site || '', tz: data.tz || '', lang: data.lang || '', ref: data.ref || '',
    ts: Date.now()
  };
}

(function () {
  try {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') { return; }
    var data = {
      site: counterSiteOf(location.pathname),
      tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || ''),
      lang: (navigator.language || ''),
      ref: (document.referrer || '')
    };
    var entry = counterHitEntry(location.href, data);

    function idbOpen() {
      return new Promise(function (res, rej) {
        var r = indexedDB.open('notfallblatt-counter', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true }); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
    }
    function queueOffline() {
      try {
        idbOpen().then(function (db) {
          return new Promise(function (res) {
            var tx = db.transaction('outbox', 'readwrite');
            tx.objectStore('outbox').add(entry);
            tx.oncomplete = function () { res(); };
            tx.onerror = function () { res(); };
            tx.onabort = function () { res(); };
          });
        }).then(function () {
          if (navigator.serviceWorker) {
            navigator.serviceWorker.ready.then(function (reg) {
              if (reg && reg.sync && reg.sync.register) { reg.sync.register('counter-outbox').catch(function () {}); }
            }).catch(function () {});
          }
        }).catch(function () {});
      } catch (e) {}
    }
    function flushOutbox() {
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'flush-counter' });
        }
      } catch (e) {}
    }
    window.addEventListener('online', flushOutbox);

    if (navigator.onLine === false) {
      queueOffline(); /* offline: nur Outbox (sendBeacon-Queue wuerde doppelt zaehlen) */
    } else if (navigator.sendBeacon) {
      var fd = new FormData();
      for (var k in data) { fd.append(k, data[k]); }
      navigator.sendBeacon('counter.php', fd);
      flushOutbox(); /* online: gepufferte Offline-Treffer gleich mit nachsenden */
    } else {
      fetch('counter.php', { method: 'POST', keepalive: true, body: new URLSearchParams(data) })
        .then(function () { flushOutbox(); })
        .catch(function () { queueOffline(); });
    }
  } catch (e) {}
})();
