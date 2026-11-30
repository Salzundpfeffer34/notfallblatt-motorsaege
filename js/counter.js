(function () {
  try {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') { return; }
    /* site = Dateiname der Seite (ohne Endung); bei index.* der Verzeichnisname,
       damit koordinaten/index.html als 'koordinaten' zaehlt und /index.html als 'index'. */
    var p = location.pathname.replace(/\/+$/, '');
    var seg = (p.split('/').pop() || 'index');
    var site = seg.replace(/\.(html?|php)$/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
    if (site === '' || site === 'index') {
      var parts = p.split('/');
      var dir = parts.length >= 2 ? parts[parts.length - 2] : '';
      dir = dir.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
      site = dir || 'index';
    }
    var data = {
      site: site,
      tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || ''),
      lang: (navigator.language || ''),
      ref: (document.referrer || '')
    };
    if (navigator.sendBeacon) {
      var fd = new FormData();
      for (var k in data) { fd.append(k, data[k]); }
      navigator.sendBeacon('counter.php', fd);
    } else {
      fetch('counter.php', { method: 'POST', keepalive: true, body: new URLSearchParams(data) }).catch(function () {});
    }
  } catch (e) {}
})();
