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
 *   - Deutschland: Bright Sky (api.brightsky.dev) – offene Aufbereitung der
 *     DWD-Daten (Stationsmessungen + MOSMIX), JSON, CORS offen, kein Key.
 *   - Österreich: GeoSphere Austria (dataset.api.hub.geosphere.at), Modell NWP-v2
 *     mit 1 km Auflösung, 61 Stundenwerte; dieses Dataset ist ohne Key nutzbar.
 *   - Kanada: ECCC/GeoMet (api.weather.gc.ca, OGC API Features), CORS offen;
 *     Punktabfrage über eine kleine bbox, Wettertexte -> WMO.
 *   - Japan: JMA (www.jma.go.jp). Die Vorhersage gilt pro Vorhersagebüro, nicht
 *     pro Koordinate – darum die Tabelle JMA_GEBIETE (47 Präfektursitze).
 *   - Portugal: IPMA (api.ipma.pt), Vorhersage pro Stadt; die Städteliste mit
 *     Koordinaten kommt aus distrits-islands.json (nächste Stadt gewinnt).
 *   - Irland: Met Éireann (openaccess.pf.api.met.ie, HARMONIE/ECMWF), XML pro
 *     Koordinate, CORS offen.
 *   - Frankreich, Niederlande und Italien: die amtlichen Modelle über
 *     Open-Meteo – Météo-France AROME France (1,3 km, für jetzt) und ARPEGE
 *     Europe (für die Tage), KNMI HARMONIE AROME Europe und ICON-2I
 *     (ItaliaMeteo/ARPAE). Kein Key, CORS offen – derselbe Weg wie bei der
 *     Schweiz. Die eigenen Portale (public-api.meteofrance.fr, KNMI Data
 *     Platform, api.meteoam.it) verlangen alle einen Key und teils CORS-freie
 *     Abrufe; das waere ein eigener Proxy-Eintrag ohne bessere Daten.
 *   - Spanien: AEMET, Vorhersage pro Gemeinde und mit Key – darum über den
 *     eigenen Proxy wetter-proxy.php (Key bleibt serverseitig).
 *   - Alle anderen Länder: Open-Meteo (best_match).
 *
 * Fällt ein Anbieter aus (Netzfehler, unbekannte Antwort, Rate-Limit), wird
 * automatisch auf Open-Meteo zurückgefallen – die Seite zeigt dann einfach die
 * allgemeine Prognose mit der Quelle «Open-Meteo».
 *
 * API:
 *   Wetter.jetzt(lat, lon, cc)        -> Promise<{quelle, temp, gefuehlt, feuchte, wind, code, mm, max, min}>
 *   Wetter.tage(lat, lon, cc, anzahl) -> Promise<{quelle, tage: [{tag, max, min, mm, p, wind}]}>
 *   Wetter.anbieter(lat, lon, cc)     -> Anbieterkennung (siehe unten)
 *   Wetter.beschriftung(id)           -> «NWS · NOAA» | «MeteoSwiss» | «Open-Meteo»
 *   cc ist der ISO2-Ländercode aus ort-db.php/Nominatim (optional; fehlt er,
 *   entscheidet die Koordinate über Länderrahmen). */
