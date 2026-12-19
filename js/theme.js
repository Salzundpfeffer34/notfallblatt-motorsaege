/* theme.js – Dark Mode mit drei Zustaenden: dunkel, hell, System.
   Der Besucher schaltet mit dem Knopf in der Navi durch:
     dunkel -> hell -> System -> dunkel ...
   Gespeichert wird die Wahl in localStorage ('notfallblatt-theme' = 'dark' | 'light';
   kein Eintrag heisst «dem System folgen»). Auf <html> steht danach IMMER
   data-theme="dark" oder data-theme="light" – die Dark-Regeln in den CSS-Dateien
   haengen an :root[data-theme="dark"], nicht mehr an @media (prefers-color-scheme).
   Nur so laesst sich der Dark Mode auch auf einem hellen System einschalten.

   Wird OHNE defer im <head> geladen, damit das Umschalten nicht aufblitzt. */

/* --- Reine Rechenfunktionen (kein DOM): tests/run-tests.js fuehrt sie aus --- */

/* Gespeicherten Wert auf die drei Zustaende bringen: 'dark' | 'light' | '' (= System) */
function themeZustand(gespeichert) {
  return (gespeichert === 'dark' || gespeichert === 'light') ? gespeichert : '';
}

/* Was am Ende auf <html> steht: gespeicherte Wahl, sonst die Systemeinstellung. */
function themeAufloesen(gespeichert, systemDunkel) {
  var z = themeZustand(gespeichert);
  if (z) { return z; }
  return systemDunkel ? 'dark' : 'light';
}

/* Naechster Zustand beim Klick: dunkel -> hell -> System -> dunkel */
function themeNaechster(gespeichert) {
  var z = themeZustand(gespeichert);
  if (z === 'dark') { return 'light'; }
  if (z === 'light') { return ''; }
  return 'dark';
}

(function () {
  'use strict';
  var KEY = 'notfallblatt-theme';
  var root = document.documentElement;

  function gelesen() {
    try { return themeZustand(window.localStorage.getItem(KEY)); } catch (e) { return ''; }
  }
  function geschrieben(v) {
    try {
      if (v === 'dark' || v === 'light') { window.localStorage.setItem(KEY, v); }
      else { window.localStorage.removeItem(KEY); }
    } catch (e) { /* localStorage gesperrt: Wahl gilt nur fuer diese Seite */ }
  }
  function systemDunkel() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }

  /* Setzt data-theme auf <html>. Wird bei jedem Start, bei jeder Wahl und bei
     einem Systemwechsel aufgerufen (letzteres nur wirksam, wenn keine Wahl vorliegt). */
  function anwenden() {
    root.setAttribute('data-theme', themeAufloesen(gelesen(), systemDunkel()));
  }

  function knoepfe() {
    var out = [];
    var all = document.querySelectorAll('[data-theme-schalter]');
    for (var i = 0; i < all.length; i++) { out.push(all[i]); }
    return out;
  }

  /* Beschriftung sagt, was der naechste Klick bringt - so braucht man keine Legende. */
  function knopfText(zustand) {
    if (zustand === 'dark') { return { zeichen: '\uD83C\uDF19', text: 'Dark Mode: an (fest) – weiter zu hell' }; }
    if (zustand === 'light') { return { zeichen: '\u2600\uFE0F', text: 'Dark Mode: aus (fest) – weiter zu System' }; }
    return { zeichen: '\uD83C\uDF17', text: 'Dark Mode: folgt dem System – weiter zu dunkel' };
  }

  function aktualisieren() {
    var zustand = gelesen();
    var dunkel = root.getAttribute('data-theme') === 'dark';
    var t = knopfText(zustand);
    var bs = knoepfe();
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      /* Der Schalter ist IMMER sichtbar: sonst kommt man auf einem hellen System
         nicht in den Dark Mode. */
      b.hidden = false;
      b.removeAttribute('hidden');
      b.setAttribute('aria-pressed', dunkel ? 'true' : 'false');
      b.setAttribute('aria-label', t.text);
      b.setAttribute('title', t.text);
      b.textContent = t.zeichen;
    }
  }

  function setzen(v) {
    geschrieben(v);
    anwenden();
    aktualisieren();
  }
  function umschalten() { setzen(themeNaechster(gelesen())); }

  /* Sofort anwenden – noch vor dem ersten Aufbau der Seite */
  anwenden();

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
      var beiWechsel = function () { anwenden(); aktualisieren(); };
      if (mq.addEventListener) { mq.addEventListener('change', beiWechsel); }
      else if (mq.addListener) { mq.addListener(beiWechsel); }
    }
  } catch (e) { /* kein matchMedia */ }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', aktualisieren);
  } else {
    aktualisieren();
  }
  window.addEventListener('load', aktualisieren);

  window.Theme = {
    setzen: setzen,
    umschalten: umschalten,
    aktualisieren: aktualisieren,
    zustand: gelesen,
    naechster: function () { return themeNaechster(gelesen()); }
  };
})();
