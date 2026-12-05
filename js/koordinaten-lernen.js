/* koordinaten-lernen.html – Lernen & Praxistest zu Koordinaten:
   1) Dezimalstellen -> Meter (Grafik), 2) Umrechnungs-Trainer (Quiz),
   3) Plausibilitaets-Check (LV95 vs WGS84, Meer, CH), 4) magnetische Deklination (WMM2025 aus js/wmm.js),
   5) Koordinaten vorlesen (SpeechSynthesis) + Readback-Uebung.
   Extern wegen CSP (script-src 'self'). */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function T(key) { return window.Polylingo ? window.Polylingo.t(key) : key; }
  function Tp(key, map) { var s = T(key); for (var k in map) { s = s.split('{' + k + '}').join(String(map[k])); } return s; }
  function fmt(x, p) { return x.toFixed(p).replace('.', ','); }
  function lang() { try { return window.Polylingo && window.Polylingo.sprache ? window.Polylingo.sprache() : 'de'; } catch (e) { return 'de'; } }

  /* WMM2025 (Deklination/Inklination) kommt aus js/wmm.js (window.WMM2025). */
  var wmmField = window.WMM2025.field;

  /* ================= Parsing: Dezimal / DMS / LV95 ================= */
  function parseKoords(text) {
    if (!text) { return null; }
    var raw = String(text);
    var m = raw.match(/(-?\d+(?:[.,]\d+)?)\s*°\s*(\d+(?:[.,]\d+)?)\s*['′]\s*(\d+(?:[.,]\d+)?)\s*["″]?\s*([NSEWnsew])\s*[,;\s]+\s*(-?\d+(?:[.,]\d+)?)\s*°\s*(\d+(?:[.,]\d+)?)\s*['′]\s*(\d+(?:[.,]\d+)?)\s*["″]?\s*([NSEWnsew])/);
    if (m) {
      var lat = parseFloat(m[1].replace(',', '.')) + parseFloat(m[2].replace(',', '.')) / 60 + parseFloat(m[3].replace(',', '.')) / 3600;
      var lon = parseFloat(m[5].replace(',', '.')) + parseFloat(m[6].replace(',', '.')) / 60 + parseFloat(m[7].replace(',', '.')) / 3600;
      if (/[SsWw]/.test(m[4])) { lat = -lat; }
      if (/[Ww]/.test(m[8])) { lon = -lon; }
      return { lat: lat, lon: lon, dms: true };
    }
    var t = raw.replace(/(\d)[’'](?=\d{3}(?!\d))/g, '$1');
    var nums = t.match(/-?\d+(?:[.,]\d+)?/g);
    if (nums && nums.length >= 2) {
      return { lat: parseFloat(nums[0].replace(',', '.')), lon: parseFloat(nums[1].replace(',', '.')), dms: false };
    }
    return null;
  }

  function dmsToDec(d, m, s, hemi) {
    var v = Math.abs(d) + m / 60 + s / 3600;
    return (hemi === 'S' || hemi === 'W') ? -v : v;
  }
  function decToDms(dec, isLat) {
    var hemi = dec < 0 ? (isLat ? 'S' : 'W') : (isLat ? 'N' : 'E');
    var a = Math.abs(dec), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60);
    if (s === 60) { s = 0; m++; }
    if (m === 60) { m = 0; d++; }
    return { d: d, m: m, s: s, hemi: hemi };
  }
  function parseDmsAntwort(text) {
    var t = String(text).toUpperCase().replace(/[°º]/g, ' ').replace(/['′]/g, ' ').replace(/["″]/g, ' ').replace(/,/g, ' ');
    var nums = t.match(/\d+(?:[.,]\d+)?/g);
    var hemi = t.match(/[NSEW]/g) || [];
    if (!nums || nums.length < 6 || hemi.length < 2) { return null; }
    var lat = dmsToDec(parseFloat(nums[0]), parseFloat(nums[1] || 0), parseFloat(nums[2] || 0), hemi[0] === 'S' || hemi[0] === 'W' ? 'S' : 'N');
    var lon = dmsToDec(parseFloat(nums[3]), parseFloat(nums[4] || 0), parseFloat(nums[5] || 0), hemi[1] === 'W' ? 'W' : 'E');
    return { lat: lat, lon: lon };
  }

  /* ================= Plausibilitaet ================= */
  var CH_BOX = { latMin: 45.7, latMax: 47.9, lonMin: 5.8, lonMax: 10.6 };
  var SEA_BOXES = [
    [30, 46, -6, 36],    /* Mittelmeer (grob) */
    [51, 62, -2, 9],     /* Nordsee */
    [54, 66, 9, 31],     /* Ostsee */
    [35, 70, -45, -6],   /* Atlantik westlich Europa */
    [0, 30, -140, -70]   /* Pazifik */
  ];
  function inBox(lat, lon, b) { return lat >= b[0] && lat <= b[1] && lon >= b[2] && lon <= b[3]; }
  function plausibel(lat, lon) {
    var lv95E = lat >= 2400000 && lat <= 2900000 && lon >= 1000000 && lon <= 1350000;
    var lv95N = lon >= 2400000 && lon <= 2900000 && lat >= 1000000 && lat <= 1350000;
    if (lv95E || lv95N) { return { key: 'klP3lv95', cls: 'warn' }; }
    if (lat > 90 && lat <= 180 && Math.abs(lon) <= 90) { return { key: 'klP3swap', cls: 'err' }; }
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { return { key: 'klP3range', cls: 'err' }; }
    if (inBox(lat, lon, [CH_BOX.latMin, CH_BOX.latMax, CH_BOX.lonMin, CH_BOX.lonMax])) { return { key: 'klP3ch', cls: 'ok' }; }
    for (var i = 0; i < SEA_BOXES.length; i++) { if (inBox(lat, lon, SEA_BOXES[i])) { return { key: 'klP3sea', cls: 'warn' }; } }
    return { key: 'klP3world', cls: 'ok' };
  }

  /* ================= 1) Genauigkeit: Dezimalstellen -> Meter ================= */
  function mProGradLat(latDeg) { var p = latDeg * Math.PI / 180; return 111132.95 - 559.85 * Math.cos(2 * p) + 1.18 * Math.cos(4 * p); }
  function mProGradLon(latDeg) { var p = latDeg * Math.PI / 180; return 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p); }
  function decPlaces(s) {
    var nums = String(s == null ? '' : s).match(/-?\d+(?:[.,]\d+)?/g);
    if (!nums || !nums.length) { return null; }
    var d = 99, lat = null;
    for (var i = 0; i < nums.length; i++) {
      var m = nums[i].match(/[.,](\d+)/);
      d = Math.min(d, m ? m[1].length : 0);
      var v = parseFloat(nums[i].replace(',', '.'));
      if (lat === null && isFinite(v) && Math.abs(v) <= 90) { lat = v; }
    }
    return { d: Math.max(0, Math.min(8, d)), lat: lat };
  }
  var CMP_KEYS = ['klG1c0', 'klG1c1', 'klG1c2', 'klG1c3', 'klG1c4', 'klG1c5', 'klG1c6', 'klG1c7', 'klG1c8'];
  function fmtM(m) {
    if (m >= 1000) { return fmt(m / 1000, m >= 10000 ? 0 : 1) + ' km'; }
    if (m >= 1) { return fmt(m, m >= 100 ? 0 : 1) + ' m'; }
    if (m >= 0.01) { return fmt(m * 100, 0) + ' cm'; }
    return fmt(m * 1000, 1) + ' mm';
  }
  function genauSvg(d, resNS, resOW) {
    var W = 640, H = 150, pl = 46, pr = 16, y = 78, h = 26;
    var logMin = -2, logMax = 5.4;
    function xOf(m) { return pl + (Math.log10(Math.max(m, 1e-3)) - logMin) / (logMax - logMin) * (W - pl - pr); }
    var s = '<svg class="kl-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Aufloesung">';
    s += '<line x1="' + pl + '" y1="' + y + '" x2="' + (W - pr) + '" y2="' + y + '" stroke="#c8c8c0" stroke-width="2"/>';
    function tickX(x) {
      if (x < pl + 34) { return { x: pl, a: 'start' }; }
      if (x > W - pr - 34) { return { x: W - pr, a: 'end' }; }
      return { x: x, a: 'middle' };
    }
    for (var e = -2; e <= 5; e++) {
      var x = xOf(Math.pow(10, e));
      var lab = e >= 3 ? fmt(Math.pow(10, e) / 1000, 0) + ' km' : e >= 0 ? fmt(Math.pow(10, e), 0) + ' m' : fmt(Math.pow(10, e) * 100, 0) + ' cm';
      var tx = tickX(x);
      s += '<line x1="' + x + '" y1="' + (y - 6) + '" x2="' + x + '" y2="' + (y + 6) + '" stroke="#9a9a94"/>';
      s += '<text x="' + tx.x + '" y="' + (y + 22) + '" text-anchor="' + tx.a + '" font-size="11" fill="#777">' + lab + '</text>';
    }
    var res = Math.max(resNS, resOW);
    var xm = xOf(res), x1 = xOf(resNS), x2 = xOf(resOW);
    var lxm = Math.max(pl + 95, Math.min(W - pr - 95, xm));
    s += '<line x1="' + x1 + '" y1="' + (y - h / 2) + '" x2="' + x2 + '" y2="' + (y - h / 2) + '" stroke="#d52b1e" stroke-width="5" stroke-linecap="round"/>';
    s += '<circle cx="' + xm + '" cy="' + (y - h / 2) + '" r="6" fill="#d52b1e"/>';
    s += '<text x="' + lxm + '" y="' + (y - h / 2 - 12) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#d52b1e">' + d + ' ' + T('klG1stellen') + ' → ' + fmtM(res) + '</text>';
    s += '<text x="' + pl + '" y="24" font-size="11" fill="#777">' + T('klG1achse') + '</text>';
    s += '</svg>';
    return s;
  }

  /* ================= 2) Trainer ================= */
  function randomCh() { return { lat: 45.8 + Math.random() * 2.1, lon: 5.9 + Math.random() * 4.6 }; }
  function fmtDms(dec, isLat) {
    var o = decToDms(dec, isLat);
    return o.d + '°' + (o.m < 10 ? '0' : '') + o.m + "'" + (o.s < 10 ? '0' : '') + o.s + '"' + o.hemi;
  }

  function dmsStr(o) {
    return o.d + '°' + (o.m < 10 ? '0' : '') + o.m + "'" + (o.s < 10 ? '0' : '') + o.s + '"' + o.hemi;
  }
  function umrechnungsSchritte(mode, lat, lon) {
    var steps = [{ tpl: 'klT2wegH', map: {} }, { tpl: mode === 'a' ? 'klT2wegRuleA' : 'klT2wegRuleB', map: {} }];
    var parts = [{ v: lat, isLat: true, lbl: 'klT2wegLat' }, { v: lon, isLat: false, lbl: 'klT2wegLon' }];
    for (var i = 0; i < parts.length; i++) {
      var c = parts[i];
      if (mode === 'a') {
        var o = decToDms(c.v, c.isLat);
        steps.push({ tpl: 'klT2wegLineA', map: { lbl: T(c.lbl), dms: dmsStr(o), d: o.d, m: o.m, s: o.s, dec: fmt(dmsToDec(o.d, o.m, o.s, o.hemi), 6) } });
      } else {
        var v = Math.round(c.v * 10000) / 10000, a = Math.abs(v), d = Math.floor(a), rest = a - d;
        var mRaw = rest * 60, m = Math.floor(mRaw), sRest = mRaw - m, sRaw = sRest * 60, o2 = decToDms(v, c.isLat);
        steps.push({ tpl: 'klT2wegLineB', map: { lbl: T(c.lbl), dec: fmt(v, 4), d: d, rest: fmt(rest, 4), mRaw: fmt(mRaw, 3), m: m, sRest: fmt(sRest, 3), sRaw: fmt(sRaw, 2), s: o2.s, dms: dmsStr(o2) } });
      }
    }
    steps.push({ tpl: 'klT2wegTol', map: {} });
    return steps;
  }

  /* ================= 5) Vorlesen ================= */
  var SPRACH_WORT = {
    de: { z: ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun'], komma: 'komma', grad: 'Grad', min: 'Minute', sek: 'Sekunde', N: 'Nord', S: 'Süd', E: 'Ost', W: 'West', bcp: 'de-DE' },
    fr: { z: ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'], komma: 'virgule', grad: 'degrés', min: 'minutes', sek: 'secondes', N: 'Nord', S: 'Sud', E: 'Est', W: 'Ouest', bcp: 'fr-FR' },
    it: { z: ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'], komma: 'virgola', grad: 'gradi', min: 'minuti', sek: 'secondi', N: 'Nord', S: 'Sud', E: 'Est', W: 'Ovest', bcp: 'it-IT' },
    es: { z: ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'], komma: 'coma', grad: 'grados', min: 'minutos', sek: 'segundos', N: 'Norte', S: 'Sur', E: 'Este', W: 'Oeste', bcp: 'es-ES' },
    pt: { z: ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'], komma: 'vírgula', grad: 'graus', min: 'minutos', sek: 'segundos', N: 'Norte', S: 'Sul', E: 'Leste', W: 'Oeste', bcp: 'pt-PT' }
  };
  function sprachText(text, l) {
    var w = SPRACH_WORT[l] || SPRACH_WORT.de;
    var out = '';
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (c >= '0' && c <= '9') { out += w.z[+c] + ' '; }
      else if (c === ',' || c === '.') { out += w.komma + ' '; }
      else if (c === '°' || c === 'º') { out += w.grad + ' '; }
      else if (c === "'" || c === '′') { out += w.min + ' '; }
      else if (c === '"' || c === '″') { out += w.sek + ' '; }
      else if (w[c]) { out += w[c] + ' '; }
      else if (c.trim() !== '') { out += c + ' '; }
    }
    return out.trim();
  }
  function speak(text) {
    if (!('speechSynthesis' in window)) { return false; }
    try {
      window.speechSynthesis.cancel();
      var l = lang();
      var w = SPRACH_WORT[l] || SPRACH_WORT.de;
      var u = new SpeechSynthesisUtterance(sprachText(text, l));
      u.lang = w.bcp; u.rate = 0.75;
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }

  /* ================= Init ================= */
  function init() {
    /* --- 1) Genauigkeit --- */
    var gSt = $('klG1st'), gLat = $('klG1lat'), gSvg = $('klG1svg'), gOut = $('klG1out'), gCmp = $('klG1cmp');
    function updGenau() {
      var d = parseInt(gSt.value, 10), la = parseFloat(gLat.value) || 47;
      var mLat = mProGradLat(la), mLon = mProGradLon(la);
      var resNS = mLat * Math.pow(10, -d), resOW = mLon * Math.pow(10, -d);
      gSvg.innerHTML = genauSvg(d, resNS, resOW);
      gOut.innerHTML = '<b>' + Tp('klG1out', { d: d, mNS: fmtM(resNS), mOW: fmtM(resOW) }) + '</b><br>' + Tp('klG1deg', { mLat: fmtM(mLat), mLon: fmtM(mLon), lat: fmt(la, 1) });
      gCmp.textContent = T(CMP_KEYS[d] || 'klG1c6');
      gSt.setAttribute('aria-valuetext', d + ' ' + T('klG1stellen'));
    }
    if (gSt) { gSt.addEventListener('input', updGenau); gLat.addEventListener('input', updGenau); updGenau(); }
    var gCoord = $('klG1coord'), gClear = $('klG1clear');
    function onCoordInput() {
      var hasNum = /\d/.test(gCoord.value);
      gClear.classList.toggle('hidden', !hasNum);
      var r = decPlaces(gCoord.value);
      if (r) {
        gSt.value = String(r.d);
        if (r.lat !== null) { gLat.value = String(Math.round(r.lat * 1e6) / 1e6); }
        updGenau();
      }
    }
    if (gCoord && gClear) {
      gCoord.addEventListener('input', onCoordInput);
      gClear.addEventListener('click', function () { gCoord.value = ''; onCoordInput(); gCoord.focus(); });
    }

    /* --- 2) Trainer --- */
    var tMode = $('klT2mode'), tFrage = $('klT2aufgabe'), tIn = $('klT2in'), tOut = $('klT2out'), tStreak = $('klT2streak');
    var tState = { lat: 0, lon: 0, streak: 0 };
    var tWegBtn = $('klT2weg'), tWegOut = $('klT2wegOut');
    function neueAufgabe() {
      var c = randomCh();
      tState.lat = c.lat; tState.lon = c.lon;
      if (tMode.value === 'a') { tFrage.textContent = fmtDms(c.lat, true) + '  ' + fmtDms(c.lon, false); }
      else { tFrage.textContent = fmt(c.lat, 4) + ', ' + fmt(c.lon, 4); }
      tIn.value = ''; tOut.textContent = ''; tOut.className = 'kl-out'; tIn.focus();
      if (tWegOut) { tWegOut.classList.add('hidden'); tWegBtn.textContent = T('klT2wegBtn'); }
    }
    function renderWeg() {
      tWegOut.innerHTML = umrechnungsSchritte(tMode.value, tState.lat, tState.lon).map(function (st) { return Tp(st.tpl, st.map); }).join('<br>');
    }
    function toggleWeg(show) {
      var on = show !== undefined ? show : tWegOut.classList.contains('hidden');
      if (on) { renderWeg(); }
      tWegOut.classList.toggle('hidden', !on);
      tWegBtn.textContent = on ? T('klT2wegBtnOff') : T('klT2wegBtn');
    }
    function pruefe() {
      var inp = tIn.value.trim();
      if (!inp) { return; }
      var ok = false, loesung = '';
      if (tMode.value === 'a') {
        var p = parseKoords(inp);
        ok = !!p && Math.abs(p.lat - tState.lat) < 0.0005 && Math.abs(p.lon - tState.lon) < 0.0005;
        loesung = fmt(tState.lat, 4) + ', ' + fmt(tState.lon, 4);
      } else {
        var q = parseDmsAntwort(inp);
        ok = !!q && Math.abs(q.lat - tState.lat) < 0.0005 && Math.abs(q.lon - tState.lon) < 0.0005;
        loesung = fmtDms(tState.lat, true) + '  ' + fmtDms(tState.lon, false);
      }
      if (ok) { tState.streak++; tOut.className = 'kl-out ok'; tOut.textContent = T('klT2ok'); }
      else { tState.streak = 0; tOut.className = 'kl-out err'; tOut.textContent = Tp('klT2wrong', { a: loesung }); if (tWegOut) { toggleWeg(true); } }
      tStreak.textContent = Tp('klT2streak', { n: tState.streak });
    }
    if (tMode) {
      $('klT2check').addEventListener('click', pruefe);
      $('klT2new').addEventListener('click', neueAufgabe);
      tIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { pruefe(); } });
      tMode.addEventListener('change', neueAufgabe);
      if (tWegBtn) { tWegBtn.addEventListener('click', function () { toggleWeg(); }); }
      neueAufgabe();
    }

    /* --- 3) Plausibilitaet --- */
    var pIn = $('klP3in'), pOut = $('klP3out');
    function pruefePlausibel() {
      var p = parseKoords(pIn.value);
      if (!p) { pOut.className = 'kl-out err'; pOut.textContent = T('klP3err'); return; }
      var r = plausibel(p.lat, p.lon);
      pOut.className = 'kl-out ' + r.cls;
      pOut.innerHTML = '<b>' + T(r.key) + '</b> <span class="hint">(' + fmt(p.lat, 6) + ', ' + fmt(p.lon, 6) + ')</span>';
    }
    if (pIn) {
      $('klP3check').addEventListener('click', pruefePlausibel);
      pIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { pruefePlausibel(); } });
    }

    /* --- 4) Deklination --- */
    var dLat = $('klD4lat'), dLon = $('klD4lon'), dYear = $('klD4year'), dSvg = $('klD4svg'), dOut = $('klD4out');
    function compassSvg(dec) {
      var cx = 110, cy = 110, r = 88;
      var a = dec * Math.PI / 180;
      var s = '<svg class="kl-svg" viewBox="0 0 220 220" role="img" aria-label="Kompass">';
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#fafaf8" stroke="#33362f" stroke-width="4"/>';
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (r - 16) + '" fill="none" stroke="#c8c8c0" stroke-width="1" stroke-dasharray="3 5"/>';
      for (var i = 0; i < 12; i++) {
        var aa = i * Math.PI / 6, x1 = cx + Math.sin(aa) * (r - 6), y1 = cy - Math.cos(aa) * (r - 6), x2 = cx + Math.sin(aa) * (r - 12), y2 = cy - Math.cos(aa) * (r - 12);
        s += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="#9a9a94" stroke-width="2"/>';
      }
      s += '<text x="' + cx + '" y="' + (cy - r + 24) + '" text-anchor="middle" font-size="15" font-weight="700" fill="#33362f">N</text>';
      s += '<g transform="rotate(' + dec.toFixed(2) + ' ' + cx + ' ' + cy + ')">'
        + '<polygon points="' + cx + ',' + (cy - r + 14) + ' ' + (cx - 7) + ',' + cy + ' ' + (cx + 7) + ',' + cy + '" fill="#d52b1e"/>'
        + '<polygon points="' + cx + ',' + (cy + r - 14) + ' ' + (cx - 7) + ',' + cy + ' ' + (cx + 7) + ',' + cy + '" fill="#c8c8c0"/></g>';
      s += '<circle cx="' + cx + '" cy="' + cy + '" r="5" fill="#33362f"/>';
      s += '<text x="' + cx + '" y="' + (cy + r + 18) + '" text-anchor="middle" font-size="12" fill="#777">' + T('klD4magN') + '</text>';
      s += '</svg>';
      return s;
    }
    function updDeklination() {
      var la = parseFloat(dLat.value), lo = parseFloat(dLon.value), yr = parseFloat(dYear.value) || new Date().getFullYear();
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) { dOut.className = 'kl-out err'; dOut.textContent = T('klP3range'); return; }
      var f = wmmField(la, lo, yr), f1 = wmmField(la, lo, yr + 1);
      var d = f.dec, dir = d >= 0 ? T('klD4dirO') : T('klD4dirW'), ad = Math.abs(d);
      dSvg.innerHTML = compassSvg(d);
      dOut.className = 'kl-out ok';
      dOut.innerHTML = '<b>' + Tp('klD4out', { d: fmt(ad, 2), dir: dir, i: fmt(f.dip, 1) }) + '</b><br>'
        + Tp('klD4peryear', { d: fmt(Math.abs(f1.dec - f.dec), 3) }) + '<br>'
        + Tp('klD4rule', { d: fmt(ad, 2), dir: dir }) + '<br>'
        + '<span class="hint">' + T('klD4note') + '</span>';
    }
    if (dLat) {
      dYear.value = String(new Date().getFullYear());
      $('klD4go').addEventListener('click', updDeklination);
      [dLat, dLon, dYear].forEach(function (el) { el.addEventListener('input', updDeklination); });
      updDeklination();
    }

    /* --- 5) Vorlesen + Readback --- */
    var vIn = $('klV5in'), vOut = $('klV5out'), vGesprochen = $('klV5gesprochen');
    function zeigeGesprochen(text) {
      var l = lang();
      vGesprochen.textContent = sprachText(text, l);
    }
    if (vIn) {
      $('klV5speak').addEventListener('click', function () {
        var t = vIn.value.trim();
        if (!t) { return; }
        var ok = speak(t);
        vOut.className = 'kl-out ' + (ok ? 'ok' : 'warn');
        vOut.textContent = ok ? T('klV5gesprochen') : T('klV5nospeech');
        zeigeGesprochen(t);
      });
      $('klV5stop').addEventListener('click', function () { if ('speechSynthesis' in window) { window.speechSynthesis.cancel(); } });
      vIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { $('klV5speak').click(); } });

      var uIn = $('klV5uin'), uOut = $('klV5uout'), uStreak = $('klV5ustreak');
      var uState = { lat: 0, lon: 0, streak: 0 };
      function neueUebung() {
        var c = randomCh();
        uState.lat = Math.round(c.lat * 100000) / 100000;
        uState.lon = Math.round(c.lon * 100000) / 100000;
        uIn.value = ''; uOut.textContent = ''; uOut.className = 'kl-out';
        var text = fmt(uState.lat, 5) + ', ' + fmt(uState.lon, 5);
        var ok = speak(text);
        uOut.className = 'kl-out ' + (ok ? '' : 'warn');
        uOut.textContent = ok ? T('klV5uebungGehoert') : T('klV5nospeech');
        zeigeGesprochen(ok ? '' : text);
        if (!ok) { zeigeGesprochen(text); }
        uIn.focus();
      }
      function pruefeUebung() {
        var p = parseKoords(uIn.value);
        var loesung = fmt(uState.lat, 5) + ', ' + fmt(uState.lon, 5);
        if (!p) { uOut.className = 'kl-out err'; uOut.textContent = T('klP3err'); return; }
        var ok = Math.abs(p.lat - uState.lat) < 0.001 && Math.abs(p.lon - uState.lon) < 0.001;
        if (ok) { uState.streak++; uOut.className = 'kl-out ok'; uOut.textContent = T('klV5ok'); }
        else { uState.streak = 0; uOut.className = 'kl-out err'; uOut.textContent = Tp('klV5wrong', { a: loesung }); }
        uStreak.textContent = Tp('klV5streak', { n: uState.streak });
      }
      $('klV5ustart').addEventListener('click', neueUebung);
      $('klV5ucheck').addEventListener('click', pruefeUebung);
      uIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { pruefeUebung(); } });
    }

    document.addEventListener('spracheGeaendert', function () {
      if (gSt) { updGenau(); }
      if (tFrage) { neueAufgabe(); }
      if (dLat) { updDeklination(); }
    });
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', init); } else { init(); }

  /* Export fuer Tests */
  window.KoLernen = {
    wmmField: wmmField,
    parseKoords: parseKoords,
    plausibel: plausibel,
    decToDms: decToDms,
    dmsToDec: dmsToDec,
    sprachText: sprachText,
    mProGradLat: mProGradLat,
    mProGradLon: mProGradLon,
    decPlaces: decPlaces,
    umrechnungsSchritte: umrechnungsSchritte,
    genauSvg: genauSvg,
    fmtM: fmtM
  };
})();
