(function () {
  'use strict';

  const SPRACHE_KEY = 'notfallblatt.sprache';
  /* 'en' ist neu und bisher nur fuer die beiden Ort-Suche-Seiten gefuellt
     (js/texte-en.js); fehlende Keys fallen auf Deutsch zurueck. */
  const SPRACHEN = ['de', 'fr', 'it', 'es', 'pt', 'en'];

  function texteFuer(lang) {
    const eintrag = window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang];
    return eintrag && eintrag.texte ? eintrag.texte : {};
  }

  function gefahrenFuer(lang) {
    const eintrag = window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang];
    return eintrag && eintrag.gefahren ? eintrag.gefahren : [];
  }

  let sprache = 'de';
  try {
    const gespeichert = localStorage.getItem(SPRACHE_KEY);
    if (gespeichert && SPRACHEN.indexOf(gespeichert) !== -1) sprache = gespeichert;
  } catch (e) { /* localStorage nicht verfuegbar */ }

  function t(key) {
    const dict = texteFuer(sprache);
    if (dict[key] !== undefined) return dict[key];
    const de = texteFuer('de');
    return de[key] !== undefined ? de[key] : key;
  }

  function gefahrenListe() {
    const liste = gefahrenFuer(sprache);
    return liste.length ? liste.slice() : gefahrenFuer('de').slice();
  }

  function i18nAnwenden() {
    document.documentElement.lang = sprache;
    document.title = t(document.documentElement.getAttribute('data-i18n-title') || 'titel');
    const knotsen = document.querySelectorAll('[data-i18n]');
    for (let i = 0; i < knotsen.length; i++) {
      knotsen[i].textContent = t(knotsen[i].getAttribute('data-i18n'));
    }
    const htmlKnoten = document.querySelectorAll('[data-i18n-html]');
    for (let i = 0; i < htmlKnoten.length; i++) {
      htmlKnoten[i].innerHTML = t(htmlKnoten[i].getAttribute('data-i18n-html'));
    }
    const platzhalter = document.querySelectorAll('[data-i18n-ph]');
    for (let i = 0; i < platzhalter.length; i++) {
      platzhalter[i].setAttribute('placeholder', t(platzhalter[i].getAttribute('data-i18n-ph')));
    }
    const ariaKnoten = document.querySelectorAll('[data-i18n-aria]');
    for (let i = 0; i < ariaKnoten.length; i++) {
      ariaKnoten[i].setAttribute('aria-label', t(ariaKnoten[i].getAttribute('data-i18n-aria')));
    }
    const titelKnoten = document.querySelectorAll('[data-i18n-title]');
    for (let i = 0; i < titelKnoten.length; i++) {
      if (titelKnoten[i] === document.documentElement) continue;
      titelKnoten[i].setAttribute('title', t(titelKnoten[i].getAttribute('data-i18n-title')));
    }
    const altKnoten = document.querySelectorAll('[data-i18n-alt]');
    for (let i = 0; i < altKnoten.length; i++) {
      altKnoten[i].setAttribute('alt', t(altKnoten[i].getAttribute('data-i18n-alt')));
    }
  }

  /* texte-<lang>.js wird erst bei Bedarf nachgeladen (nur texte-de.js ist statisch eingebunden) */
  function ladeTexte(lang, cb) {
    if (window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang]) { cb(true); return; }
    try {
      const sc = document.createElement('script');
      sc.src = 'js/texte-' + lang + '.js';
      sc.onload = () => cb(!!(window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang]));
      sc.onerror = () => cb(false);
      document.head.appendChild(sc);
    } catch (e) { cb(false); }
  }

  function spracheAnwendenUndMelden(neu, speichern) {
    if (SPRACHEN.indexOf(neu) === -1 || neu === sprache) return;
    ladeTexte(neu, function () {
      sprache = neu;
      if (speichern) { try { localStorage.setItem(SPRACHE_KEY, sprache); } catch (e) { /* ignorieren */ } }
      const select = document.getElementById('spracheSelect');
      if (select) select.value = sprache;
      i18nAnwenden();
      document.dispatchEvent(new CustomEvent('spracheGeaendert', { detail: { sprache: sprache } }));
    });
  }

  function setzeSprache(neu) {
    spracheAnwendenUndMelden(neu, true);
  }

  /* Live-Sync zwischen offenen Tabs: storage-Event feuert nur in den ANDEREN Tabs */
  window.addEventListener('storage', function (e) {
    if (e.key === SPRACHE_KEY && e.newValue) spracheAnwendenUndMelden(e.newValue, false);
  });

  function i18nInit() {
    const select = document.getElementById('spracheSelect');
    if (select) {
      select.value = sprache;
      select.addEventListener('change', function () { setzeSprache(select.value); });
    }
    i18nAnwenden();
    document.dispatchEvent(new CustomEvent('spracheGeaendert', { detail: { sprache: sprache } }));
    if (sprache !== 'de') { ladeTexte(sprache, function () { i18nAnwenden(); document.dispatchEvent(new CustomEvent('spracheGeaendert', { detail: { sprache: sprache } })); }); }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', i18nInit);
  } else {
    i18nInit();
  }

  window.Polylingo = { t: t, gefahrenListe: gefahrenListe, i18nAnwenden: i18nAnwenden, setzeSprache: setzeSprache, sprache: function () { return sprache; } };
})();
