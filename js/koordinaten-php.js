/* koordinaten-php.js – aus koordinaten/index.php externalisierte Inline-Skripte
   (Konverter-Bedienung, Zaehler-Beacon, Meeres-Animation). CSP-kompatibel (script-src self). */
(function () {
  var el = document.getElementById('q');
  var sel = document.querySelector('select[name=f]');
  var autoclearEl = document.getElementById('autoclear');
  if (!el || !sel) { return; }
  var OKCHARS = '0123456789 ,;./*+-\t\'' + '\u2019\u2018\u201D\u00B4\u00B0"';
  var CFG = {
    wgs84:    { letters: '', max: 0 },
    lv95:     { letters: '', max: 0 },
    lv03:     { letters: '', max: 0 },
    mercator: { letters: '', max: 0 },
    dms:      { letters: 'NSEW', max: 2 },
    utm:      { letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', max: 2 },
    mgrs:     { letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', max: 3 },
    auto:     { letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', max: 3 }
  };
  function clean(v) {
    var cfg = CFG[sel.value] || CFG.auto;
    v = v.toUpperCase();
    var out = '';
    var n = 0;
    for (var i = 0; i < v.length; i++) {
      var c = v.charAt(i);
      if (c >= 'A' && c <= 'Z') {
        if (cfg.letters.indexOf(c) !== -1 && n < cfg.max) { out += c; n++; }
      } else if (OKCHARS.indexOf(c) !== -1) {
        out += c;
      }
    }
    return out;
  }
  el.addEventListener('input', function () {
    var v = clean(el.value);
    if (v !== el.value) { el.value = v; }
  });
  el.addEventListener('focus', function () {
    if (autoclearEl && autoclearEl.checked && el.value !== '') { el.value = ''; }
  });
  if (autoclearEl) {
    try {
      if (localStorage.getItem('konverter-autoclear') === '0') { autoclearEl.checked = false; }
    } catch (e) {}
    autoclearEl.addEventListener('change', function () {
      try { localStorage.setItem('konverter-autoclear', autoclearEl.checked ? '1' : '0'); } catch (e) {}
    });
  }
  var mapToggle = document.getElementById('karte');
  var mapFrame = document.getElementById('osmmap');
  if (mapToggle && mapFrame) {
    var mapSrcSaved = mapFrame.src;
    var karteAn = true;
    try {
      if (localStorage.getItem('konverter-karte') === '0') { karteAn = false; }
    } catch (e) {}
    mapToggle.checked = karteAn;
    if (!karteAn) {
      mapFrame.src = 'about:blank';
      mapFrame.classList.add('hidden');
    }
    mapToggle.addEventListener('change', function () {
      try { localStorage.setItem('konverter-karte', mapToggle.checked ? '1' : '0'); } catch (e) {}
      if (!mapToggle.checked) {
        mapSrcSaved = mapFrame.src;
        mapFrame.src = 'about:blank';
        mapFrame.classList.add('hidden');
      } else {
        if (mapSrcSaved && mapSrcSaved.indexOf('about:blank') !== 0) { mapFrame.src = mapSrcSaved; }
        mapFrame.classList.remove('hidden');
      }
    });
  }
  sel.addEventListener('change', function () {
    var v = clean(el.value);
    if (v !== el.value) { el.value = v; }
  });
})();
  var FONT_SIZES = [90, 100, 115, 130, 150];
  var fontIdx = 1;
  try {
    var savedFont = parseInt(localStorage.getItem('konverter-schrift'), 10);
    if (savedFont >= 0 && savedFont < FONT_SIZES.length) { fontIdx = savedFont; }
  } catch (e) {}
  function applyFont() {
    document.documentElement.style.fontSize = (16 * FONT_SIZES[fontIdx] / 100) + 'px';
    try { localStorage.setItem('konverter-schrift', String(fontIdx)); } catch (e) {}
  }
  applyFont();
  document.getElementById('fontMinus').addEventListener('click', function () {
    if (fontIdx > 0) { fontIdx--; applyFont(); }
  });
  document.getElementById('fontPlus').addEventListener('click', function () {
    if (fontIdx < FONT_SIZES.length - 1) { fontIdx++; applyFont(); }
  });
  document.getElementById('fontReset').addEventListener('click', function () {
    fontIdx = 1; applyFont();
  });

document.querySelectorAll('.chip').forEach(function (b) {
  b.addEventListener('click', function () {
    var el = document.getElementById('q');
    el.value = b.getAttribute('data-q');
    document.querySelector('select[name=f]').value = 'auto';
    el.closest('form').submit();
  });
});
function copyFeedback(btn) {
  var t = btn.textContent;
  btn.textContent = 'Kopiert \u2713';
  setTimeout(function () { btn.textContent = t; }, 1200);
}
var copyAllBtn = document.getElementById('copyAll');
if (copyAllBtn) {
  copyAllBtn.addEventListener('click', function () {
    var lines = [];
    document.querySelectorAll('.results .resrow').forEach(function (r) {
      if (r.querySelector('.links')) { return; }
      var lbl = r.querySelector('.lbl');
      var val = r.querySelector('.val');
      if (lbl && val) { lines.push(lbl.textContent + ': ' + val.textContent); }
    });
    if (navigator.clipboard && lines.length) {
      navigator.clipboard.writeText(lines.join('\n')).then(function () { copyFeedback(copyAllBtn); });
    }
  });
}
var copyLinkBtn = document.getElementById('copyLink');
if (copyLinkBtn) {
  copyLinkBtn.addEventListener('click', function () {
    var qEl = document.getElementById('q');
    var fSel = document.querySelector('select[name=f]');
    var params = new URLSearchParams();
    params.set('q', qEl.value);
    params.set('f', fSel.value);
    var swapEl = document.getElementById('swap');
    if (swapEl && swapEl.checked) { params.set('swap', '1'); }
    var url = location.origin + location.pathname + '?' + params.toString();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () { copyFeedback(copyLinkBtn); });
    }
  });
}
document.querySelectorAll('.copy').forEach(function (b) {
  b.addEventListener('click', function () {
    var v = b.getAttribute('data-v');
    if (navigator.clipboard) {
      navigator.clipboard.writeText(v).then(function () {
        var t = b.textContent;
        b.textContent = 'Kopiert ✓';
        setTimeout(function () { b.textContent = t; }, 1200);
      });
    }
  });
});

(function () {
  try {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') { return; }
    var d = { site: 'koordinaten', tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || ''), lang: (navigator.language || ''), ref: (document.referrer || '') };
    if (navigator.sendBeacon) { var fd = new FormData(); for (var k in d) { fd.append(k, d[k]); } navigator.sendBeacon('counter.php', fd); }
    else { fetch('counter.php', { method: 'POST', keepalive: true, body: new URLSearchParams(d) }).catch(function () {}); }
  } catch (e) {}
})();

// Meeres-Animation (Wellen + Tiere auf den Karten): pro Box eine zufällige Phase,
// damit bei jedem Seitenaufruf nicht alle Boxen synchron laufen.
;
// Meeres-Animation (Wellen + Tiere auf den Karten): pro Box eine zufällige Phase,
// damit bei jedem Seitenaufruf nicht alle Boxen synchron laufen.
(function () {
  function zufallsPhase() {
    try {
      if (!document.querySelectorAll || !Element.prototype.getAnimations) { return; }
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
      var cards = document.querySelectorAll('.card:not(.help)');
      for (var i = 0; i < cards.length; i++) {
        var anims = cards[i].getAnimations({ subtree: true });
        for (var j = 0; j < anims.length; j++) {
          var a = anims[j];
          var t = a.effect && a.effect.getTiming ? a.effect.getTiming() : null;
          var dur = t && t.duration;
          if (dur && isFinite(dur) && dur > 0) { a.currentTime = Math.random() * dur; }
        }
      }
    } catch (e) {}
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', zufallsPhase); }
  else { zufallsPhase(); }
})();
