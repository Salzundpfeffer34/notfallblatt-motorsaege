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
 *   - Island: Veðurstofa Íslands (vedur.is), xmlweather.vedur.is. Die Prognose gibt
 *     es nur pro Station (kein Koordinaten-Endpunkt, kein JSON, kein Key); von den
 *     346 aktiven Messstationen haben nur die acht Synop-Stationen eine Prognose.
 *     Es wird die nächste dieser Stationen genommen (10 Tage, stündlich).
 *   - Schweden (SMHI) und Finnland (FMI): über den eigenen Proxy wetter-proxy.php,
 *     weil diese Dienste keinen CORS-Header schicken (FMI verlangt zusätzlich einen
 *     kostenlosen API-Key, der serverseitig in geschuetzt/wetter-zugang.local.php steht).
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

  function istIS(lat, lon) { return imFeld(lat, lon, 67.6, 62.5, -25.6, -12.4); }
  /* Schweden/Finnland: SMHI bzw. FMI haben keinen CORS-Header, darum laufen sie
     ueber den eigenen Server (wetter-proxy.php). Die Rahmen sind grob – was
     daneben liegt, holt Open-Meteo. */
  function istSE(lat, lon) { return imFeld(lat, lon, 69.1, 55.3, 11.0, 24.2); }
  function istFI(lat, lon) { return imFeld(lat, lon, 70.1, 59.7, 19.5, 31.6); }

  function anbieter(lat, lon, cc) {
    var land = String(cc == null ? '' : cc).trim().toUpperCase();
    if (land === 'CH' || land === 'LI') { return 'meteoschweiz'; }
    if (land === 'US' || land === 'PR' || land === 'VI') { return 'nws'; }
    if (land === 'IS') { return 'vedur'; }
    if (land === 'SE') { return 'smhi'; }
    if (land === 'FI') { return 'fmi'; }
    if (land.length === 2) { return 'openmeteo'; }
    if (!isFinite(lat) || !isFinite(lon)) { return 'openmeteo'; }
    if (istCH(+lat, +lon)) { return 'meteoschweiz'; }
    if (istIS(+lat, +lon)) { return 'vedur'; }
    if (istSE(+lat, +lon)) { return 'smhi'; }
    if (istFI(+lat, +lon)) { return 'fmi'; }
    if (istUS(+lat, +lon)) { return 'nws'; }
    return 'openmeteo';
  }

  function beschriftung(id) {
    if (id === 'nws') { return 'NWS · NOAA'; }
    if (id === 'meteoschweiz') { return 'MeteoSwiss'; }
    if (id === 'vedur') { return 'Veðurstofa Íslands'; }
    if (id === 'smhi') { return 'SMHI'; }
    if (id === 'fmi') { return 'Ilmatieteen laitos'; }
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
    if (/shower/.test(t)) { return /heavy/.test(t) ? 82 : 80; }
    if (/rain/.test(t)) { return /heavy/.test(t) ? 65 : (/slight|light|isolated|scattered|chance/.test(t) ? 61 : 63); }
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

  // ---------- Veðurstofa Íslands (vedur.is) ----------

  /* vedur.is kennt keinen Koordinaten-Endpunkt: die Vorhersage hängt an Stationen
     (xmlweather.vedur.is mit `ids=<station>`). Von den 346 aktiven Messstationen
     liefern nur die acht Synop-Stationen (Typ «sk») eine Prognose – darum steht die
     Liste hier fest (Stand: api.vedur.is/weather/stations, ending=null und type=sk;
     aktualisieren mit `node tools/vedur-stationen.js`). Probiert wird die nächste
     Station, dann die zweit- und drittnächste – eine kann gerade keine Prognose
     haben (valid=0). Die Prognose läuft 10 Tage, zuerst stündlich, dann 3-stündlich.
     Geliefert werden nur Temperatur, Wind (m/s), Windrichtung und ein Kurztext –
     Luftfeuchte und Regenmenge fehlen, dort steht «–». */
  var VEDUR_STATIONEN = [
    { id: 1, name: 'Reykjavík', lat: 64.1289, lon: -21.9082 },
    { id: 178, name: 'Stykkishólmur', lat: 65.0740, lon: -22.7339 },
    { id: 293, name: 'Litla-Ávík', lat: 66.0212, lon: -21.4248 },
    { id: 400, name: 'Sauðanesviti', lat: 66.1852, lon: -18.9534 },
    { id: 495, name: 'Grímsstaðir', lat: 65.6423, lon: -16.1208 },
    { id: 620, name: 'Dalatangi', lat: 65.2682, lon: -13.5759 },
    { id: 802, name: 'Vatnsskarðshólar', lat: 63.4236, lon: -19.1830 },
    { id: 990, name: 'Keflavíkurflugvöllur', lat: 63.9802, lon: -22.5953 }
  ];

  function kmAbstand(lat1, lon1, lat2, lon2) {
    var R = 6371, p = Math.PI / 180;
    var dLat = (lat2 - lat1) * p, dLon = (lon2 - lon1) * p;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  /* Feld aus einem XML-Schnipsel. Bewusst Regex statt DOMParser: das XML von
     xmlweather.vedur.is ist maschinell erzeugt und flach, und so laesst sich das
     Parsen auch in node (tests/run-tests.js) ohne DOM ausfuehren. */
  function vedurFeld(text, tag) {
    var m = String(text || '').match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
    return m ? m[1].trim() : '';
  }

  function tagesGruppen(stunden) {
    var tage = [], aktuell = null;
    for (var i = 0; i < stunden.length; i++) {
      var s = stunden[i];
      var tag = new Date(s.t).toISOString().slice(0, 10);
      if (!aktuell || aktuell.tag !== tag) {
        aktuell = { tag: tag, max: null, min: null, mm: null, p: null, wind: null };
        tage.push(aktuell);
      }
      if (s.temp !== null) {
        aktuell.max = aktuell.max === null ? s.temp : Math.max(aktuell.max, s.temp);
        aktuell.min = aktuell.min === null ? s.temp : Math.min(aktuell.min, s.temp);
      }
      if (s.wind !== null) {
        aktuell.wind = aktuell.wind === null ? s.wind : Math.max(aktuell.wind, s.wind);
      }
    }
    return tage;
  }

  /* XML der Station -> { id, name, stunden: [{ t, temp, wind, richtung, text }] }.
     Die Zeiten von vedur.is sind UTC («2026-12-19 07:00:00»), Island hat ganzjährig UTC. */
  function vedurStunden(xml) {
    var quelle = String(xml || '');
    var st = quelle.match(/<station\b[^>]*valid="1"[^>]*>([\s\S]*?)<\/station>/);
    if (!st) { throw new Error('keine Prognose'); }
    var innen = st[1];
    var idTreffer = quelle.match(/<station\b[^>]*\bid="(\d+)"/);
    var stunden = [];
    var muster = /<forecast>([\s\S]*?)<\/forecast>/g;
    var treffer;
    while ((treffer = muster.exec(innen)) !== null) {
      var block = treffer[1];
      var ms = Date.parse(vedurFeld(block, 'ftime').replace(' ', 'T') + 'Z');
      var temp = zahl(vedurFeld(block, 'T'));
      var windMs = zahl(vedurFeld(block, 'F'));
      if (!isFinite(ms) || temp === null) { continue; }
      stunden.push({
        t: ms,
        temp: temp,
        wind: windMs === null ? null : Math.round(windMs * 3.6),
        richtung: vedurFeld(block, 'D'),
        text: vedurFeld(block, 'W')
      });
    }
    if (!stunden.length) { throw new Error('keine Stundenwerte'); }
    return { id: idTreffer ? idTreffer[1] : '', name: vedurFeld(innen, 'name'), stunden: stunden };
  }

  function vedurJetzt(daten) {
    var s = daten.stunden, jetztMs = Date.now(), i = 0;
    while (i < s.length - 1 && s[i + 1].t <= jetztMs) { i++; }
    var a = s[i];
    var heute = tagesGruppen(s)[0] || { max: null, min: null };
    return {
      temp: a.temp,
      gefuehlt: gefuehltAus(a.temp, 70, a.wind),
      feuchte: null,
      wind: a.wind,
      code: codeAusText(a.text),
      mm: null,
      max: heute.max,
      min: heute.min,
      windRichtung: a.richtung,
      station: { id: +daten.id, name: daten.name }
    };
  }

  function vedurTage(daten, anzahl) {
    return tagesGruppen(daten.stunden).slice(0, anzahl || 3);
  }

  function vedurXml(id) {
    return fetch('https://xmlweather.vedur.is/?op_w=xml&type=forec&lang=en&view=xml&ids=' + id,
      { headers: { Accept: 'text/xml, application/xml' } }).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.text();
    });
  }

  var vedurCache = {};

  function vedurLaden(lat, lon, verarbeitung) {
    var kandidaten = VEDUR_STATIONEN.map(function (st) {
      return { st: st, d: kmAbstand(+lat, +lon, st.lat, st.lon) };
    }).sort(function (a, b) { return a.d - b.d; });
    if (!kandidaten.length || kandidaten[0].d > 250) {
      return Promise.reject(new Error('keine Station in Reichweite'));
    }
    var naechste = 0;
    function versuch() {
      if (naechste >= kandidaten.length) { return Promise.reject(new Error('keine Prognose')); }
      var k = kandidaten[naechste++];
      var schluessel = 'v' + k.st.id;
      var eintrag = vedurCache[schluessel];
      if (!eintrag || eintrag.zeit < Date.now() - 600000) {
        eintrag = { zeit: Date.now(), p: vedurXml(k.st.id).then(vedurStunden) };
        eintrag.p['catch'](function () { if (vedurCache[schluessel] === eintrag) { delete vedurCache[schluessel]; } });
        vedurCache[schluessel] = eintrag;
      }
      return eintrag.p.then(function (daten) {
        var r = verarbeitung(daten);
        r.distKm = Math.round(k.d);
        r.stationName = daten.name || k.st.name;
        return r;
      })['catch'](function () { return versuch(); });
    }
    return versuch();
  }

  // ---------- eigener Proxy für Dienste ohne CORS / mit Key ----------

  /* SMHI (Schweden) und FMI (Finnland) schicken keinen CORS-Header, FMI verlangt
     zusaetzlich einen API-Key. Beide laufen darum ueber wetter-proxy.php auf dem
     eigenen Server (gleiche Domain, darum kein CORS noetig). Auf GitHub Pages
     fehlt die Datei – dann schlaegt der Aufruf fehl und es greift automatisch
     der Rueckfall auf Open-Meteo. */
  var PROXY = 'wetter-proxy.php';
  var proxyCache = {};

  function proxyLaden(lat, lon, anbieter, tage) {
    var schluessel = anbieter + '|' + (+lat).toFixed(3) + '|' + (+lon).toFixed(3) + '|' + (tage || 1);
    var eintrag = proxyCache[schluessel];
    if (eintrag && eintrag.zeit > Date.now() - 300000) { return eintrag.p; }
    var url = PROXY + '?anbieter=' + encodeURIComponent(anbieter) +
      '&lat=' + encodeURIComponent((+lat).toFixed(4)) +
      '&lon=' + encodeURIComponent((+lon).toFixed(4)) +
      '&tage=' + (tage || 1);
    var p = fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.json();
    }).then(function (j) {
      if (!j || !j.jetzt) { throw new Error('keine Wetterdaten'); }
      return j;
    });
    p['catch'](function () { if (proxyCache[schluessel] && proxyCache[schluessel].p === p) { delete proxyCache[schluessel]; } });
    proxyCache[schluessel] = { zeit: Date.now(), p: p };
    return p;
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
    if (id === 'vedur') {
      return mitRueckfall(id, vedurLaden(lat, lon, vedurJetzt), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'smhi' || id === 'fmi') {
      return mitRueckfall(id, proxyLaden(lat, lon, id, 1).then(function (j) { return j.jetzt; }),
        function () { return omJetzt(lat, lon, ''); });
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
    if (id === 'vedur') {
      return mitRueckfall(id, vedurLaden(lat, lon, function (d) { return { tage: vedurTage(d, n) }; }),
        function () { return omTage(lat, lon, '', n); });
    }
    if (id === 'smhi' || id === 'fmi') {
      return mitRueckfall(id, proxyLaden(lat, lon, id, n).then(function (j) { return { tage: j.tage }; }),
        function () { return omTage(lat, lon, '', n); });
    }
    return mitRueckfall('openmeteo', omTage(lat, lon, '', n), null);
  }

  root.Wetter = {
    jetzt: jetzt,
    tage: tage,
    anbieter: anbieter,
    beschriftung: beschriftung,
    gefuehlt: gefuehltAus,
    codeAusText: codeAusText,
    proxyLaden: proxyLaden,
    vedurStationen: VEDUR_STATIONEN,
    vedurAusXml: vedurStunden
  };
})(window);
