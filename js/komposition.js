/* komposition.html – interaktive Kadrage-Demo.
   Das Demo-Foto (1184x896) liegt auf 128 % der Rahmenbreite (Rahmen 3:2) unter einem
   Raster und laesst sich mit zwei Reglern verschieben. Der gelbe Kreis markiert das
   Auge des Hundes bei 55 % / 60 % im Bild – verschiebt man das Bild, wandert der Kreis
   relativ zum festen Raster. So wird sichtbar, was <<Motiv auf den Drittel-Punkt>> heisst.
   Extern wegen CSP (script-src 'self'). */
function kcT(key, vars) {
  var w = (typeof window !== 'undefined') ? window : {};
  var s;
  if (w.Polylingo && w.Polylingo.t) { s = w.Polylingo.t(key); }
  else { var d = w.NOTFALL_TEXTE && w.NOTFALL_TEXTE.de && w.NOTFALL_TEXTE.de.texte; s = (d && d[key] !== undefined) ? d[key] : key; }
  if (vars) { for (var v in vars) { s = s.split('{' + v + '}').join(String(vars[v])); } }
  return s;
}

/* Rahmen 3:2 (Hoehe = Breite / 1.5). Bild auf 128 % der Rahmenbreite skaliert:
   waagerechter Spielraum 28 %, senkrecht 128 % * 896/1184 = 96.86 % der Rahmenbreite
   = 145.30 % der Rahmenhoehe, also 45.30 % Spielraum. */
var KC_BILD_BREITE = 1.28;
var KC_BILD_HOEHE = 1.28 * 896 / 1184;
var KC_UEBER_X = KC_BILD_BREITE - 1;
var KC_UEBER_Y = KC_BILD_HOEHE * 1.5 - 1;
var KC_PUNKT_X = 0.55;
var KC_PUNKT_Y = 0.60;
var KC_GOLD = 100 / ((1 + Math.sqrt(5)) / 2);
var KC_TOLERANZ = 3;
var KC_MITTE_TOLERANZ = 4;

/* Lage des markierten Augenpunkts im Rahmen (Prozent), panX/panY in Prozent. */
function kcPunktLage(panX, panY) {
  return {
    x: (KC_PUNKT_X * KC_BILD_BREITE - KC_UEBER_X * (panX / 100)) * 100,
    y: (KC_PUNKT_Y * KC_BILD_HOEHE * 1.5 - KC_UEBER_Y * (panY / 100)) * 100
  };
}

/* Reglerwerte, die den Punkt genau auf eine Zielstelle legen (Prozent). */
function kcPanFuerZiel(zielX, zielY) {
  return {
    x: 100 * (KC_PUNKT_X * KC_BILD_BREITE - zielX / 100) / KC_UEBER_X,
    y: 100 * (KC_PUNKT_Y * KC_BILD_HOEHE * 1.5 - zielY / 100) / KC_UEBER_Y
  };
}

function kcRasterLinien(modus) {
  if (modus === 'gold') { return [100 - KC_GOLD, KC_GOLD]; }
  if (modus === 'drittel') { return [100 / 3, 200 / 3]; }
  return [];
}

function kcTreffer(lage, modus, toleranz) {
  var linien = kcRasterLinien(modus);
  var tol = (toleranz === undefined) ? KC_TOLERANZ : toleranz;
  if (!linien.length) { return false; }
  for (var i = 0; i < linien.length; i++) {
    for (var j = 0; j < linien.length; j++) {
      if (Math.abs(lage.x - linien[i]) <= tol && Math.abs(lage.y - linien[j]) <= tol) { return true; }
    }
  }
  return false;
}

function kcStatusKey(lage, modus) {
  if (modus === 'aus') { return 'kcOhne'; }
  if (Math.abs(lage.x - 50) <= KC_MITTE_TOLERANZ && Math.abs(lage.y - 50) <= KC_MITTE_TOLERANZ) { return 'kcMitte'; }
  if (kcTreffer(lage, modus)) { return 'kcTreffer'; }
  return 'kcFrei';
}

if (typeof document !== 'undefined') {
  (function () {
    'use strict';

    function $(id) { return document.getElementById(id); }
    function runden(x) { return Math.round(x); }

    function modus() {
      var r = document.querySelector('input[name="kcRaster"]:checked');
      return r ? r.value : 'drittel';
    }

    function setzeRegler(ziel) {
      $('kcPanX').value = String(runden(ziel.x));
      $('kcPanY').value = String(runden(ziel.y));
      anwenden();
    }

    function anwenden() {
      var px = parseFloat($('kcPanX').value);
      var py = parseFloat($('kcPanY').value);
      var bild = $('kcBild');
      bild.style.setProperty('--panx', String(px));
      bild.style.setProperty('--pany', String(py));
      var lage = kcPunktLage(px, py);
      var m = modus();
      var schluessel = kcStatusKey(lage, m);
      var status = $('kcStatus');
      status.textContent = kcT('kcIst', { x: runden(lage.x), y: runden(lage.y) }) + ' · ' + kcT(schluessel);
      status.className = 'kc-status ' + (schluessel === 'kcTreffer' ? 'ok' : (schluessel === 'kcMitte' ? 'mid' : ''));
      $('kcPanX').setAttribute('aria-valuetext', runden(lage.x) + ' %');
      $('kcPanY').setAttribute('aria-valuetext', runden(lage.y) + ' %');
    }

    function init() {
      if (!$('kcBild') || !$('kcPanX')) { return; }
      $('kcPanX').addEventListener('input', anwenden);
      $('kcPanY').addEventListener('input', anwenden);
      Array.prototype.forEach.call(document.querySelectorAll('input[name="kcRaster"]'), function (r) {
        r.addEventListener('change', anwenden);
      });
      $('kcMitte').addEventListener('click', function () { setzeRegler(kcPanFuerZiel(50, 50)); });
      $('kcDrittel').addEventListener('click', function () {
        var linien = kcRasterLinien('drittel');
        setzeRegler(kcPanFuerZiel(linien[1], linien[1]));
      });
      document.addEventListener('spracheGeaendert', anwenden);
      anwenden();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  })();
}
