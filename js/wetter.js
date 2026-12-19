/* wetter.js – Wetterdaten mit Anbieterwahl nach Land (Ort-Suche Smartphone/Desktop, Notfallblatt).
 *
 * Anbieter:
 *   - USA (CONUS, Alaska, Hawaii, Puerto Rico/USVI): NWS / NOAA über api.weather.gov.
 *     Amtliche Vorhersage, public domain, CORS offen, kein Key. Zwei Schritte:
 *     /points/{lat},{lon} liefert die URLs für Stunden- und Tagesprognose.
 *     Das sind die genauesten Daten für die USA (Raster ~2,5 km, stündlich).
 *   - Schweiz: MeteoSchweiz-Modelle ICON-CH1 (1 km, 33 h) und ICON-CH2 (2 km, 120 h).
 *     Die MeteoSchweiz-Rohdaten (opendata.swiss, STAC/GRIB) sind im Browser nicht
 *     abrufbar (kein CORS), darum laufen die ICON-CH-Modelle über Open-Meteo –
 *     dieselben MeteoSchweiz-Daten, nur mit CORS und JSON.
 *   - Alle anderen Länder: Open-Meteo (best_match).
 *
 * Fällt ein Anbieter aus (Netzfehler, unbekannte Antwort, Rate-Limit), wird
 * automatisch auf Open-Meteo zurückgefallen – die Seite zeigt dann einfach die
 * allgemeine Prognose mit der Quelle «Open-Meteo».
 *
 * API:
 *   Wetter.jetzt(lat, lon, cc)        -> Promise<{quelle, temp, gefuehlt, feuchte, wind, code, mm, max, min}>
 *   Wetter.tage(lat, lon, cc, anzahl) -> Promise<{quelle, tage: [{tag, max, min, mm, p, wind}]}>
 *   Wetter.anbieter(lat, lon, cc)     -> 'nws' | 'meteoschweiz' | 'openmeteo'
 *   Wetter.beschriftung(id)           -> «NWS · NOAA» | «MeteoSwiss» | «Open-Meteo»
 *   cc ist der ISO2-Ländercode aus ort-db.php/Nominatim (optional; fehlt er,
 *   entscheidet die Koordinate über Länderrahmen). */
