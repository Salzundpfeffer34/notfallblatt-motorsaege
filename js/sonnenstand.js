/* js/sonnenstand.js – Sonnenhoehe ueber dem Horizont und Ortsstunde, ohne Formatierung.
   Wird von js/ort-suche-page.js (Illustration oben rechts: Tag oder Nacht) benutzt.

   WARUM DIESE DATEI: Der Stundenwert darf NICHT aus Intl.DateTimeFormat kommen.
   new Intl.DateTimeFormat('de-CH', { timeZone: tz, hour: 'numeric', hour12: false })
   .format(d) liefert auf allen gaengigen Plattformen "06 Uhr" - mit Einheit. Daraus
   wird mit +"06 Uhr" NaN, und NaN >= 6 ist false: die Illustration zeigte deshalb
   IMMER "Nacht". Die Ortsstunde wird hier stattdessen gerechnet (UTC-Zeit plus
   Zonen-Offset aus 'longOffset'), die Tag/Nacht-Frage aus der echten Sonnenhoehe
   (NOAA-Naeherung, dieselbe Rechnung wie in js/ort-suche-desktop.js).

   Schwellen: -0.833° ist der Sonnenmittelpunkt bei Beruecksichtigung von Refraktion
   und Sonnenradius (Standard fuer Sonnenauf-/untergang).

   Kein Modul-System: haengt sich als window.Sonnenstand an. */
(function (root) {
  'use strict';

  var RAD = Math.PI / 180;
  var SCHWELLE = -0.833;

  /* Sonnenhoehe in Grad ueber dem Horizont (NOAA-Naeherung, gut auf ~0.02° fuer
     Daten in unserer Zeit - mehr braucht die Illustration nicht). */
  function hoehe(lat, lon, ms) {
    var n = ms / 86400000 + 2440587.5 - 2451545.0;
    var L = (280.460 + 0.9856474 * n) % 360;
    var g = (357.528 + 0.9856003 * n) % 360;
    var lam = L + 1.915 * Math.sin(g * RAD) + 0.020 * Math.sin(2 * g * RAD);
    var eps = 23.439 - 0.0000004 * n;
    var ra = Math.atan2(Math.cos(eps * RAD) * Math.sin(lam * RAD), Math.cos(lam * RAD)) / RAD;
    var dec = Math.asin(Math.sin(eps * RAD) * Math.sin(lam * RAD)) / RAD;
    var gmst = ((18.697374558 + 24.06570982441908 * n) % 24 + 24) % 24;
    var ha = (((gmst * 15 + lon) % 360) - ra + 540) % 360 - 180;
    return Math.asin(Math.sin(lat * RAD) * Math.sin(dec * RAD) +
      Math.cos(lat * RAD) * Math.cos(dec * RAD) * Math.cos(ha * RAD)) / RAD;
  }

  /* Zonen-Offset in Minuten zu UTC (z. B. -420 fuer America/Denver im Winter).
     null, wenn die Zeitzone unbekannt ist oder der Browser 'longOffset' nicht kann. */
  function offsetMin(tz, ms) {
    if (!tz) { return null; }
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
        .formatToParts(new Date(ms));
      var z = parts.filter(function (x) { return x.type === 'timeZoneName'; })[0];
      var m = z ? /GMT([+-])(\d{2}):(\d{2})/.exec(z.value) : null;
      if (!m) { return null; }
      return (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
    } catch (e) { return null; }
  }

  /* Ortsstunde als Dezimalzahl 0..24 (13.75 = 13:45). Ohne brauchbare Zeitzone gilt
     UTC - nie NaN, damit Vergleiche immer eine Zahl sehen. */
  function stunde(tz, ms) {
    var off = offsetMin(tz, ms);
    var d = new Date(ms + (off == null ? 0 : off * 60000));
    return d.getUTCHours() + d.getUTCMinutes() / 60;
  }

  /* Ist die Sonne am Ort ueber dem Horizont? */
  function tag(lat, lon, ms) {
    return hoehe(lat, lon, ms) > SCHWELLE;
  }

  root.Sonnenstand = { hoehe: hoehe, stunde: stunde, tag: tag, offsetMin: offsetMin, SCHWELLE: SCHWELLE };
}(typeof window !== 'undefined' ? window : this));
