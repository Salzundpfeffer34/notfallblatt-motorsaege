/* <navi navi> … </navi> – zentrale Top-Navigation auf allen Seiten. CSS siehe css/navi.css.
   Das Navi-Markup (Mega-Menues mit Icon + Titel + Beschreibung) steht statisch im HTML
   innerhalb von <navi>; dieses Skript ergaenzt nur: i18n (data-navi-Attribute an den
   Text-Elementen), Menue-Verhalten der <details>, Schriftgroesse (A-/A/A+), volle Breite
   (Body-Padding), Leistenhoehe (--navi-hoehe). Fallback: ein leeres <navi> wird komplett aufgebaut. */
(function () {
  'use strict';

  var GRUPPEN = [
    { key: 'hubGrpEinsatz', items: [
      { href: 'notfallblatt.html', key: 'naviNotfallblatt', desc: 'naviNotfallblattD', icon: 'img/motorsaege.svg' },
      { href: 'koordinaten/', key: 'naviKoordinaten', desc: 'hubC2d', icon: '📍' },
      { href: 'gpx-reduce.html', key: 'naviGpx', desc: 'hubC3d', icon: '🗺️' },
      { href: 'koordinaten-lernen.html', key: 'naviKoLernen', desc: 'naviKoLernenD', icon: 'img/koordinaten-lernen.svg' }
    ]},
    { key: 'hubGrpFoto', items: [
      { href: 'sonne-mond.html', key: 'naviSonneMond', desc: 'hubC4d', icon: 'img/sonne-mond.svg' },
      { href: 'foto-konv.html', key: 'naviFotoKonv', desc: 'naviFotoKonvD', icon: '📷' },
      { href: 'bokeh.html', key: 'naviBokeh', desc: 'hubC5d', icon: '🎯' },
      { href: 'reitplatz.html', key: 'naviReitplatz', desc: 'naviReitplatzD', icon: 'img/reithelm-icon.webp' },
      { href: 'foto-theorie.html', key: 'naviFotoTheorie', desc: 'naviFotoTheorieD', icon: '\ud83d\udcd6' },
      { href: 't-stop.html', key: 'naviTStop', desc: 'naviTStopD', icon: '\ud83c\udfa5' },
      { href: 'weissabgleich.html', key: 'naviWeissabgleich', desc: 'naviWeissabgleichD', icon: '\ud83c\udfa8' },
      { href: 'belichtungsmessung.html', key: 'naviBelMess', desc: 'naviBelMessD', icon: '\u2696\ufe0f' },
      { href: 'fokus.html', key: 'naviFokus', desc: 'naviFokusD', icon: '\ud83d\udd0d' },
      { href: 'blitz-verschluss.html', key: 'naviBlitz', desc: 'naviBlitzD', icon: '\u26a1' },
      { href: 'komposition.html', key: 'naviKomp', desc: 'naviKompD', icon: '\ud83d\uddbc\ufe0f' },
      { href: 'raw-jpeg.html', key: 'naviRaw', desc: 'naviRawD', icon: '\ud83d\udcbe' }
    ]},
    { key: 'hubGrpSonst', items: [
      { href: 'preisrechner.php', key: 'naviPreisrechner', desc: 'naviPreisrechnerD', icon: '🧮' },
      { href: 'ort-db-editor.html', key: 'naviOrtDb', desc: 'hubC6d', icon: '🗄️' },
      { href: 'koordinaten/datenschutz.html', key: 'naviDatenschutz', desc: 'hubC7d', icon: '🔒' }
    ]}
  ];

  var DE = {
    naviLabel: 'Hauptnavigation',
    naviMarke: 'Notfallblatt & Werkzeuge',
    hubGrpEinsatz: 'Einsatz & Rettung',
    hubGrpFoto: 'Planung & Fotografie',
    hubGrpSonst: 'Werkzeuge & Info',
    naviNotfallblatt: 'Notfallblatt',
    naviKoordinaten: 'Koordinaten',
    naviGpx: 'GPX reduzieren',
    naviKoLernen: 'Koordinaten lernen',
    naviKoLernenD: 'Genauigkeit, Trainer, Plausi-Check, Deklination & Vorlesen',
    naviSonneMond: 'Sonne & Mond',
    naviFotoKonv: 'Foto konvertieren',
    naviBokeh: 'Bokeh',
    naviReitplatz: 'Reitplatz',
    naviFotoTheorie: 'Foto-Theorie',
    naviFotoTheorieD: 'Belichtungsdreieck: Blende, Verschlusszeit & ISO',
    naviTStop: 'T-Stop',
    naviTStopD: 'f-Nummer vs T-Stop (Film): Transmission & Lichtverlust',
    naviWeissabgleich: 'Wei\xdfabgleich',
    naviWeissabgleichD: 'Farbtemperatur in Kelvin, WB-Modi & Presets',
    naviBelMess: 'Belichtung messen',
    naviBelMessD: 'Messmodi (Matrix/Spot) & Belichtungskorrektur \xb1EV',
    naviFokus: 'Fokus',
    naviFokusD: 'AF-S / AF-C / MF, Fokusfeld, Hyperfokus',
    naviBlitz: 'Blitz & Verschluss',
    naviBlitzD: 'Leitzahl-Rechner, TTL, X-Sync, Stabilisierung 1/f',
    naviKomp: 'Komposition',
    naviKompD: 'Drittel-Regel, F\xfchrungslinien, Negativraum',
    naviRaw: 'RAW vs JPEG',
    naviRawD: 'Dynamikumfang, 8/16-bit, WB nachtr\xe4glich',
    hubFooter: 'Alle Angaben ohne Gewähr – Verwendung auf eigene Gefahr. Alle Tools laufen lokal im Browser und sind offline nutzbar.',
    btnUebersicht: '⌂ Übersicht',
    datenschutzLink: 'Datenschutz',
    suvaHinweis: 'Dieses Blatt ersetzt keine Ausbildung bzw. Sicherheitsunterweisung nach Suva-Vorgaben.',
    naviPreisrechner: 'Einstandspreis',
    naviPreisrechnerD: 'Preis → Rabatte → MwSt → CHF, inkl. Währungsrechner',
    naviOrtDb: 'Ort-DB',
    naviDatenschutz: 'Datenschutz',
    naviNotfallblattD: 'Arbeitsauftrag & Notfallkarte – drucken / PDF',
    hubC2d: 'Umrechnen (LV95, GPS, UTM, MGRS …) + Foto-Stapel → GPX-Route',
    hubC3d: 'Zu viele Punkte fürs Garmin? Douglas-Peucker, GPX-Type wählbar, mit Karte',
    hubC4d: 'Auf-/Untergang, Goldene & Blaue Stunde, Mondphase – lokal gerechnet',
    naviFotoKonvD: 'Format & Grösse ändern (JPEG/PNG/WebP), RAW via Vorschau-JPEG – lokal im Browser',
    hubC5d: 'Blende & Abstand → Schärfezone, Unschärfe, Bokeh – 45+ Objektive',
    hubC6d: 'Offline-Ortsnamen (GeoNames) suchen, bearbeiten, exportieren',
    hubC7d: 'Was lokal gespeichert wird – und was nicht',
    naviReitplatzD: 'Dressurplatz-Foto mit interaktivem Blenden-Regler f/1.4–f/16'
  };

  /* Basis-URL des Repo-Roots aus der eigenen Script-URL (nur fuer den Fallback-Aufbau) */
  var BASE = null;
  try {
    if (document.currentScript && document.currentScript.src) {
      BASE = new URL('../', document.currentScript.src).href;
    }
  } catch (e) { BASE = null; }

  function basisUrl() {
    if (BASE) return BASE;
    if (location.pathname.indexOf('/koordinaten/') !== -1) return new URL('../', location.href).href;
    return new URL('./', location.href).href;
  }

  /* Gemeinsamer Sprach-Key auf allen Seiten; Texte de/fr/it/es/pt */
  var SPRACHE_KEY = 'notfallblatt.sprache';
  var NAVI_LANGS = ['de', 'fr', 'it', 'es', 'pt', 'en'];

  function gespeicherteSprache() {
    try {
      var v = localStorage.getItem(SPRACHE_KEY);
      if (v && NAVI_LANGS.indexOf(v) !== -1) return v;
    } catch (e) { /* localStorage nicht verfuegbar */ }
    return 'de';
  }

  function t(key) {
    if (window.Polylingo && typeof window.Polylingo.t === 'function') {
      var s = window.Polylingo.t(key);
      if (s && s !== key) return s;
    }
    var lang = gespeicherteSprache();
    var eintrag = window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang];
    if (eintrag && eintrag.texte && eintrag.texte[key] !== undefined) return eintrag.texte[key];
    return DE[key] || key;
  }

  /* texte-<lang>.js lazy nachladen (auch auf Seiten ohne polylingo.js) und dann neu rendern */
  function texteLadenUndRendern() {
    var lang = gespeicherteSprache();
    var rendern = function () {
      if (document.readyState !== 'loading') alleRendern();
    };
    if (lang === 'de') { rendern(); return; }
    if (window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang]) { rendern(); return; }
    try {
      var sc = document.createElement('script');
      sc.src = new URL('js/texte-' + lang + '.js', basisUrl()).href;
      sc.onload = function () {
        if (window.NOTFALL_TEXTE && window.NOTFALL_TEXTE[lang]) rendern();
      };
      document.head.appendChild(sc);
    } catch (e) { /* Fallback: Deutsch */ }
  }

  /* Globale Navi-Suche (js/navi-suche.js) lazy nachladen – ein Script-Tag, auf allen Seiten gleich */
  function sucheLaden() {
    if (window.NaviSuche || document.querySelector('script[data-navi-suche]')) { return; }
    try {
      var sc = document.createElement('script');
      sc.src = new URL('js/navi-suche.js', basisUrl()).href;
      sc.setAttribute('data-navi-suche', '');
      sc.defer = true;
      document.head.appendChild(sc);
    } catch (e) { /* Suche ist optional */ }
  }

  /* Live-Sync zwischen offenen Tabs: Sprache in einem Tab geaendert -> hier neu rendern */
  window.addEventListener('storage', function (e) {
    if (e.key === SPRACHE_KEY) texteLadenUndRendern();
  });

  function normPfad(p) {
    return p.replace(/\/index\.html$/, '/');
  }

  function istAktiv(base, href) {
    try {
      return normPfad(new URL(href, base).pathname) === normPfad(location.pathname);
    } catch (e) {
      return false;
    }
  }

  function hatNavi(el) {
    return !!(el.querySelector && el.querySelector('nav.navi-bar'));
  }

  function uebersetzen(root) {
    if (!root.querySelectorAll) return;
    var els = root.querySelectorAll('[data-navi]');
    for (var i = 0; i < els.length; i++) {
      els[i].textContent = t(els[i].getAttribute('data-navi'));
    }
  }

  function hoeheSetzen() {
    var els = document.querySelectorAll('navi');
    var h = 0;
    for (var i = 0; i < els.length; i++) h = Math.max(h, els[i].offsetHeight || 0);
    if (h && document.documentElement) {
      document.documentElement.style.setProperty('--navi-hoehe', h + 'px');
    }
  }

  /* Body-Einrueckung (z. B. padding 0 16px) ausgleichen + Marker-Klasse + Leistenhoehe */
  function anpassen(el) {
    if (window.getComputedStyle && document.body) {
      var cs = getComputedStyle(document.body);
      var pl = parseFloat(cs.paddingLeft) || 0;
      var pr = parseFloat(cs.paddingRight) || 0;
      if (pl) el.style.marginLeft = (-pl) + 'px';
      if (pr) el.style.marginRight = (-pr) + 'px';
    }
    if (document.body) document.body.classList.add('hat-navi');
    hoeheSetzen();
  }

  /* Fallback: leeres <navi> komplett aufbauen (Mega-Menues mit Icon + Titel + Beschreibung) */
  function aufbauen(el) {
    var base = basisUrl();
    el.textContent = '';
    var nav = document.createElement('nav');
    nav.className = 'navi-bar';
    nav.setAttribute('aria-label', t('naviLabel'));
    var inner = document.createElement('div');
    inner.className = 'navi-inner';
    var brand = document.createElement('a');
    brand.className = 'navi-brand';
    brand.href = new URL('index.html', base).href;
    if (istAktiv(base, 'index.html')) {
      brand.classList.add('aktiv');
      brand.setAttribute('aria-current', 'page');
    }
    var icon = document.createElement('img');
    icon.src = new URL('img/motorsaege.svg', base).href;
    icon.alt = '';
    icon.width = 26;
    icon.height = 26;
    var brandText = document.createElement('span');
    brandText.setAttribute('data-navi', 'naviMarke');
    brandText.textContent = t('naviMarke');
    brand.appendChild(icon);
    brand.appendChild(brandText);
    var ul = document.createElement('ul');
    ul.className = 'navi-links';
    for (var g = 0; g < GRUPPEN.length; g++) {
      var gruppe = GRUPPEN[g];
      var li = document.createElement('li');
      li.className = 'navi-gruppe';
      var details = document.createElement('details');
      var summary = document.createElement('summary');
      summary.setAttribute('data-navi', gruppe.key);
      summary.textContent = t(gruppe.key);
      var um = document.createElement('ul');
      um.className = 'navi-untermenu';
      var gruppeAktiv = false;
      for (var i = 0; i < gruppe.items.length; i++) {
        var e = gruppe.items[i];
        var li2 = document.createElement('li');
        var a = document.createElement('a');
        a.href = new URL(e.href, base).href;
        if (istAktiv(base, e.href)) {
          a.classList.add('aktiv');
          a.setAttribute('aria-current', 'page');
          gruppeAktiv = true;
        }
        var ic = document.createElement('span');
        ic.className = 'navi-ic';
        if (e.icon.indexOf('img/') === 0) {
          var im = document.createElement('img');
          im.src = new URL(e.icon, base).href;
          im.alt = '';
          ic.appendChild(im);
        } else {
          ic.textContent = e.icon;
        }
        var tx = document.createElement('span');
        tx.className = 'navi-tx';
        var tEl = document.createElement('span');
        tEl.className = 'navi-t';
        tEl.setAttribute('data-navi', e.key);
        tEl.textContent = t(e.key);
        var dEl = document.createElement('span');
        dEl.className = 'navi-d';
        dEl.setAttribute('data-navi', e.desc);
        dEl.textContent = t(e.desc);
        tx.appendChild(tEl);
        tx.appendChild(dEl);
        a.appendChild(ic);
        a.appendChild(tx);
        li2.appendChild(a);
        um.appendChild(li2);
      }
      if (gruppeAktiv) summary.classList.add('aktiv');
      details.appendChild(summary);
      details.appendChild(um);
      li.appendChild(details);
      ul.appendChild(li);
    }
    /* Sprachmenue: auf Seiten mit leerem <navi> gab es bisher GAR KEINS - die Sprache
       liess sich dort nur ueber eine andere Seite setzen. Englisch erscheint nur, wenn
       die Seite es anbietet (<html data-lang-en>, z. B. die beiden Ort-Suche-Seiten). */
    var spracheGruppe = document.createElement('div');
    spracheGruppe.className = 'navi-sprache';
    var spracheLabel = document.createElement('label');
    spracheLabel.setAttribute('for', 'spracheSelect');
    spracheLabel.textContent = '\uD83C\uDF10';
    var spracheAuswahl = document.createElement('select');
    spracheAuswahl.id = 'spracheSelect';
    var sprachNamen = [['de', 'Deutsch'], ['fr', 'Français'], ['it', 'Italiano'], ['es', 'Español'], ['pt', 'Português']];
    if (document.documentElement.hasAttribute('data-lang-en')) { sprachNamen.push(['en', 'English']); }
    for (var sN = 0; sN < sprachNamen.length; sN++) {
      var opt = document.createElement('option');
      opt.value = sprachNamen[sN][0];
      opt.textContent = sprachNamen[sN][1];
      spracheAuswahl.appendChild(opt);
    }
    spracheAuswahl.value = gespeicherteSprache();
    spracheAuswahl.addEventListener('change', function () {
      var neu = this.value;
      if (window.Polylingo && typeof window.Polylingo.setzeSprache === 'function') {
        window.Polylingo.setzeSprache(neu);
      } else {
        try { localStorage.setItem(SPRACHE_KEY, neu); } catch (e) { /* egal */ }
        location.reload();
      }
    });
    spracheGruppe.appendChild(spracheLabel);
    spracheGruppe.appendChild(spracheAuswahl);

    var schrift = document.createElement('div');
    schrift.className = 'navi-schrift';
    schrift.setAttribute('role', 'group');
    schrift.setAttribute('aria-label', 'Schriftgrösse');
    var fontDefs = [
      ['-1', 'Schrift verkleinern', 'A−'],
      ['0', 'Schrift zurücksetzen', 'A'],
      ['1', 'Schrift vergrössern', 'A+']
    ];
    for (var f = 0; f < fontDefs.length; f++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-font', fontDefs[f][0]);
      b.setAttribute('aria-label', fontDefs[f][1]);
      b.setAttribute('title', fontDefs[f][1]);
      b.textContent = fontDefs[f][2];
      if (fontDefs[f][0] === '0') b.classList.add('aktiv');
      schrift.appendChild(b);
    }
    var thema = document.createElement('button');
    thema.type = 'button';
    thema.className = 'navi-thema';
    thema.setAttribute('data-theme-schalter', '');
    thema.setAttribute('aria-pressed', 'true');
    thema.setAttribute('aria-label', 'Dark Mode ausschalten');
    thema.setAttribute('title', 'Dark Mode ausschalten');
    thema.hidden = true;
    thema.textContent = '\uD83C\uDF19';
    inner.appendChild(brand);
    inner.appendChild(ul);
    inner.appendChild(spracheGruppe);
    inner.appendChild(schrift);
    inner.appendChild(thema);
    nav.appendChild(inner);
    el.appendChild(nav);
    /* theme.js setzt Sichtbarkeit/Symbol/Beschriftung des Schalters */
    if (window.Theme && window.Theme.aktualisieren) { window.Theme.aktualisieren(); }
  }

  function render(el) {
    if (!el._gerettet && !hatNavi(el)) {
      el._gerettet = true;
      /* Falls als <navi navi/> (selbstschliessend) geschrieben: folgende Geschwister wieder aus dem Element retten */
      if (el.parentNode) {
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el.nextSibling);
      }
    }
    if (!hatNavi(el)) aufbauen(el);
    uebersetzen(el);
    anpassen(el);
    fontButtonsBinden(el);
    hoverBinden(el);
  }

  /* Body-Einrueckung bei <fuss> ausgleichen (wie bei <navi>), damit der Footer vollbreit ist */
  function fussBreite(el) {
    if (window.getComputedStyle && document.body) {
      var cs = getComputedStyle(document.body);
      var pl = parseFloat(cs.paddingLeft) || 0;
      var pr = parseFloat(cs.paddingRight) || 0;
      if (pl) el.style.marginLeft = (-pl) + 'px';
      if (pr) el.style.marginRight = (-pr) + 'px';
    }
  }

  function alleRendern() {
    var els = document.querySelectorAll('navi');
    for (var i = 0; i < els.length; i++) render(els[i]);
    var fussEls = document.querySelectorAll('fuss');
    for (var j = 0; j < fussEls.length; j++) fussBreite(fussEls[j]);
    uebersetzen(document); /* i18n auch fuer den Footer ([data-navi] im ganzen Dokument) */
  }

  /* Schriftgroesse (A-/A/A+) – skaliert html{font-size}, alle em-basierten Groessen folgen.
     Gemeinsamer localStorage-Key 'schrift' (uebernimmt alte 'konverter-schrift'-Einstellung). */
  var FONT_SIZES = [90, 100, 115, 130, 150];
  var FONT_KEY = 'schrift';
  var fontIdx = 1;

  function fontLaden() {
    try {
      var v = parseInt(localStorage.getItem(FONT_KEY), 10);
      if (isNaN(v)) v = parseInt(localStorage.getItem('konverter-schrift'), 10);
      if (!isNaN(v) && v >= 0 && v < FONT_SIZES.length) fontIdx = v;
    } catch (e) { /* localStorage nicht verfuegbar */ }
  }

  function applyFont() {
    if (document.documentElement) {
      document.documentElement.style.fontSize = (16 * FONT_SIZES[fontIdx] / 100) + 'px';
    }
    try { localStorage.setItem(FONT_KEY, String(fontIdx)); } catch (e) { /* ignorieren */ }
    fontButtonsAktualisieren();
  }

  function fontButtonsAktualisieren() {
    var bs = document.querySelectorAll('navi [data-font="0"]');
    for (var i = 0; i < bs.length; i++) {
      if (fontIdx === 1) bs[i].classList.add('aktiv');
      else bs[i].classList.remove('aktiv');
    }
  }

  function fontButtonsBinden(el) {
    if (!el.querySelectorAll) return;
    var bs = el.querySelectorAll('[data-font]');
    for (var i = 0; i < bs.length; i++) {
      if (bs[i]._fontGebunden) continue;
      bs[i]._fontGebunden = true;
      bs[i].addEventListener('click', function () {
        var d = parseInt(this.getAttribute('data-font'), 10);
        if (d === 0) {
          fontIdx = 1;
        } else {
          fontIdx += d;
          if (fontIdx < 0) fontIdx = 0;
          if (fontIdx > FONT_SIZES.length - 1) fontIdx = FONT_SIZES.length - 1;
        }
        applyFont();
      });
    }
  }

  /* Hover-Open nur auf Geraeten mit Maus (hover:hover) – Touch/Tastatur weiter per Klick auf summary */
  function hoverBinden(el) {
    if (!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches)) return;
    if (!el.querySelectorAll) return;
    var dets = el.querySelectorAll('details');
    for (var i = 0; i < dets.length; i++) {
      (function (details) {
        if (details._hoverGebunden) return;
        details._hoverGebunden = true;
        var li = details.parentNode;
        if (!li || !li.addEventListener) return;
        var timer = null;
        li.addEventListener('mouseenter', function () {
          if (timer) { clearTimeout(timer); timer = null; }
          menuesSchliessen(details);
          details.setAttribute('open', '');
        });
        li.addEventListener('mouseleave', function () {
          if (timer) clearTimeout(timer);
          timer = setTimeout(function () { details.removeAttribute('open'); }, 150);
        });
      })(dets[i]);
    }
  }

  /* Menues schliessen: nur eines offen, Klick ausserhalb / Esc / Link-Klick */
  var eventsInit = false;
  function menuesSchliessen(ausser) {
    var offen = document.querySelectorAll('navi details[open]');
    for (var i = 0; i < offen.length; i++) {
      if (offen[i] !== ausser) offen[i].removeAttribute('open');
    }
  }
  function eventsInitten() {
    if (eventsInit) return;
    eventsInit = true;
    document.addEventListener('toggle', function (e) {
      if (e.target && e.target.tagName === 'DETAILS' && e.target.open) menuesSchliessen(e.target);
    }, true);
    document.addEventListener('click', function (e) {
      if (!e.target || typeof e.target.closest !== 'function') return;
      if (e.target.closest('navi details a')) {
        var d = e.target.closest('navi details');
        if (d) d.removeAttribute('open');
      } else if (!e.target.closest('navi details')) {
        menuesSchliessen(null);
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') menuesSchliessen(null);
    });
  }

  fontLaden();
  applyFont();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { eventsInitten(); texteLadenUndRendern(); alleRendern(); sucheLaden(); });
  } else {
    eventsInitten();
    texteLadenUndRendern();
    alleRendern();
    sucheLaden();
  }

  document.addEventListener('spracheGeaendert', function () { texteLadenUndRendern(); });

  if (window.Polylingo && typeof window.Polylingo.i18nAnwenden === 'function') {
    var orig = window.Polylingo.i18nAnwenden;
    window.Polylingo.i18nAnwenden = function () {
      orig.apply(this, arguments);
      alleRendern();
    };
  }

  if (window.ResizeObserver) {
    try {
      var ro = new ResizeObserver(hoeheSetzen);
      var beobachten = function () {
        var els = document.querySelectorAll('navi');
        for (var i = 0; i < els.length; i++) ro.observe(els[i]);
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', beobachten);
      } else {
        beobachten();
      }
    } catch (e) { /* Hoehe bleibt Fallback 46px */ }
  }
})();