(function (root) {
  'use strict';

  var NWS = 'https://api.weather.gov';
  var OM = 'https://api.open-meteo.com/v1/forecast';
  var CH_KURZ = 'meteoswiss_icon_ch1';
  var CH_LANG = 'meteoswiss_icon_ch2';
  var MF_AROME = 'meteofrance_arome_france';
  var MF_ARPEGE = 'meteofrance_arpege_europe';
  var KNMI_MODELL = 'knmi_harmonie_arome_europe';
  var ARPAE_MODELL = 'italia_meteo_arpae_icon_2i';
  var BRIGHTSKY = 'https://api.brightsky.dev';
  var GEOSPHERE = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast';
  var GEOMET = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items';
  var JMA = 'https://www.jma.go.jp/bosai/forecast/data/forecast';
  var IPMA = 'https://api.ipma.pt/open-data';
  var METIE = 'https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast';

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

  /* Die Rahmen der neuen Anbieter sind grosszuegig: was knapp daneben liegt,
     holt Open-Meteo. Die Schweiz und Oesterreich liegen im deutschen Rahmen,
     darum werden sie in anbieter() vorher geprueft. */
  function istDE(lat, lon) { return imFeld(lat, lon, 55.10, 47.20, 5.80, 15.10); }
  function istAT(lat, lon) { return imFeld(lat, lon, 49.05, 46.35, 9.50, 17.20); }
  function istCA(lat, lon) { return imFeld(lat, lon, 83.20, 41.60, -141.00, -52.60); }
  function istJP(lat, lon) { return imFeld(lat, lon, 45.60, 24.00, 122.90, 146.00); }
  function istPT(lat, lon) { return imFeld(lat, lon, 42.20, 30.00, -31.60, -6.00); }
  function istIE(lat, lon) { return imFeld(lat, lon, 55.50, 51.30, -10.60, -5.30); }
  function istFR(lat, lon) { return imFeld(lat, lon, 51.30, 41.30, -5.20, 9.60); }
  function istNL(lat, lon) { return imFeld(lat, lon, 53.70, 50.70, 3.30, 7.30); }
  function istIT(lat, lon) { return imFeld(lat, lon, 47.10, 36.60, 6.60, 18.60); }
  /* Spanien inklusive Balearen und Kanaren. */
  function istES(lat, lon) { return imFeld(lat, lon, 43.90, 27.00, -18.50, 4.50); }

  function anbieter(lat, lon, cc) {
    var land = String(cc == null ? '' : cc).trim().toUpperCase();
    if (land === 'CH' || land === 'LI') { return 'meteoschweiz'; }
    if (land === 'US' || land === 'PR' || land === 'VI') { return 'nws'; }
    if (land === 'IS') { return 'vedur'; }
    if (land === 'SE') { return 'smhi'; }
    if (land === 'DE') { return 'brightsky'; }
    if (land === 'AT') { return 'geosphere'; }
    if (land === 'CA') { return 'geomet'; }
    if (land === 'JP') { return 'jma'; }
    if (land === 'PT') { return 'ipma'; }
    if (land === 'IE') { return 'meteireann'; }
    if (land === 'FR') { return 'meteofrance'; }
    if (land === 'NL') { return 'knmi'; }
    if (land === 'IT') { return 'arpae'; }
    if (land === 'ES') { return 'aemet'; }
    if (land === 'FI') { return 'fmi'; }
    if (land.length === 2) { return 'openmeteo'; }
    if (!isFinite(lat) || !isFinite(lon)) { return 'openmeteo'; }
    if (istCH(+lat, +lon)) { return 'meteoschweiz'; }
    if (istAT(+lat, +lon)) { return 'geosphere'; }
    if (istDE(+lat, +lon)) { return 'brightsky'; }
    if (istIS(+lat, +lon)) { return 'vedur'; }
    if (istCA(+lat, +lon)) { return 'geomet'; }
    if (istJP(+lat, +lon)) { return 'jma'; }
    if (istPT(+lat, +lon)) { return 'ipma'; }
    if (istIE(+lat, +lon)) { return 'meteireann'; }
    if (istFR(+lat, +lon)) { return 'meteofrance'; }
    if (istNL(+lat, +lon)) { return 'knmi'; }
    if (istIT(+lat, +lon)) { return 'arpae'; }
    if (istES(+lat, +lon)) { return 'aemet'; }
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
    if (id === 'brightsky') { return 'DWD · Bright Sky'; }
    if (id === 'geosphere') { return 'GeoSphere Austria'; }
    if (id === 'geomet') { return 'ECCC · GeoMet'; }
    if (id === 'jma') { return 'JMA'; }
    if (id === 'ipma') { return 'IPMA'; }
    if (id === 'meteireann') { return 'Met Éireann'; }
    if (id === 'meteofrance') { return 'Météo-France · AROME'; }
    if (id === 'knmi') { return 'KNMI · HARMONIE'; }
    if (id === 'arpae') { return 'ICON-2I · ItaliaMeteo'; }
    if (id === 'aemet') { return 'AEMET'; }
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

  /* Tage ohne Hoechst- UND Tiefstwert fliegen raus: KNMI HARMONIE reicht nur
     gut zwei Tage und die JMA liefert fuer den laufenden Tag oft noch keine
     Temperatur – sonst stuende in der Tabelle «– / –». Bleibt nichts uebrig,
     gilt der Anbieter als ausgefallen und es greift der Rueckfall. */
  function taglisteSaeubern(tage) {
    var gut = [];
    if (tage) {
      for (var i = 0; i < tage.length; i++) {
        var d = tage[i];
        if (d && (zahl(d.max) !== null || zahl(d.min) !== null)) { gut.push(d); }
      }
    }
    if (!gut.length) { throw new Error('keine Tageswerte'); }
    return gut;
  }

  /* omTage()/nwsTage() liefern eine Liste, die Seiten erwarten aber
     { tage: [...] } (js/app.js prueft Array.isArray(tage.tage)). darum hier
     einmal umwickeln statt an jeder Aufrufstelle – sonst kaeme die Tagesliste
     im Notfallblatt als «ungueltige Daten» an. */
  function alsTagliste(p) {
    return p.then(taglisteSaeubern).then(function (t) { return { tage: t }; });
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


  // ---------- gemeinsame Helfer fuer die Anbieter nach Land ----------

  /* Tag (JJJJ-MM-TT) eines Zeitpunkts in einer Zeitzone. Intl ist in allen
     Zielbrowsern vorhanden; fehlt es, faellt die Tagesgrenze auf UTC zurueck
     (die Vorhersage bleibt dann brauchbar, nur der Tageswechsel liegt anders). */
  function tagInZone(ms, tz) {
    try {
      return new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date(ms));
    } catch (e) {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  /* Stundenwerte [{ t, temp, mm, wind, code, p }] zu Tageswerten gruppieren.
     Anders als tagesGruppen() (Island, UTC) rechnet das hier in der Zeitzone
     des Landes, sonst rutschen die Abendstunden in den falschen Tag. */
  function stundenTage(stunden, tz, anzahl) {
    var tage = [], nachTag = {};
    for (var i = 0; i < stunden.length; i++) {
      var s = stunden[i];
      if (!isFinite(s.t)) { continue; }
      var tag = tagInZone(s.t, tz);
      var e = nachTag[tag];
      if (!e) {
        e = { tag: tag, max: null, min: null, mm: null, p: null, wind: null, code: null };
        nachTag[tag] = e;
        tage.push(e);
      }
      if (s.temp !== null && s.temp !== undefined) {
        e.max = e.max === null ? s.temp : Math.max(e.max, s.temp);
        e.min = e.min === null ? s.temp : Math.min(e.min, s.temp);
      }
      if (s.mm !== null && s.mm !== undefined) { e.mm = (e.mm === null ? 0 : e.mm) + s.mm; }
      if (s.wind !== null && s.wind !== undefined) { e.wind = e.wind === null ? s.wind : Math.max(e.wind, s.wind); }
      if (s.p !== null && s.p !== undefined) { e.p = e.p === null ? s.p : Math.max(e.p, s.p); }
      if (e.code === null && s.code !== null && s.code !== undefined) { e.code = s.code; }
    }
    tage.forEach(function (e) { if (e.mm !== null) { e.mm = Math.round(e.mm * 10) / 10; } });
    return tage.slice(0, anzahl || 3);
  }

  /* Der naechste Stundenwert zu jetzt (letzter Zeitpunkt <= jetzt, sonst 0). */
  function jetztIndex(stunden) {
    var jetztMs = Date.now(), index = 0;
    for (var i = 0; i < stunden.length; i++) {
      if (stunden[i].t <= jetztMs) { index = i; }
    }
    return index;
  }

  /* Kanadische Werte stehen zweisprachig: {en: …, fr: …} oder {value: {en, fr}}. */
  function enWert(x) {
    if (x === null || x === undefined) { return null; }
    if (typeof x === 'object') {
      if (x.en !== undefined) { return x.en; }
      if (x.value !== undefined) { return enWert(x.value); }
      return null;
    }
    return x;
  }

  // ---------- Bright Sky / DWD (Deutschland) ----------

  /* Bright Sky ist die offene JSON-Aufbereitung der DWD-Daten: /current_weather
     ist die letzte Stationsmessung, /weather die MOSMIX-Vorhersage in
     Stundenwerten (date + last_date als Bereich, tz steuert die Tagesgrenze).
     Kein Key, CORS offen. Die Symbole kommen als Textkennung («clear-day»,
     «partly-cloudy-day», «rain» …), darum die Zuordnung unten. */
  function brightskyCode(icon, condition) {
    var i = String(icon == null ? '' : icon).toLowerCase();
    if (i.indexOf('thunder') >= 0) { return 95; }
    if (i.indexOf('hail') >= 0) { return 96; }
    if (i.indexOf('sleet') >= 0) { return 66; }
    if (i.indexOf('snow') >= 0) { return 73; }
    if (i.indexOf('rain') >= 0) { return 63; }
    if (i.indexOf('fog') >= 0) { return 45; }
    if (i.indexOf('wind') >= 0) { return 3; }
    if (i.indexOf('partly') >= 0) { return 2; }
    if (i.indexOf('cloudy') >= 0) { return 3; }
    if (i.indexOf('clear') >= 0 || i.indexOf('sun') >= 0) { return 0; }
    return codeAusText(condition);
  }

  var brightskyCache = {};

  function brightskyStunden(lat, lon, tage) {
    var n = tage || 1;
    var schluessel = 'd' + (+lat).toFixed(3) + '|' + (+lon).toFixed(3) + '|' + n;
    var eintrag = brightskyCache[schluessel];
    if (eintrag && eintrag.zeit > Date.now() - 300000) { return eintrag.p; }
    var von = tagInZone(Date.now(), 'Europe/Berlin');
    /* Bright Sky liefert bei date == last_date nur den ersten Zeitstempel,
       darum immer mindestens bis morgen anfordern und danach abschneiden. */
    var bis = tagInZone(Date.now() + Math.max(1, n - 1) * 86400000, 'Europe/Berlin');
    var url = BRIGHTSKY + '/weather?lat=' + (+lat).toFixed(4) + '&lon=' + (+lon).toFixed(4) +
      '&date=' + von + '&last_date=' + bis + '&tz=Europe/Berlin';
    var p = hole(url).then(function (j) {
      var w = (j && j.weather) || [];
      if (!w.length) { throw new Error('keine Stundenwerte'); }
      return w.map(function (x) {
        /* Bright Sky nennt den Wind wind_speed_10/30/60 (m/s). */
        var wind = zahl(x.wind_speed_10);
        if (wind === null) { wind = zahl(x.wind_speed); }
        return {
          t: Date.parse(x.timestamp),
          temp: zahl(x.temperature),
          mm: zahl(x.precipitation),
          wind: wind === null ? null : Math.round(wind * 3.6),
          code: brightskyCode(x.icon, x.condition),
          p: zahl(x.precipitation_probability)
        };
      });
    });
    p['catch'](function () { if (brightskyCache[schluessel] && brightskyCache[schluessel].p === p) { delete brightskyCache[schluessel]; } });
    brightskyCache[schluessel] = { zeit: Date.now(), p: p };
    return p;
  }

  function brightskyJetzt(lat, lon) {
    var url = BRIGHTSKY + '/current_weather?lat=' + (+lat).toFixed(4) + '&lon=' + (+lon).toFixed(4) + '&tz=Europe/Berlin';
    var heute = brightskyTage(lat, lon, 1)['catch'](function () { return []; });
    return Promise.all([hole(url), heute]).then(function (r) {
      var w = (r[0] && r[0].weather) || null;
      var temp = w ? zahl(w.temperature) : null;
      if (temp === null) { throw new Error('keine Messwerte'); }
      var windWert = zahl(w.wind_speed_10);
      if (windWert === null) { windWert = zahl(w.wind_speed); }
      var wind = windWert === null ? null : Math.round(windWert * 3.6);
      var tag = (r[1] && r[1][0]) || {};
      var mm = zahl(w.precipitation_60);
      if (mm === null) { mm = zahl(w.precipitation_10); }
      return {
        temp: temp,
        gefuehlt: gefuehltAus(temp, zahl(w.relative_humidity), wind),
        feuchte: zahl(w.relative_humidity),
        wind: wind,
        code: brightskyCode(w.icon, w.condition),
        mm: mm,
        max: tag.max === undefined ? null : tag.max,
        min: tag.min === undefined ? null : tag.min
      };
    });
  }

  function brightskyTage(lat, lon, anzahl) {
    var n = anzahl || 3;
    return brightskyStunden(lat, lon, n).then(function (stunden) {
      var tage = stundenTage(stunden, 'Europe/Berlin', n);
      if (!tage.length) { throw new Error('keine Tageswerte'); }
      return tage;
    });
  }

  // ---------- GeoSphere Austria (Österreich) ----------

  /* NWP-v2 mit 1 km Auflaesung, 61 Stundenwerte. Parameter: 2t (Temperatur),
     2r (Feuchte), 10u/10v (Windkomponenten), tp (Niederschlag), tcc (Bewoelkung).
     Die Antwort ist eine FeatureCollection mit einer Zeitreihe je Parameter;
     lat_lon waehlt den naechsten Rasterpunkt. Dieses Dataset braucht keinen Key. */
  var geosphereCache = {};

  /* GeoSphere liefert hier kein Wettersymbol, darum wird es aus Bewoelkung und
     Niederschlag abgeleitet – grob, aber ehrlich (kein erfundenes Symbol). */
  function codeAusBewoelkung(wolken, mm) {
    var n = mm === null || mm === undefined ? 0 : mm;
    if (n >= 5) { return 65; }
    if (n >= 1) { return 63; }
    if (n >= 0.1) { return 61; }
    var c = wolken === null || wolken === undefined ? 50 : wolken;
    if (c >= 80) { return 3; }
    if (c >= 30) { return 2; }
    return 1;
  }

  function geosphereStunden(lat, lon) {
    var schluessel = 'a' + (+lat).toFixed(3) + '|' + (+lon).toFixed(3);
    var eintrag = geosphereCache[schluessel];
    if (eintrag && eintrag.zeit > Date.now() - 600000) { return eintrag.p; }
    var url = GEOSPHERE + '/nwp-v2-1h-1km?parameters=2t,2r,10u,10v,tp,tcc&lat_lon=' +
      encodeURIComponent((+lat).toFixed(4) + ',' + (+lon).toFixed(4));
    var p = hole(url).then(function (j) {
      var f = j && j.features && j.features[0];
      var zeiten = (j && j.timestamps) || [];
      if (!f || !zeiten.length) { throw new Error('keine Zeitreihe'); }
      var par = (f.properties && f.properties.parameters) || {};
      function reihe(name) { return (par[name] && par[name].data) || []; }
      var t = reihe('2t'), rh = reihe('2r'), u = reihe('10u'), v = reihe('10v'),
        mm = reihe('tp'), cc = reihe('tcc');
      var stunden = [];
      for (var i = 0; i < zeiten.length; i++) {
        var ms = Date.parse(zeiten[i]);
        if (!isFinite(ms)) { continue; }
        var uu = zahl(u[i]), vv = zahl(v[i]);
        var regen = zahl(mm[i]);
        stunden.push({
          t: ms,
          temp: zahl(t[i]),
          feuchte: zahl(rh[i]),
          mm: regen,
          wind: (uu === null || vv === null) ? null : Math.round(Math.sqrt(uu * uu + vv * vv) * 3.6),
          code: codeAusBewoelkung(zahl(cc[i]), regen),
          p: null
        });
      }
      if (!stunden.length) { throw new Error('keine Stundenwerte'); }
      return stunden;
    });
    p['catch'](function () { if (geosphereCache[schluessel] && geosphereCache[schluessel].p === p) { delete geosphereCache[schluessel]; } });
    geosphereCache[schluessel] = { zeit: Date.now(), p: p };
    return p;
  }

  function geosphereJetzt(lat, lon) {
    return geosphereStunden(lat, lon).then(function (stunden) {
      var a = stunden[jetztIndex(stunden)];
      var heute = stundenTage(stunden, 'Europe/Vienna', 1)[0] || {};
      return {
        temp: a.temp,
        gefuehlt: gefuehltAus(a.temp, a.feuchte, a.wind),
        feuchte: a.feuchte === undefined ? null : a.feuchte,
        wind: a.wind,
        code: a.code,
        mm: a.mm,
        max: heute.max === undefined ? null : heute.max,
        min: heute.min === undefined ? null : heute.min
      };
    });
  }

  function geosphereTage(lat, lon, anzahl) {
    var n = anzahl || 3;
    return geosphereStunden(lat, lon).then(function (stunden) {
      var tage = stundenTage(stunden, 'Europe/Vienna', n + 1);
      var heute = tagInZone(Date.now(), 'Europe/Vienna');
      var abHeute = tage.filter(function (t) { return t.tag >= heute; });
      if (!abHeute.length) { throw new Error('keine Tageswerte'); }
      return abHeute.slice(0, n);
    });
  }

  // ---------- ECCC / GeoMet (Kanada) ----------

  /* GeoMet ist die OGC-API von Environment and Climate Change Canada. Die
     Sammlung citypageweather-realtime liefert je Wetterort die aktuellen
     Bedingungen, Stundenwerte und die Textprognose. Gesucht wird ueber eine
     kleine bbox um die Koordinate, danach gewinnt der naechste Ort. */
  var geometCache = {};

  function kanadaZahl(block) {
    if (!block) { return null; }
    return zahl(enWert(block.value));
  }

  function kanadaOrt(lat, lon) {
    var schluessel = 'c' + (+lat).toFixed(2) + '|' + (+lon).toFixed(2);
    var eintrag = geometCache[schluessel];
    if (eintrag && eintrag.zeit > Date.now() - 600000) { return eintrag.p; }
    var d = 0.2;
    var bbox = [(+lon - d).toFixed(4), (+lat - d).toFixed(4), (+lon + d).toFixed(4), (+lat + d).toFixed(4)].join(',');
    var p = hole(GEOMET + '?f=json&limit=20&bbox=' + bbox).then(function (j) {
      var liste = (j && j.features) || [];
      var bester = null, besterAbstand = Infinity;
      for (var i = 0; i < liste.length; i++) {
        var c = liste[i] && liste[i].geometry && liste[i].geometry.coordinates;
        if (!c || c.length < 2) { continue; }
        var a = kmAbstand(+lat, +lon, +c[1], +c[0]);
        if (a < besterAbstand) { besterAbstand = a; bester = liste[i]; }
      }
      if (!bester || besterAbstand > 300) { throw new Error('kein Wetterort in Reichweite'); }
      var props = bester.properties || {};
      props.__abstand = Math.round(besterAbstand);
      return props;
    });
    p['catch'](function () { if (geometCache[schluessel] && geometCache[schluessel].p === p) { delete geometCache[schluessel]; } });
    geometCache[schluessel] = { zeit: Date.now(), p: p };
    return p;
  }

  var WOCHENTAGE = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  /* Die kanadische Textprognose nennt die Periode («Tonight», «Saturday
     night»), nicht das Datum. darum wird der Wochentag auf das naechste
     passende Datum abgebildet; «Today»/«Tonight» gehoeren zu heute. Die
     Tagesgrenze kommt aus dem Laengengrad (Kanada hat sechs Zeitzonen). */
  function kanadaDatum(name, lon) {
    var text = String(name == null ? '' : name).toLowerCase();
    var versatz = Math.round(+lon / 15);
    var jetztMs = Date.now();
    function iso(ms) { return new Date(ms + versatz * 3600000).toISOString().slice(0, 10); }
    if (/today|tonight/.test(text)) { return iso(jetztMs); }
    var treffer = -1;
    for (var i = 0; i < WOCHENTAGE.length; i++) {
      if (text.indexOf(WOCHENTAGE[i]) >= 0) { treffer = i; break; }
    }
    if (treffer < 0) { return null; }
    for (var k = 0; k <= 7; k++) {
      var ms = jetztMs + k * 86400000;
      if (new Date(ms + versatz * 3600000).getUTCDay() === treffer) { return iso(ms); }
    }
    return null;
  }

  function kanadaTageAus(props, anzahl, lon) {
    var fc = ((props.forecastGroup || {}).forecasts) || [];
    var tage = [], nachTag = {};
    for (var i = 0; i < fc.length; i++) {
      var f = fc[i] || {};
      var name = enWert((f.period || {}).value) || enWert((f.period || {}).textForecastName);
      var datum = kanadaDatum(name, lon);
      if (!datum) { continue; }
      var e = nachTag[datum];
      if (!e) {
        e = { tag: datum, max: null, min: null, mm: null, p: null, wind: null, code: null };
        nachTag[datum] = e;
        tage.push(e);
      }
      var temps = ((f.temperatures || {}).temperature) || [];
      for (var k = 0; k < temps.length; k++) {
        var wert = zahl(enWert(temps[k].value));
        var klasse = String(enWert(temps[k]['class']) || '').toLowerCase();
        if (wert === null) { continue; }
        if (klasse === 'high') { e.max = wert; }
        else if (klasse === 'low') { e.min = wert; }
        else if (e.max === null) { e.max = wert; }
      }
      if (e.code === null) { e.code = codeAusText(enWert((f.abbreviatedForecast || {}).textSummary)); }
      var text = enWert(f.textSummary) || '';
      var pm = text.match(/(\d+)\s*(?:percent|%)/i);
      if (pm) {
        var pz = +pm[1];
        e.p = e.p === null ? pz : Math.max(e.p, pz);
      }
      var wm = text.match(/(?:wind|vents)[^.]*?(\d+)\s*km\/h/i);
      if (wm) { e.wind = e.wind === null ? +wm[1] : Math.max(e.wind, +wm[1]); }
    }
    tage.sort(function (a, b) { return a.tag < b.tag ? -1 : (a.tag > b.tag ? 1 : 0); });
    return tage.slice(0, anzahl || 3);
  }

  function kanadaJetzt(lat, lon) {
    return kanadaOrt(lat, lon).then(function (props) {
      var jetzt = props.currentConditions || {};
      var stunde = (((props.hourlyForecastGroup || {}).hourlyForecasts) || [])[0] || null;
      var quelle = (stunde && kanadaZahl(stunde.temperature) !== null) ? stunde : jetzt;
      var temp = kanadaZahl(quelle.temperature);
      if (temp === null) { throw new Error('keine Temperatur'); }
      var feuchte = kanadaZahl(quelle.relativeHumidity);
      if (feuchte === null) { feuchte = kanadaZahl(jetzt.relativeHumidity); }
      var wind = kanadaZahl((quelle.wind || {}).speed);
      if (wind === null) { wind = kanadaZahl((jetzt.wind || {}).speed); }
      var tage = kanadaTageAus(props, 1, lon);
      return {
        temp: temp,
        gefuehlt: gefuehltAus(temp, feuchte, wind),
        feuchte: feuchte,
        wind: wind,
        code: codeAusText(enWert(quelle.condition) || enWert(jetzt.condition)),
        mm: null,
        max: tage[0] ? tage[0].max : null,
        min: tage[0] ? tage[0].min : null,
        ort: enWert((props.name || {}).en) || null
      };
    });
  }

  function kanadaTage(lat, lon, anzahl) {
    var n = anzahl || 3;
    return kanadaOrt(lat, lon).then(function (props) {
      var tage = kanadaTageAus(props, n + 1, lon);
      if (!tage.length) { throw new Error('keine Tageswerte'); }
      return tage.slice(0, n);
    });
  }

  // ---------- JMA (Japan) ----------

  /* JMA kennt keinen Koordinaten-Endpunkt: die Vorhersage haengt am
     Vorhersagebuero (forecast/<buero>.json). Die Tabelle enthaelt die 47
     Praefektursitze plus vier weitere Bueros in Hokkaido; die Vorhersage des
     naechsten Bueros gilt fuer die ganze Region. Aktuelle Messwerte gaebe es nur
     ueber AMeDAS (eine 350-KB-Tabelle alle 10 Minuten) – darum steht bei der
     aktuellen Temperatur «–», Hoechst- und Tiefstwert kommen aus der Prognose. */
  var JMA_GEBIETE = [
    { code: '016000', name: 'Sapporo', lat: 43.06, lon: 141.35 },
    { code: '012000', name: 'Asahikawa', lat: 43.77, lon: 142.36 },
    { code: '014100', name: 'Kushiro', lat: 42.98, lon: 144.38 },
    { code: '017000', name: 'Hakodate', lat: 41.77, lon: 140.73 },
    { code: '020000', name: 'Aomori', lat: 40.82, lon: 140.75 },
    { code: '030000', name: 'Morioka', lat: 39.70, lon: 141.15 },
    { code: '040000', name: 'Sendai', lat: 38.27, lon: 140.87 },
    { code: '050000', name: 'Akita', lat: 39.72, lon: 140.10 },
    { code: '060000', name: 'Yamagata', lat: 38.26, lon: 140.34 },
    { code: '070000', name: 'Fukushima', lat: 37.75, lon: 140.47 },
    { code: '080000', name: 'Mito', lat: 36.37, lon: 140.47 },
    { code: '090000', name: 'Utsunomiya', lat: 36.56, lon: 139.88 },
    { code: '100000', name: 'Maebashi', lat: 36.39, lon: 139.06 },
    { code: '110000', name: 'Saitama', lat: 35.86, lon: 139.65 },
    { code: '120000', name: 'Chiba', lat: 35.61, lon: 140.12 },
    { code: '130000', name: 'Tokyo', lat: 35.69, lon: 139.69 },
    { code: '140000', name: 'Yokohama', lat: 35.44, lon: 139.64 },
    { code: '150000', name: 'Niigata', lat: 37.90, lon: 139.02 },
    { code: '160000', name: 'Toyama', lat: 36.69, lon: 137.21 },
    { code: '170000', name: 'Kanazawa', lat: 36.56, lon: 136.66 },
    { code: '180000', name: 'Fukui', lat: 36.07, lon: 136.22 },
    { code: '190000', name: 'Kofu', lat: 35.66, lon: 138.57 },
    { code: '200000', name: 'Nagano', lat: 36.65, lon: 138.18 },
    { code: '210000', name: 'Gifu', lat: 35.42, lon: 136.76 },
    { code: '220000', name: 'Shizuoka', lat: 34.98, lon: 138.38 },
    { code: '230000', name: 'Nagoya', lat: 35.18, lon: 136.91 },
    { code: '240000', name: 'Tsu', lat: 34.73, lon: 136.51 },
    { code: '250000', name: 'Otsu', lat: 35.00, lon: 135.87 },
    { code: '260000', name: 'Kyoto', lat: 35.01, lon: 135.77 },
    { code: '270000', name: 'Osaka', lat: 34.69, lon: 135.50 },
    { code: '280000', name: 'Kobe', lat: 34.69, lon: 135.20 },
    { code: '290000', name: 'Nara', lat: 34.69, lon: 135.83 },
    { code: '300000', name: 'Wakayama', lat: 34.23, lon: 135.17 },
    { code: '310000', name: 'Tottori', lat: 35.50, lon: 134.24 },
    { code: '320000', name: 'Matsue', lat: 35.47, lon: 133.05 },
    { code: '330000', name: 'Okayama', lat: 34.66, lon: 133.93 },
    { code: '340000', name: 'Hiroshima', lat: 34.40, lon: 132.46 },
    { code: '350000', name: 'Yamaguchi', lat: 34.19, lon: 131.47 },
    { code: '360000', name: 'Tokushima', lat: 34.07, lon: 134.55 },
    { code: '370000', name: 'Takamatsu', lat: 34.34, lon: 134.05 },
    { code: '380000', name: 'Matsuyama', lat: 33.84, lon: 132.77 },
    { code: '390000', name: 'Kochi', lat: 33.56, lon: 133.53 },
    { code: '400000', name: 'Fukuoka', lat: 33.58, lon: 130.40 },
    { code: '410000', name: 'Saga', lat: 33.25, lon: 130.30 },
    { code: '420000', name: 'Nagasaki', lat: 32.75, lon: 129.88 },
    { code: '430000', name: 'Kumamoto', lat: 32.80, lon: 130.71 },
    { code: '440000', name: 'Oita', lat: 33.24, lon: 131.61 },
    { code: '450000', name: 'Miyazaki', lat: 31.91, lon: 131.42 },
    { code: '460100', name: 'Kagoshima', lat: 31.60, lon: 130.56 },
    { code: '471000', name: 'Naha', lat: 26.21, lon: 127.68 }
  ];

  var jmaCache = {};

  function jmaGebiet(lat, lon) {
    var bester = null, besterAbstand = Infinity;
    for (var i = 0; i < JMA_GEBIETE.length; i++) {
      var g = JMA_GEBIETE[i];
      var d = kmAbstand(+lat, +lon, g.lat, g.lon);
      if (d < besterAbstand) { besterAbstand = d; bester = g; }
    }
    if (!bester || besterAbstand > 400) { throw new Error('kein Vorhersagebuero in Reichweite'); }
    return { gebiet: bester, distKm: Math.round(besterAbstand) };
  }

  /* JMA-Wettercodes: die Hunderterstelle ist die Hauptlage (1xx klar,
     2xx bewoelkt, 3xx Regen, 4xx Schnee), die Zehnerstelle sagt, ob es
     zwischendurch staerker wird; 209 ist Nebel. */
  function jmaCode(nummer) {
    var n = parseInt(String(nummer), 10);
    if (!isFinite(n)) { return 3; }
    if (n === 209 || n === 229 || n === 249) { return 45; }
    var hunderter = Math.floor(n / 100), zehner = Math.floor(n / 10) % 10;
    if (hunderter === 1) { return zehner >= 1 ? 1 : 0; }
    if (hunderter === 2) { return zehner >= 2 ? 3 : 2; }
    if (hunderter === 3) { return zehner >= 1 ? 65 : 63; }
    if (hunderter === 4) { return zehner >= 1 ? 75 : 73; }
    return 3;
  }

  function jmaLaden(gebiet) {
    var schluessel = 'j' + gebiet.code;
    var eintrag = jmaCache[schluessel];
    if (eintrag && eintrag.zeit > Date.now() - 900000) { return eintrag.p; }
    var p = hole(JMA + '/' + gebiet.code + '.json').then(function (d) {
      if (!d || !d.length) { throw new Error('keine Vorhersage'); }
      return d;
    });
    p['catch'](function () { if (jmaCache[schluessel] && jmaCache[schluessel].p === p) { delete jmaCache[schluessel]; } });
    jmaCache[schluessel] = { zeit: Date.now(), p: p };
    return p;
  }

  /* Die Antwort hat zwei Bloecke (3-Tage- und Wochenvorhersage), jeder mit
     mehreren Zeitreihen: Wettercodes, Regenwahrscheinlichkeit und Temperaturen.
     Alle Reihen werden ueber ihr eigenes Datum (JST) zusammengefuehrt. */
  function jmaTageAus(datei) {
    var tage = [], nachTag = {};
    function eintrag(datum) {
      var e = nachTag[datum];
      if (!e) {
        e = { tag: datum, max: null, min: null, mm: null, p: null, wind: null, code: null };
        nachTag[datum] = e;
        tage.push(e);
      }
      return e;
    }
    for (var b = 0; b < datei.length; b++) {
      var serien = (datei[b] && datei[b].timeSeries) || [];
      for (var r = 0; r < serien.length; r++) {
        var serie = serien[r] || {};
        var zeiten = serie.timeDefines || [];
        var bereich = (serie.areas || [])[0];
        if (!bereich) { continue; }
        for (var i = 0; i < zeiten.length; i++) {
          var ms = Date.parse(zeiten[i]);
          if (!isFinite(ms)) { continue; }
          var e = eintrag(tagInZone(ms, 'Asia/Tokyo'));
          if (bereich.weatherCodes && bereich.weatherCodes[i]) {
            e.code = jmaCode(bereich.weatherCodes[i]);
          }
          var pop = bereich.pops ? zahl(bereich.pops[i]) : null;
          if (pop !== null) { e.p = e.p === null ? pop : Math.max(e.p, pop); }
          var stunde = new Date(ms + 9 * 3600000).getUTCHours();
          var t = bereich.temps ? zahl(bereich.temps[i]) : null;
          if (t !== null) {
            if (stunde === 0) { e.min = t; }
            else if (stunde === 9) { e.max = t; }
            else if (e.max === null) { e.max = t; }
            else if (e.min === null) { e.min = t; }
          }
          var tmax = bereich.tempsMax ? zahl(bereich.tempsMax[i]) : null;
          var tmin = bereich.tempsMin ? zahl(bereich.tempsMin[i]) : null;
          if (tmax !== null) { e.max = tmax; }
          if (tmin !== null) { e.min = tmin; }
        }
      }
    }
    tage.sort(function (a, b) { return a.tag < b.tag ? -1 : (a.tag > b.tag ? 1 : 0); });
    return tage;
  }

  function jmaHeute(lat, lon) {
    var g = jmaGebiet(lat, lon);
    return jmaLaden(g.gebiet).then(function (datei) {
      var tage = jmaTageAus(datei);
      var heute = tagInZone(Date.now(), 'Asia/Tokyo');
      var abHeute = tage.filter(function (t) { return t.tag >= heute; });
      if (!abHeute.length) { throw new Error('keine Tageswerte'); }
      return { tage: abHeute, gebiet: g };
    });
  }

  function jmaJetzt(lat, lon) {
    return jmaHeute(lat, lon).then(function (r) {
      var heute = r.tage[0];
      /* Manche Buero-Antworten enthalten fuer heute noch keine Temperatur
         (JMA liefert sie erst ab dem naechsten Tag). Ohne jeden Wert ist
         Open-Meteo die bessere Antwort – darum hier abbrechen. */
      if (heute.max === null && heute.min === null) { throw new Error('keine Temperaturen'); }
      return {
        temp: null,
        gefuehlt: null,
        feuchte: null,
        wind: null,
        code: heute.code === null ? 3 : heute.code,
        mm: null,
        max: heute.max,
        min: heute.min,
        p: heute.p,
        ort: r.gebiet.gebiet.name,
        distKm: r.gebiet.distKm
      };
    });
  }

  function jmaTage(lat, lon, anzahl) {
    var n = anzahl || 3;
    return jmaHeute(lat, lon).then(function (r) {
      return r.tage.slice(0, n);
    });
  }

  // ---------- IPMA (Portugal) ----------

  /* IPMA veroeffentlicht die Vorhersage pro Stadt (globalIdLocal), nicht pro
     Koordinate. Die Staedteliste distrits-islands.json enthaelt die Koordinaten
     und wird darum einmal geladen; danach gilt die naechste Stadt. Aktuelle
     Messwerte gaebe es nur ueber observations.json (850 KB), darum steht bei der
     aktuellen Temperatur «–». */
  var ipmaListe = null;
  var ipmaCache = {};

  function ipmaStaedte() {
    if (ipmaListe && ipmaListe.zeit > Date.now() - 86400000) { return ipmaListe.p; }
    var p = hole(IPMA + '/distrits-islands.json').then(function (j) {
      var liste = (j && j.data) || [];
      var orte = [];
      for (var i = 0; i < liste.length; i++) {
        var s = liste[i] || {};
        var lat = zahl(s.latitude), lon = zahl(s.longitude);
        if (!s.globalIdLocal || lat === null || lon === null) { continue; }
        orte.push({ id: s.globalIdLocal, name: s.local, lat: lat, lon: lon });
      }
      if (!orte.length) { throw new Error('keine Ortsliste'); }
      return orte;
    });
    p['catch'](function () { if (ipmaListe && ipmaListe.p === p) { ipmaListe = null; } });
    ipmaListe = { zeit: Date.now(), p: p };
    return p;
  }

  /* idWeatherType hat 30 Werte; die Zuordnung folgt der Bedeutung der
     IPMA-Klassen (weather-type-classe.json), nicht dem Zahlenabstand. */
  var IPMA_CODES = {
    1: 0, 2: 2, 3: 2, 4: 3, 5: 3, 6: 80, 7: 80, 8: 82, 9: 81, 10: 61,
    11: 65, 12: 63, 13: 61, 14: 65, 15: 51, 16: 45, 17: 45, 18: 73, 19: 95,
    20: 95, 21: 96, 22: 0, 23: 95, 24: 3, 25: 2, 26: 45, 27: 3, 28: 85, 29: 68, 30: 68
  };

  function ipmaCode(id) {
    var code = IPMA_CODES[parseInt(id, 10)];
    return code === undefined ? 3 : code;
  }

  function ipmaStadt(lat, lon) {
    return ipmaStaedte().then(function (orte) {
      var bester = null, besterAbstand = Infinity;
      for (var i = 0; i < orte.length; i++) {
        var d = kmAbstand(+lat, +lon, orte[i].lat, orte[i].lon);
        if (d < besterAbstand) { besterAbstand = d; bester = orte[i]; }
      }
      if (!bester || besterAbstand > 200) { throw new Error('keine Stadt in Reichweite'); }
      return { ort: bester, distKm: Math.round(besterAbstand) };
    });
  }

  function ipmaTageAus(lat, lon, anzahl) {
    var n = anzahl || 3;
    return ipmaStadt(lat, lon).then(function (r) {
      var schluessel = 'p' + r.ort.id;
      var eintrag = ipmaCache[schluessel];
      var p = eintrag && eintrag.zeit > Date.now() - 1800000 ? eintrag.p : hole(IPMA + '/forecast/meteorology/cities/daily/' + r.ort.id + '.json');
      if (!eintrag || eintrag.zeit <= Date.now() - 1800000) {
        p['catch'](function () { if (ipmaCache[schluessel] && ipmaCache[schluessel].p === p) { delete ipmaCache[schluessel]; } });
        ipmaCache[schluessel] = { zeit: Date.now(), p: p };
      }
      return p.then(function (j) {
        var liste = (j && j.data) || [];
        if (!liste.length) { throw new Error('keine Tageswerte'); }
        var tage = liste.map(function (d) {
          return {
            tag: String(d.forecastDate || ''),
            max: zahl(d.tMax),
            min: zahl(d.tMin),
            mm: null,
            p: zahl(d.precipitaProb),
            wind: null,
            code: ipmaCode(d.idWeatherType)
          };
        });
        tage.sort(function (a, b) { return a.tag < b.tag ? -1 : (a.tag > b.tag ? 1 : 0); });
        tage.forEach(function (t) { t.ort = r.ort.name; t.distKm = r.distKm; });
        return tage.slice(0, n);
      });
    });
  }

  function ipmaJetzt(lat, lon) {
    return ipmaTageAus(lat, lon, 1).then(function (tage) {
      var heute = tage[0];
      return {
        temp: null,
        gefuehlt: null,
        feuchte: null,
        wind: null,
        code: heute.code,
        mm: null,
        max: heute.max,
        min: heute.min,
        p: heute.p,
        ort: heute.ort,
        distKm: heute.distKm
      };
    });
  }

  // ---------- Met Éireann (Irland) ----------

  /* Met Éireann veroeffentlicht die Punktvorhersage (HARMONIE bis 90 h, danach
     ECMWF) als XML pro Koordinate, CORS offen, kein Key. Geliefert werden
     Temperatur, Feuchte, Wind (m/s), Niederschlag, Bewoelkung und ein
     Symbolcode (yr.no-Reihe, 1..50). */
  var METIE_CODES = {
    1: 0, 2: 1, 3: 2, 4: 3, 5: 3, 6: 3, 7: 45, 8: 80, 9: 81, 10: 82,
    11: 61, 12: 63, 13: 65, 14: 85, 15: 85, 16: 86, 17: 71, 18: 73, 19: 75,
    20: 66, 21: 68, 22: 66, 23: 68, 24: 80, 25: 95, 26: 95, 27: 68, 28: 86,
    29: 95, 30: 95, 40: 95, 41: 95, 42: 95, 43: 95, 44: 68, 45: 82,
    46: 61, 47: 63, 48: 65, 49: 65, 50: 95
  };

  function metieCode(nummer) {
    var code = METIE_CODES[parseInt(nummer, 10)];
    return code === undefined ? 3 : code;
  }

  /* Feld aus einem XML-Schnipsel (gleiches Vorgehen wie bei vedur.is: Regex
     statt DOMParser, damit das Parsen auch in node testbar bleibt). */
  function metieFeld(block, tag, attr) {
    var m = new RegExp('<' + tag + '\\b[^>]*\\b' + attr + '="([^"]*)"').exec(block);
    return m ? m[1] : '';
  }

  function metieStunden(xml) {
    var text = String(xml || '');
    var nachZeit = {}, reihenfolge = [];
    var muster = /<time\b[^>]*datatype="forecast"[^>]*>([\s\S]*?)<\/time>/g;
    var treffer;
    while ((treffer = muster.exec(text)) !== null) {
      var block = treffer[0];
      var von = /from="([^"]+)"/.exec(block);
      var ms = von ? Date.parse(von[1]) : NaN;
      if (!isFinite(ms)) { continue; }
      var e = nachZeit[ms];
      if (!e) {
        e = { t: ms, temp: null, feuchte: null, mm: null, wind: null, code: null, p: null, wolken: null };
        nachZeit[ms] = e;
        reihenfolge.push(e);
      }
      /* Met Eireann liefert je Zeitpunkt zwei <time>-Bloecke: einen mit
         Temperatur, Wind und Feuchte, einen mit Niederschlag und
         Wahrscheinlichkeit. darum zusammenfuehren statt den ersten zu nehmen. */
      var temp = zahl(metieFeld(block, 'temperature', 'value'));
      if (temp !== null && e.temp === null) { e.temp = temp; }
      var feuchte = zahl(metieFeld(block, 'humidity', 'value'));
      if (feuchte !== null && e.feuchte === null) { e.feuchte = feuchte; }
      var windMs = zahl(metieFeld(block, 'windSpeed', 'mps'));
      if (windMs !== null && e.wind === null) { e.wind = Math.round(windMs * 3.6); }
      var wolken = zahl(metieFeld(block, 'cloudiness', 'percent'));
      if (wolken !== null && e.wolken === null) { e.wolken = wolken; }
      var mm = zahl(metieFeld(block, 'precipitation', 'value'));
      if (mm !== null) { e.mm = mm; }
      var p = zahl(metieFeld(block, 'precipitation', 'probability'));
      if (p !== null) { e.p = p; }
      var symbol = metieFeld(block, 'symbol', 'number');
      if (symbol !== '' && e.code === null) { e.code = metieCode(symbol); }
    }
    var stunden = [];
    for (var i = 0; i < reihenfolge.length; i++) {
      if (reihenfolge[i].temp !== null) { stunden.push(reihenfolge[i]); }
    }
    if (!stunden.length) { throw new Error('keine Stundenwerte'); }
    return stunden;
  }

  var metieCache = {};

  function metieStundenLaden(lat, lon) {
    var schluessel = 'i' + (+lat).toFixed(3) + '|' + (+lon).toFixed(3);
    var eintrag = metieCache[schluessel];
    if (eintrag && eintrag.zeit > Date.now() - 600000) { return eintrag.p; }
    var url = METIE + '?lat=' + (+lat).toFixed(4) + ';long=' + (+lon).toFixed(4);
    var p = fetch(url, { headers: { Accept: 'text/xml, application/xml' } }).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.text();
    }).then(metieStunden);
    p['catch'](function () { if (metieCache[schluessel] && metieCache[schluessel].p === p) { delete metieCache[schluessel]; } });
    metieCache[schluessel] = { zeit: Date.now(), p: p };
    return p;
  }

  function metieJetzt(lat, lon) {
    return metieStundenLaden(lat, lon).then(function (stunden) {
      var a = stunden[jetztIndex(stunden)];
      var heute = stundenTage(stunden, 'Europe/Dublin', 1)[0] || {};
      return {
        temp: a.temp,
        gefuehlt: gefuehltAus(a.temp, a.feuchte, a.wind),
        feuchte: a.feuchte,
        wind: a.wind,
        code: a.code,
        mm: a.mm,
        max: heute.max === undefined ? null : heute.max,
        min: heute.min === undefined ? null : heute.min
      };
    });
  }

  function metieTage(lat, lon, anzahl) {
    var n = anzahl || 3;
    return metieStundenLaden(lat, lon).then(function (stunden) {
      var tage = stundenTage(stunden, 'Europe/Dublin', n + 1);
      var heute = tagInZone(Date.now(), 'Europe/Dublin');
      var abHeute = tage.filter(function (t) { return t.tag >= heute; });
      if (!abHeute.length) { throw new Error('keine Tageswerte'); }
      return abHeute.slice(0, n);
    });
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
    if (id === 'brightsky') {
      return mitRueckfall(id, brightskyJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'geosphere') {
      return mitRueckfall(id, geosphereJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'geomet') {
      return mitRueckfall(id, kanadaJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'jma') {
      return mitRueckfall(id, jmaJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'ipma') {
      return mitRueckfall(id, ipmaJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'meteireann') {
      return mitRueckfall(id, metieJetzt(lat, lon), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'meteofrance') {
      /* AROME France (1,3 km) fuer jetzt; faellt es aus, ARPEGE Europe, danach
         das Standardmodell. */
      return mitRueckfall(id, omJetzt(lat, lon, MF_AROME), function () {
        return omJetzt(lat, lon, MF_ARPEGE)['catch'](function () { return omJetzt(lat, lon, ''); });
      });
    }
    if (id === 'knmi') {
      return mitRueckfall(id, omJetzt(lat, lon, KNMI_MODELL), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'arpae') {
      return mitRueckfall(id, omJetzt(lat, lon, ARPAE_MODELL), function () { return omJetzt(lat, lon, ''); });
    }
    if (id === 'aemet') {
      return mitRueckfall(id, proxyLaden(lat, lon, 'aemet', 1).then(function (j) { return j.jetzt; }),
        function () { return omJetzt(lat, lon, ''); });
    }
    return mitRueckfall('openmeteo', omJetzt(lat, lon, ''), null);
  }

  function tage(lat, lon, cc, anzahl) {
    var id = anbieter(lat, lon, cc);
    var n = anzahl || 3;
    var ersatz = function () { return alsTagliste(omTage(lat, lon, '', n)); };
    if (id === 'nws') {
      return mitRueckfall(id, alsTagliste(nwsTage(lat, lon, n)), ersatz);
    }
    if (id === 'meteoschweiz') {
      return mitRueckfall(id, alsTagliste(omTage(lat, lon, CH_LANG, n)), ersatz);
    }
    if (id === 'vedur') {
      return mitRueckfall(id, vedurLaden(lat, lon, function (d) { return { tage: vedurTage(d, n) }; }), ersatz);
    }
    if (id === 'smhi' || id === 'fmi') {
      return mitRueckfall(id, proxyLaden(lat, lon, id, n).then(function (j) { return { tage: taglisteSaeubern(j.tage) }; }), ersatz);
    }
    if (id === 'brightsky') {
      return mitRueckfall(id, brightskyTage(lat, lon, n).then(function (t) { return { tage: taglisteSaeubern(t) }; }), ersatz);
    }
    if (id === 'geosphere') {
      return mitRueckfall(id, geosphereTage(lat, lon, n).then(function (t) { return { tage: taglisteSaeubern(t) }; }), ersatz);
    }
    if (id === 'geomet') {
      return mitRueckfall(id, kanadaTage(lat, lon, n).then(function (t) { return { tage: taglisteSaeubern(t) }; }), ersatz);
    }
    if (id === 'jma') {
      return mitRueckfall(id, jmaTage(lat, lon, n).then(function (t) { return { tage: taglisteSaeubern(t) }; }), ersatz);
    }
    if (id === 'ipma') {
      return mitRueckfall(id, ipmaTageAus(lat, lon, n).then(function (t) { return { tage: taglisteSaeubern(t) }; }), ersatz);
    }
    if (id === 'meteireann') {
      return mitRueckfall(id, metieTage(lat, lon, n).then(function (t) { return { tage: taglisteSaeubern(t) }; }), ersatz);
    }
    if (id === 'meteofrance') {
      /* AROME France reicht nur rund zwei Tage – die Tagesliste kommt aus
         ARPEGE Europe. */
      return mitRueckfall(id, alsTagliste(omTage(lat, lon, MF_ARPEGE, n)), ersatz);
    }
    if (id === 'knmi') {
      return mitRueckfall(id, alsTagliste(omTage(lat, lon, KNMI_MODELL, n)), ersatz);
    }
    if (id === 'arpae') {
      return mitRueckfall(id, alsTagliste(omTage(lat, lon, ARPAE_MODELL, n)), ersatz);
    }
    if (id === 'aemet') {
      return mitRueckfall(id, proxyLaden(lat, lon, 'aemet', n).then(function (j) { return { tage: taglisteSaeubern(j.tage) }; }), ersatz);
    }
    return mitRueckfall('openmeteo', alsTagliste(omTage(lat, lon, '', n)), null);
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
    vedurAusXml: vedurStunden,
    jmaGebiete: JMA_GEBIETE,
    jmaAusJson: jmaTageAus,
    ipmaCodes: IPMA_CODES,
    metieAusXml: metieStunden,
    brightskySymbol: brightskyCode,
    codeAusBewoelkung: codeAusBewoelkung,
    kanadaDatum: kanadaDatum,
    tagInZone: tagInZone,
    taglisteSaeubern: taglisteSaeubern
  };
})(window);
