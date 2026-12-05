/* navi-suche.js – globale Seiten-Suche in der Top-Navigation (Lupe rechts in der Navi-Leiste).
   Wird von js/navi.js lazy nachgeladen und baut in jedes <navi> einen Such-Button mit
   Dropdown ein. Durchsucht einen statischen Index aller Inhaltsseiten (SUCHE_INDEX unten) –
   rein clientseitig, offline nutzbar, kein Netzwerk (CSP-sicher: script-src 'self').
   Fuzzy: Tippfehler-tolerant via Damerau-Levenshtein auf normalisierten Tokens
   (ä→a, ö→o, ü→u, ß→ss), dazu Substring-/Präfix-Treffer. Tastatur: "/" oder Strg+K oeffnet,
   Pfeile + Enter waehlen, Esc schliesst. */
(function (root) {
  'use strict';

  /* Statischer Suchindex aller Inhaltsseiten (href relativ zum Site-Root; t=Titel, d=Beschreibung, kw=Stichworte) */
  var SUCHE_INDEX = [
    { href: 'index.html', t: '\u00dcbersicht', d: 'Alle Tools im \u00dcberblick', kw: 'ubersicht uebersicht hub start alle tools home' },
    { href: 'notfallblatt.html', t: 'Notfallblatt', d: 'Arbeitsauftrag & Notfallkarte (Suva 88216/88217) \u2013 drucken / PDF', kw: 'notfallblatt notfall karte notfallkarte rettung einsatz suva 88216 88217 arbeitsauftrag drucken pdf formular' },
    { href: 'koordinaten/', t: 'Koordinaten', d: 'Umrechnen (LV95, GPS, UTM, MGRS \u2026) + Foto-Stapel \u2192 GPX-Route', kw: 'koordinaten konverter lv95 gps wgs84 utm mgrs mercator umrechnen konvertieren foto stapel exif gpx route batch garmin swiss grid' },
    { href: 'gpx-reduce.html', t: 'GPX reduzieren', d: 'Zu viele Punkte f\u00fcrs Garmin? Douglas-Peucker, GPX-Typ w\u00e4hlbar, mit Karte', kw: 'gpx reduzieren garmin gaia douglas peucker limit toleranz track route rte waypoints punkte karte leaflet openstreetmap export start ziel hoehe zeit' },
    { href: 'koordinaten-lernen.html', t: 'Koordinaten lernen', d: 'Genauigkeit, Trainer, Plausi-Check, Deklination & Vorlesen', kw: 'koordinaten lernen ueben trainer quiz genauigkeit meter dezimalstellen lv95 wgs84 plausibilitaet deklination missweisung kompass funk vorlesen readback wmm magnetisch' },
    { href: 'gefahrenermittlung.html', t: 'Gefahrenermittlung', d: 'Check vor Arbeitsbeginn \u2013 kritische Punkte, Freigabe, Druck/PDF', kw: 'gefahrenermittlung gefahr check vor ort einsatz sicherheit arbeitsbeginn psa motorsaege kettenbremse baum beurteilung stand bruchsicherheit notfallkonzept absperrung freigabe stop kritisch drucken pdf suva' },
    { href: 'schweizer-orte-usa.html', t: 'USA-Karte: Orte mit Schweizer Bezug', d: 'New Bern, New Glarus, Helvetia, Tell City & mehr \u2013 Stecknadeln, Koordinaten-Tabelle', kw: 'schweiz usa karte orte new bern new glarus helvetia tell city bern koordinaten stecknadel karte usa schweizer bezug wgs84' },
    { href: 'sonne-mond.html', t: 'Sonne & Mond', d: 'Auf-/Untergang, Goldene & Blaue Stunde, Mondphase \u2013 lokal gerechnet', kw: 'sonne mond sonnenstand aufgang untergang goldene blaue stunde mondphase milchstrasse fotografie datum ort zeitzone' },
    { href: 'foto-konv.html', t: 'Foto konvertieren', d: 'Format & Gr\u00f6sse \u00e4ndern (JPEG/PNG/WebP), RAW via Vorschau-JPEG \u2013 lokal', kw: 'foto konvertieren bild konverter jpeg png webp raw dng gr\u00f6sse groesse aendern umwandeln format lokal skalieren' },
    { href: 'bokeh.html', t: 'Sch\u00e4rfentiefe & Bokeh', d: 'Blende & Abstand \u2192 Sch\u00e4rfezone, Unsch\u00e4rfe, Bokeh \u2013 45+ Objektive', kw: 'bokeh schaerfentiefe dof blende abstand objektiv linse unschaerfe unscharf fokus sensor hyperfokus' },
    { href: 'reitplatz.html', t: 'Reitplatz & Blende', d: 'Dressurplatz-Foto mit interaktivem Blenden-Regler f/1.4\u2013f/16', kw: 'reitplatz dressurplatz pferd reiterin samtkappe blende fotoapparat blitz scharf unscharf' },
    { href: 'foto-theorie.html', t: 'Belichtung (Foto-Theorie)', d: 'Belichtungsdreieck \u2013 Blende, Verschlusszeit, ISO verst\u00e4ndlich erkl\u00e4rt', kw: 'foto theorie belichtung belichtungsdreieck blende diafragma verschlusszeit zeit sluiter iso iso-wert lichtempfindlichkeit sensor rauschen grundlagen fotografieren sunny16 reziprozitaet' },
    { href: 't-stop.html', t: 'T-Stop', d: 'f-Nummer vs T-Stop (Film): Transmission & Lichtverlust, Mini-Rechner', kw: 't-stop tstop film video kino f-nummer f-stop blende transmission tau lichtverlust ev 180-regel cinema objektiv' },
    { href: 'weissabgleich.html', t: 'Weissabgleich', d: 'Farbtemperatur in Kelvin, WB-Modi & Presets, Goldene & Blaue Stunde', kw: 'weissabgleich white balance kelvin farbtemperatur licht farbe sonne wolke schatten blitz graue karte goldene stunde blaue stunde' },
    { href: 'belichtungsmessung.html', t: 'Belichtung messen', d: 'Messmodi (Matrix/Spot) & Belichtungskorrektur \u00b1EV \u2013 mit Histogramm/ETTR', kw: 'belichtungsmessung messmodi matrix mittenbetont spot ev belichtungskorrektur histogramm ettr gegenlicht schnee' },
    { href: 'fokus.html', t: 'Fokus', d: 'AF-S / AF-C / MF, Fokusfeld, Augenerkennung, Hyperfokus', kw: 'fokus af-s af-c af-a mf autofocus fokusfeld augenerkennung backbutton hyperfokus hyperfokal schaerfentiefe bokeh' },
    { href: 'blitz-verschluss.html', t: 'Blitz & Verschluss', d: 'Leitzahl GN = Blende \u00d7 m (Rechner), X-Sync, Rolling Shutter, IBIS 1/f', kw: 'blitz leitzahl gn number guide ttl x-sync synchronzeit verschluss zentral schlitz elektronisch rolling shutter bildstabilisierung ibis 1/brennweite stativ' },
    { href: 'komposition.html', t: 'Komposition', d: 'Drittel-Regel mit Bildbeispiel, Linien, Symmetrie, Negativraum', kw: 'komposition kadrage bildaufbau drittel regel goldener schnitt fuehrungslinien symmetrie negativraum vorgrund hochformat querformat' },
    { href: 'raw-jpeg.html', t: 'RAW vs JPEG', d: 'Dynamikumfang, 8/16-bit, WB nachtr\u00e4glich \u2013 wann was reicht', kw: 'raw jpeg dng dynamikumfang bitrate 8bit 16bit 14bit 12bit weissabgleich nachtraeglich konvertieren foto-konv histogram clipping' },
    { href: 'ort-db-editor.html', t: 'Ort-Datenbank', d: 'Offline-Ortsnamen (GeoNames) suchen, bearbeiten, exportieren', kw: 'ort datenbank editor geonames ortsnamen offline sql csv export localstorage' },
    { href: 'koordinaten/datenschutz.html', t: 'Datenschutz', d: 'Was lokal gespeichert wird \u2013 und was nicht', kw: 'datenschutz privacy localstorage cookies server daten uebertragung' },
    { href: 'impressum.html', t: 'Impressum', d: 'Impressum & Kontakt', kw: 'impressum kontakt haftung adresse' }
  ];

  var DE = {
    naviSucheBtn: 'Suche \u00f6ffnen',
    naviSuchePh: 'Suchen \u2026',
    naviSucheLeer: 'Keine Treffer.'
  };

  var SPRACHE_KEY = 'notfallblatt.sprache';
  var NAVI_LANGS = ['de', 'fr', 'it', 'es', 'pt'];

  function gespeicherteSprache() {
    try {
      var v = localStorage.getItem(SPRACHE_KEY);
      if (v && NAVI_LANGS.indexOf(v) !== -1) return v;
    } catch (e) { /* localStorage nicht verfuegbar */ }
    return 'de';
  }

  function t(key) {
    if (root && root.Polylingo && typeof root.Polylingo.t === 'function') {
      var s = root.Polylingo.t(key);
      if (s && s !== key) return s;
    }
    var lang = gespeicherteSprache();
    var eintrag = root && root.NOTFALL_TEXTE && root.NOTFALL_TEXTE[lang];
    if (eintrag && eintrag.texte && eintrag.texte[key] !== undefined) return eintrag.texte[key];
    return DE[key] || key;
  }

  /* Normalisierung: lowercase, Umlaute falten (ae/oe/ue would break "grosse" vs "grösse" -> use a/o/u), ß→ss */
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/\u00df/g, 'ss')
      .replace(/\u00e4/g, 'a').replace(/\u00f6/g, 'o').replace(/\u00fc/g, 'u')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/^\s+|\s+$/g, '');
  }

  /* Damerau-Levenshtein (optimal string alignment) – Transpositionen zaehlen als 1 Fehler */
  function distOSA(a, b) {
    var m = a.length, n = b.length, i, j;
    if (!m) return n;
    if (!n) return m;
    var d = [];
    for (i = 0; i <= m; i++) { d[i] = [i]; }
    for (j = 0; j <= n; j++) { d[0][j] = j; }
    for (i = 1; i <= m; i++) {
      for (j = 1; j <= n; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[m][n];
  }

  /* Bester Score eines Query-Tokens gegen eine Wortliste: exakt > Präfix > Substring > fuzzy */
  function wortScore(q, worte) {
    var best = 0, maxD = q.length <= 4 ? 1 : 2, i, w, d;
    for (i = 0; i < worte.length; i++) {
      w = worte[i];
      if (!w) continue;
      if (w === q) {
        best = Math.max(best, 100);
      } else if (w.indexOf(q) === 0) {
        best = Math.max(best, 85 - (w.length - q.length));
      } else if (q.length >= 3 && w.indexOf(q) !== -1) {
        best = Math.max(best, 60);
      } else if (Math.abs(w.length - q.length) <= maxD) {
        d = distOSA(q, w);
        if (d <= maxD) best = Math.max(best, 55 - 2 * d);
      }
    }
    return best;
  }

  /* Alle Query-Tokens muessen matchen (UND); Gewichtung: Titel > Stichworte > Beschreibung */
  function eintragScore(tokens, e) {
    var titel = norm(e.t).split(' ');
    var kw = norm(e.kw).split(' ');
    var desc = norm(e.d).split(' ');
    var score = 0, i, s;
    for (i = 0; i < tokens.length; i++) {
      s = wortScore(tokens[i], titel) * 3 + wortScore(tokens[i], kw) * 2 + wortScore(tokens[i], desc);
      if (!s) return 0;
      score += s;
    }
    if (norm(e.t).indexOf(tokens.join(' ')) !== -1) score += 40;
    return score;
  }

  function suchen(query, index, limit) {
    var q = norm(query);
    if (!q) return [];
    var tokens = q.split(' ');
    var res = [], i;
    for (i = 0; i < index.length; i++) {
      var s = eintragScore(tokens, index[i]);
      if (s > 0) res.push({ e: index[i], s: s });
    }
    res.sort(function (a, b) { return b.s - a.s || a.e.t.length - b.e.t.length; });
    return res.slice(0, limit || 8).map(function (r) { return r.e; });
  }

  /* Basis-URL des Site-Roots (gleich wie in navi.js: koordinaten/-Seiten liegen eine Ebene tiefer) */
  function basisUrl() {
    try {
      if (document.currentScript && document.currentScript.src) {
        return new URL('../', document.currentScript.src).href;
      }
    } catch (e) { /* weiter mit location */ }
    if (location.pathname.indexOf('/koordinaten/') !== -1) return new URL('../', location.href).href;
    return new URL('./', location.href).href;
  }

  function highlight(titel, q) {
    var frag = document.createDocumentFragment();
    var raw = String(q || '').replace(/^\s+|\s+$/g, '');
    var i = raw ? titel.toLowerCase().indexOf(raw.toLowerCase()) : -1;
    if (i >= 0) {
      frag.appendChild(document.createTextNode(titel.slice(0, i)));
      var m = document.createElement('mark');
      m.textContent = titel.slice(i, i + raw.length);
      frag.appendChild(m);
      frag.appendChild(document.createTextNode(titel.slice(i + raw.length)));
    } else {
      frag.appendChild(document.createTextNode(titel));
    }
    return frag;
  }

  var listIdCounter = 0;

  function bauen(inner) {
    if (inner.querySelector('.navi-suche')) return;
    var base = basisUrl();
    var listId = 'navi-suche-liste-' + (++listIdCounter);

    var wrap = document.createElement('div');
    wrap.className = 'navi-suche';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'navi-suche-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.textContent = '\ud83d\udd0d';

    var panel = document.createElement('div');
    panel.className = 'navi-suche-panel';
    panel.hidden = true;

    var input = document.createElement('input');
    input.type = 'search';
    input.className = 'navi-suche-input';
    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-activedescendant', '');

    var liste = document.createElement('ul');
    liste.className = 'navi-suche-ergebnisse';
    liste.id = listId;
    liste.setAttribute('role', 'listbox');

    var leer = document.createElement('p');
    leer.className = 'navi-suche-leer';
    leer.hidden = true;

    panel.appendChild(input);
    panel.appendChild(liste);
    panel.appendChild(leer);
    wrap.appendChild(btn);
    wrap.appendChild(panel);
    inner.insertBefore(wrap, inner.querySelector('.navi-schrift'));

    var aktIdx = -1;

    function texteSetzen() {
      btn.setAttribute('aria-label', t('naviSucheBtn'));
      btn.setAttribute('title', t('naviSucheBtn') + ' ( / )');
      input.setAttribute('aria-label', t('naviSucheBtn'));
      input.placeholder = t('naviSuchePh');
      leer.textContent = t('naviSucheLeer');
    }

    function schliessen(fokusZurueck) {
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      input.setAttribute('aria-expanded', 'false');
      btn.classList.remove('aktiv');
      if (fokusZurueck) btn.focus();
    }

    function oeffnen() {
      panel.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-expanded', 'true');
      btn.classList.add('aktiv');
      rendern();
      input.focus();
    }

    function optionen() {
      return liste.querySelectorAll('a');
    }

    function aktSetzen(idx) {
      var opts = optionen();
      if (!opts.length) { aktIdx = -1; input.setAttribute('aria-activedescendant', ''); return; }
      if (idx < 0) idx = opts.length - 1;
      if (idx >= opts.length) idx = 0;
      aktIdx = idx;
      for (var i = 0; i < opts.length; i++) opts[i].classList.toggle('aktiv', i === idx);
      input.setAttribute('aria-activedescendant', opts[idx].id);
      opts[idx].scrollIntoView({ block: 'nearest' });
    }

    function rendern() {
      var q = input.value;
      var res = suchen(q, SUCHE_INDEX, 8);
      liste.textContent = '';
      aktIdx = -1;
      input.setAttribute('aria-activedescendant', '');
      for (var i = 0; i < res.length; i++) {
        (function (e, i) {
          var li = document.createElement('li');
          var a = document.createElement('a');
          a.href = new URL(e.href, base).href;
          a.id = listId + '-' + i;
          a.setAttribute('role', 'option');
          var ts = document.createElement('span');
          ts.className = 'ns-t';
          ts.appendChild(highlight(e.t, q));
          var ds = document.createElement('span');
          ds.className = 'ns-d';
          ds.textContent = e.d;
          a.appendChild(ts);
          a.appendChild(ds);
          li.appendChild(a);
          liste.appendChild(li);
        })(res[i], i);
      }
      leer.hidden = !(q.replace(/^\s+|\s+$/g, '') && !res.length);
    }

    btn.addEventListener('click', function () {
      if (panel.hidden) oeffnen(); else schliessen(false);
    });
    input.addEventListener('input', rendern);
    input.addEventListener('focus', function () { if (!panel.hidden) rendern(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); aktSetzen(aktIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); aktSetzen(aktIdx - 1); }
      else if (e.key === 'Enter') {
        var opts = optionen();
        if (aktIdx >= 0 && opts[aktIdx]) { e.preventDefault(); opts[aktIdx].click(); }
      } else if (e.key === 'Escape') { e.preventDefault(); schliessen(true); }
    });
    document.addEventListener('click', function (e) {
      if (!panel.hidden && !wrap.contains(e.target)) schliessen(false);
    });
    document.addEventListener('keydown', function (e) {
      var ziel = e.target;
      var tippt = ziel && (ziel.tagName === 'INPUT' || ziel.tagName === 'TEXTAREA' || ziel.tagName === 'SELECT' || ziel.isContentEditable);
      if (tippt) return;
      if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        if (panel.hidden) { e.preventDefault(); oeffnen(); }
      }
    });
    document.addEventListener('spracheGeaendert', function () { texteSetzen(); rendern(); });

    texteSetzen();
  }

  function init(versuch) {
    var inners = document.querySelectorAll('navi .navi-inner');
    if (!inners.length) {
      if (versuch < 50) setTimeout(function () { init(versuch + 1); }, 100);
      return;
    }
    for (var i = 0; i < inners.length; i++) bauen(inners[i]);
  }

  if (root) root.NaviSuche = { suchen: suchen, norm: norm, index: SUCHE_INDEX };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { init(0); });
    } else {
      init(0);
    }
  }
})(typeof window !== 'undefined' ? window : null);
