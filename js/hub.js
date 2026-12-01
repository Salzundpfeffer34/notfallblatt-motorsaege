/* index.html (Hub/Übersicht): Suche filtert die Kacheln, "Zuletzt geöffnet" via localStorage.
   i18n läuft über js/polylingo.js (gleiche texte-*.js wie das Notfallblatt); der Titel wird hier
   auf hubTitel überschrieben, damit der Hub nicht den Formular-Titel übernimmt. */
(function () {
  'use strict';
  var ZULETZT_KEY = 'hub.zuletzt';
  var MAX = 5;

  function t(k) { return window.Polylingo ? window.Polylingo.t(k) : k; }
  function setTitle() { document.title = t('hubTitel'); }

  function initSuche() {
    var inp = document.getElementById('hubSuche');
    var leer = document.getElementById('hubLeer');
    if (!inp) { return; }
    inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      var cards = document.querySelectorAll('.hub-card');
      var total = 0;
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        var hay = (c.textContent + ' ' + (c.getAttribute('data-kw') || '')).toLowerCase();
        var show = !q || hay.indexOf(q) >= 0;
        c.classList.toggle('hidden', !show);
        if (show) { total++; }
      }
      var secs = document.querySelectorAll('section.hub-sec');
      for (var g = 0; g < secs.length; g++) {
        if (!secs[g].querySelector('.hub-grid')) { continue; }
        var vis = secs[g].querySelectorAll('.hub-card:not(.hidden)').length;
        secs[g].classList.toggle('hidden', vis === 0);
      }
      if (leer) { leer.classList.toggle('hidden', total > 0); }
    });
  }

  function istErlaubterHref(h) {
    return typeof h === 'string' && /^[a-z0-9][a-z0-9\/._-]*$/i.test(h) && h.indexOf('..') < 0;
  }
  function ladeZuletzt() {
    try {
      var a = JSON.parse(localStorage.getItem(ZULETZT_KEY) || '[]');
      if (!Array.isArray(a)) { return []; }
      return a.filter(istErlaubterHref);
    } catch (e) { return []; }
  }
  function merke(href) {
    if (!istErlaubterHref(href)) { return; }
    try {
      var arr = ladeZuletzt().filter(function (x) { return x !== href; });
      arr.unshift(href);
      localStorage.setItem(ZULETZT_KEY, JSON.stringify(arr.slice(0, MAX)));
    } catch (e) { /* localStorage nicht verfügbar */ }
  }
  function labelFuer(href) {
    var c = document.querySelector('.hub-card[href="' + href + '"]');
    if (c) { var ct = c.querySelector('.hub-ct'); if (ct && ct.textContent) { return ct.textContent; } }
    return href;
  }
  function renderZuletzt() {
    var wrap = document.getElementById('hubZuletztWrap');
    var box = document.getElementById('hubZuletzt');
    if (!wrap || !box) { return; }
    var arr = ladeZuletzt();
    box.innerHTML = '';
    if (!arr.length) { wrap.classList.add('hidden'); return; }
    wrap.classList.remove('hidden');
    for (var i = 0; i < arr.length; i++) {
      (function (href) {
        var a = document.createElement('a');
        a.className = 'hub-chip';
        a.href = href;
        a.textContent = labelFuer(href);
        a.addEventListener('click', function () { merke(href); });
        box.appendChild(a);
      })(arr[i]);
    }
  }
  function initKlicks() {
    var els = document.querySelectorAll('.hub-card, .hub-cta');
    for (var i = 0; i < els.length; i++) {
      els[i].addEventListener('click', function () { merke(this.getAttribute('href')); });
    }
  }
  var MASC_KEYS = ['hubMascQ1', 'hubMascQ2', 'hubMascQ3', 'hubMascQ4'];
  var FOTO_KEYS = ['hubFotoQ1', 'hubFotoQ2', 'hubFotoQ3', 'hubFotoQ4'];
  function initMasc() {
    var row = document.getElementById('hubMascRow');
    var bubble = document.getElementById('hubMascSpruch');
    if (!row || !bubble) { return; }
    var items = [
      { el: document.getElementById('hubMasc'), keys: MASC_KEYS, aria: 'hubMascAria' },
      { el: document.getElementById('hubMasc2'), keys: FOTO_KEYS, aria: 'hubFotoAria' }
    ];
    for (var i = 0; i < items.length; i++) {
      (function (it) {
        if (!it.el) { return; }
        it.el.setAttribute('aria-label', t(it.aria));
        function sprich() {
          var keys = it.keys.filter(function (k) { return t(k) !== k; });
          var pool = keys.length ? keys : it.keys;
          bubble.textContent = t(pool[Math.floor(Math.random() * pool.length)]);
          row.classList.remove('wackel');
          it.el.classList.remove('wackel');
          void it.el.offsetWidth;
          row.classList.add('wackel');
          it.el.classList.add('wackel');
        }
        it.el.addEventListener('click', sprich);
        it.el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sprich(); }
        });
      })(items[i]);
    }
    document.addEventListener('spracheGeaendert', function () {
      for (var j = 0; j < items.length; j++) {
        if (items[j].el) { items[j].el.setAttribute('aria-label', t(items[j].aria)); }
      }
    });
  }
  function init() {
    setTitle();
    initMasc();
    initSuche();
    initKlicks();
    renderZuletzt();
    document.addEventListener('spracheGeaendert', function () { setTitle(); renderZuletzt(); });
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }
})();