(function (root) {
  'use strict';

  var NWS = 'https://api.weather.gov';
  var OM = 'https://api.open-meteo.com/v1/forecast';
  var CH_KURZ = 'meteoswiss_icon_ch1';
  var CH_LANG = 'meteoswiss_icon_ch2';

  function imFeld(lat, lon, nord, sued, west, ost) {
    return lat <= nord && lat >= sued && lon >= west && lon <= ost;
  }
  function istCH(lat, lon) { return imFeld(lat, lon, 47.85, 45.75, 5.90, 10.55); }
  function istUS(lat, lon) {
    return imFeld(lat, lon, 49.5, 24.0, -125.0, -66.5)      // Festland
      || imFeld(lat, lon, 72.0, 51.0, -170.0, -129.0)       // Alaska
      || imFeld(lat, lon, 22.5, 18.5, -161.0, -154.0)       // Hawaii
      || imFeld(lat, lon, 18.6, 17.7, -67.4, -64.6);        // Puerto Rico / USVI
  }

  function anbieter(lat, lon, cc) {
    var land = String(cc == null ? '' : cc).trim().toUpperCase();
    if (land === 'CH' || land === 'LI') { return 'meteoschweiz'; }
    if (land === 'US' || land === 'PR' || land === 'VI') { return 'nws'; }
    if (land.length === 2) { return 'openmeteo'; }
    if (!isFinite(lat) || !isFinite(lon)) { return 'openmeteo'; }
    if (istCH(+lat, +lon)) { return 'meteoschweiz'; }
    if (istUS(+lat, +lon)) { return 'nws'; }
    return 'openmeteo';
  }

  function beschriftung(id) {
    if (id === 'nws') { return 'NWS · NOAA'; }
    if (id === 'meteoschweiz') { return 'MeteoSwiss'; }
    return 'Open-Meteo';
  }

  /* null/undefined/'' duerfen NICHT zu 0 werden (+null === 0) – sonst meldet
     eine fehlende Messung «0 °C» statt «kein Wert». */
  function zahl(x) {
    if (x === null || x === undefined || x === '') { return null; }
    return isFinite(+x) ? +x : null;
  }

  /* Gefühlte Temperatur nach der «Australian Apparent Temperature» (Temperatur,
     Luftfeuchte, Wind) – NWS liefert keinen eigenen Wert, die Formel ist für
     Alltagstemperaturen gut brauchbar. */
  function gefuehltAus(temp, rh, windKmh) {
    var t = zahl(temp);
    if (t === null) { return null; }
    var feuchte = zahl(rh);
    var e = (feuchte === null ? 60 : feuchte) / 100 * 6.105 * Math.exp(17.27 * t / (237.7 + t));
    var ws = (zahl(windKmh) === null ? 0 : +windKmh) / 3.6;
    return Math.round((t + 0.33 * e - 0.70 * ws - 4.00) * 10) / 10;
  }

  function mphNachKmh(text) {
    var m = String(text == null ? '' : text).match(/(\d+(?:\.\d+)?)/);
    return m ? Math.round(parseFloat(m[1]) * 1.60934) : null;
  }

  /* NWS liefert statt WMO-Codes einen Kurztext («Partly Cloudy», «Chance
     Rain Showers»). Die Zuordnung ist grob, reicht aber für Symbol und Text. */
  function codeAusText(text) {
    var t = String(text == null ? '' : text).toLowerCase();
    if (/thunder/.test(t)) { return 95; }
    if (/freezing rain|ice pellets|sleet/.test(t)) { return 66; }
    if (/snow|flurr|blizzard/.test(t)) { return /heavy/.test(t) ? 75 : 73; }
    if (/drizzle/.test(t)) { return 51; }
    if (/rain|shower/.test(t)) { return /heavy/.test(t) ? 65 : (/slight|isolated|scattered|chance/.test(t) ? 61 : 63); }
    if (/fog|haze|smoke|dust/.test(t)) { return 45; }
    if (/partly/.test(t)) { return 2; }
    if (/cloudy|overcast/.test(t)) { return 3; }
    if (/mostly clear|mostly sunny/.test(t)) { return 1; }
    if (/clear|sunny|fair/.test(t)) { return 0; }
    return 3;
  }

  function hole(url) {
    return fetch(url, { headers: { Accept: 'application/geo+json, application/json' } }).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.json();
    });
  }

  // ---------- Open-Meteo (Welt + MeteoSchweiz-Modelle) ----------

  function omJetzt(lat, lon, modell) {
    var url = OM + '?latitude=' + (+lat).toFixed(4) + '&longitude=' + (+lon).toFixed(4) +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation' +
      '&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1' +
      (modell ? '&models=' + modell : '');
    return hole(url).then(function (j) {
      if (!j || !j.current) { throw new Error('keine current-Daten'); }
      var c = j.current, d = j.daily || {};
      return {
        temp: zahl(c.temperature_2m),
        gefuehlt: zahl(c.apparent_temperature),
        feuchte: zahl(c.relative_humidity_2m),
        wind: zahl(c.wind_speed_10m),
        code: zahl(c.weather_code),
        mm: zahl(c.precipitation),
        max: d.temperature_2m_max ? zahl(d.temperature_2m_max[0]) : null,
        min: d.temperature_2m_min ? zahl(d.temperature_2m_min[0]) : null
      };
    });
  }

  function omTage(lat, lon, modell, anzahl) {
    var url = OM + '?latitude=' + (+lat).toFixed(4) + '&longitude=' + (+lon).toFixed(4) +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max' +
      '&timezone=auto&forecast_days=' + (anzahl || 3) + (modell ? '&models=' + modell : '');
    return hole(url).then(function (j) {
      var d = (j && j.daily) || {};
      if (!d.time || !d.time.length) { throw new Error('keine Tagesdaten'); }
      return d.time.map(function (tag, i) {
        return {
          tag: tag,
          max: d.temperature_2m_max ? zahl(d.temperature_2m_max[i]) : null,
          min: d.temperature_2m_min ? zahl(d.temperature_2m_min[i]) : null,
          mm: d.precipitation_sum ? zahl(d.precipitation_sum[i]) : null,
          p: d.precipitation_probability_max ? zahl(d.precipitation_probability_max[i]) : null,
          wind: d.wind_speed_10m_max ? zahl(d.wind_speed_10m_max[i]) : null
        };
      });
    });
  }

  // ---------- NWS / NOAA (USA) ----------

  /* Der /points-Aufruf ist bei NWS der Einstieg (er liefert die Raster-URLs).
     Pro Koordinate nur einmal, sonst zwei Anfragen für jede Wetterzeile. */
  var punkteCache = {};

  function nwsPunkte(lat, lon) {
    var schluessel = (+lat).toFixed(4) + ',' + (+lon).toFixed(4);
    if (!punkteCache[schluessel]) {
      punkteCache[schluessel] = hole(NWS + '/points/' + schluessel).then(function (p) {
        var pr = (p && p.properties) || {};
        if (!pr.forecastHourly) { throw new Error('kein forecastHourly'); }
        return pr;
      });
    }
    return punkteCache[schluessel];
  }

  function nwsJetzt(lat, lon) {
    return nwsPunkte(lat, lon).then(function (pr) {
      var stunde = hole(pr.forecastHourly).then(function (j) {
        var perioden = (j && j.properties && j.properties.periods) || [];
        if (!perioden.length) { throw new Error('keine Stundenwerte'); }
        return perioden[0];
      });
      var tage = pr.forecast ? hole(pr.forecast).then(function (j) {
        return (j && j.properties && j.properties.periods) || [];
      }) : Promise.resolve([]);
      return Promise.all([stunde, tage]).then(function (r) {
        var s = r[0], perioden = r[1] || [];
        var wind = mphNachKmh(s.windSpeed);
        var temp = zahl(s.temperature);
        var max = null, min = null;
        if (perioden.length > 1) {
          var a = perioden[0], b = perioden[1];
          if (a.isDaytime) { max = zahl(a.temperature); min = zahl(b.temperature); }
          else { min = zahl(a.temperature); max = zahl(b.temperature); }
        }
        return {
          temp: temp,
          gefuehlt: gefuehltAus(temp, s.relativeHumidity, wind),
          feuchte: zahl(s.relativeHumidity),
          wind: wind,
          code: codeAusText(s.shortForecast),
          mm: null,
          max: max,
          min: min
        };
      });
    });
  }

  function nwsTage(lat, lon, anzahl) {
    return nwsPunkte(lat, lon).then(function (pr) {
      if (!pr.forecast) { throw new Error('kein forecast'); }
      return hole(pr.forecast).then(function (j) {
        var perioden = (j && j.properties && j.properties.periods) || [];
        var tage = [], aktuell = null;
        perioden.forEach(function (p) {
          var tag = String(p.startTime || '').slice(0, 10);
          if (!aktuell || aktuell.tag !== tag) {
            aktuell = { tag: tag, max: null, min: null, mm: null, p: null, wind: null };
            tage.push(aktuell);
          }
          var t = zahl(p.temperature);
          if (p.isDaytime) { if (t !== null) { aktuell.max = t; } }
          else if (t !== null) { aktuell.min = t; }
          var pop = p.probabilityOfPrecipitation ? zahl(p.probabilityOfPrecipitation.value) : null;
          if (pop !== null && (aktuell.p === null || pop > aktuell.p)) { aktuell.p = pop; }
          var wnd = mphNachKmh(p.windSpeed);
          if (wnd !== null && (aktuell.wind === null || wnd > aktuell.wind)) { aktuell.wind = wnd; }
        });
        if (!tage.length) { throw new Error('keine Tageswerte'); }
        return tage.slice(0, anzahl || 3);
      });
    });
  }

  // ---------- Öffentliche API mit Rückfall auf Open-Meteo ----------

  function mitRueckfall(id, eigene, ersatz) {
    return eigene.then(function (d) {
      d.quelle = beschriftung(id);
      d.anbieter = id;
      return d;
    })['catch'](function (fehler) {
      if (id === 'openmeteo' || !ersatz) { throw fehler; }
      return ersatz().then(function (d) {
        d.quelle = beschriftung('openmeteo');
        d.anbieter = 'openmeteo';
        return d;
      });
    });
  }

  function jetzt(lat, lon, cc) {
    var id = anbieter(lat, lon, cc);
    if (id === 'nws') {
      return mitRueckfall(id, nwsJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'meteoschweiz') {
      return mitRueckfall(id, omJetzt(lat, lon, CH_KURZ), function () { return omJetzt(lat, lon, ''); });
    }
    return mitRueckfall('openmeteo', omJetzt(lat, lon, ''), null);
  }

  function tage(lat, lon, cc, anzahl) {
    var id = anbieter(lat, lon, cc);
    var n = anzahl || 3;
    if (id === 'nws') {
      return mitRueckfall(id, nwsTage(lat, lon, n), function () { return omTage(lat, lon, '', n); });
    }
    if (id === 'meteoschweiz') {
      return mitRueckfall(id, omTage(lat, lon, CH_LANG, n), function () { return omTage(lat, lon, '', n); });
    }
    return mitRueckfall('openmeteo', omTage(lat, lon, '', n), null);
  }

  root.Wetter = {
    jetzt: jetzt,
    tage: tage,
    anbieter: anbieter,
    beschriftung: beschriftung,
    gefuehlt: gefuehltAus,
    codeAusText: codeAusText
  };
})(window);
