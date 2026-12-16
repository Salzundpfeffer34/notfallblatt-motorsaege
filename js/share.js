/* share.js – injiziert einen "📤 Teilen"-Link in jeden .fuss-links (Footer).
 * Web Share API wenn verfügbar, sonst URL in die Zwischenablage kopieren. */
(function () {
  'use strict';
  function teilen() {
    var url = location.href;
    var titel = document.title || 'Notfallblatt Motorsäge';
    if (navigator.share) {
      navigator.share({ title: titel, text: titel, url: url }).catch(function () {});
      return;
    }
    var done = function (ok) {
      var el = document.querySelector('.fuss-links .os-share-feedback');
      if (el) { el.textContent = ok ? ' Link kopiert!' : ' Kopieren fehlgeschlagen'; setTimeout(function () { el.textContent = ''; }, 2500); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
    } else {
      try {
        var ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        done(ok);
      } catch (e) { done(false); }
    }
  }
  function init() {
    var links = document.querySelectorAll('.fuss-links');
    for (var i = 0; i < links.length; i++) {
      if (links[i].querySelector('.os-share-btn')) { continue; }
      var a = document.createElement('a');
      a.href = '#';
      a.className = 'os-share-btn';
      a.textContent = '📤 Teilen';
      var fb = document.createElement('span');
      fb.className = 'os-share-feedback';
      fb.setAttribute('aria-live', 'polite');
      a.addEventListener('click', function (e) { e.preventDefault(); teilen(); });
      a.appendChild(fb);
      links[i].insertBefore(a, links[i].firstChild);
    }
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }
})();
