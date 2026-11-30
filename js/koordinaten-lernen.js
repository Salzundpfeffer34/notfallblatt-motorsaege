/* koordinaten-lernen.html – Lernen & Praxistest zu Koordinaten:
   1) Dezimalstellen -> Meter (Grafik), 2) Umrechnungs-Trainer (Quiz),
   3) Plausibilitaets-Check (LV95 vs WGS84, Meer, CH), 4) magnetische Deklination
   (WMM2025, NOAA/BGS Koeffizienten, public domain, Grad 12 – Port von geomag.c),
   5) Koordinaten vorlesen (SpeechSynthesis) + Readback-Uebung.
   Extern wegen CSP (script-src 'self'). */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function T(key) { return window.NotfallI18n ? window.NotfallI18n.t(key) : key; }
  function Tp(key, map) { var s = T(key); for (var k in map) { s = s.split('{' + k + '}').join(String(map[k])); } return s; }
  function fmt(x, p) { return x.toFixed(p).replace('.', ','); }
  function lang() { try { return window.NotfallI18n && window.NotfallI18n.sprache ? window.NotfallI18n.sprache() : 'de'; } catch (e) { return 'de'; } }

  /* ================= WMM2025 (Deklination/Inklination), epoch 2025.0 =================
     Gauss-Koeffizienten [n, m, g(nT), h(nT), gdot(nT/a), hdot(nT/a)] – WMM2025 (NOAA NCEI/BGS, public domain). */
  var WMM_EPOCH = 2025.0;
  var WMM_COF = [
    [1,0,-29351.7976,0,11.9581,0],[1,1,-1410.7694,4545.3934,9.7476,-21.4933],
    [2,0,-2556.6143,0,-11.6378,0],[2,1,2951.1266,-3133.6350,-5.2219,-27.7111],[2,2,1649.2918,-815.0624,-8.0224,-12.0949],
    [3,0,1361.0010,0,-1.2862,0],[3,1,-2404.1317,-56.5875,-4.2282,4.0107],[3,2,1243.7667,237.5101,0.4115,-0.3243],[3,3,453.6466,-549.4721,-15.5527,-4.1322],
    [4,0,894.9612,0,-1.5684,0],[4,1,799.5440,278.5889,-2.4174,-1.0998],[4,2,55.7274,-133.8970,-6.0443,4.1406],[4,3,-281.0878,212.0024,5.5906,1.6345],[4,4,12.0546,-375.5678,-7.0288,-4.3971],
    [5,0,-233.1862,0,0.6418,0],[5,1,368.8561,45.3865,1.3872,-0.5428],[5,2,187.1931,220.1588,0.0029,2.2170],[5,3,-138.7270,-122.9064,0.6050,0.4058],[5,4,-141.9821,42.9685,2.2214,1.6818],[5,5,20.8846,106.0766,0.9426,1.9085],
    [6,0,64.3509,0,-0.1606,0],[6,1,63.7744,-18.4364,-0.3727,0.3219],[6,2,76.8697,16.7828,0.8603,-1.6192],[6,3,-115.7171,48.7790,1.2054,-0.4341],[6,4,-40.8959,-59.7541,-0.8565,0.8664],[6,5,14.8566,10.9015,0.3247,0.6662],[6,6,-60.7286,72.6934,0.9107,0.8621],
    [7,0,79.4997,0,-0.0310,0],[7,1,-76.9765,-48.8945,-0.0831,0.5683],[7,2,-8.7839,-14.3667,-0.1038,0.5106],[7,3,59.2739,-0.9932,0.5278,-0.7682],[7,4,15.8126,23.4230,-0.1207,0.0267],[7,5,2.4894,-7.3716,-0.7507,-0.9546],[7,6,-11.1286,-25.0940,-0.8200,0.5500],[7,7,14.2408,-2.2969,0.8289,-0.2485],
    [8,0,23.1874,0,-0.0842,0],[8,1,10.8475,7.1395,0.2423,-0.2333],[8,2,-17.4695,-12.5610,0.0078,0.4631],[8,3,2.0482,11.4320,0.5420,-0.3676],[8,4,-21.6981,-9.6613,-0.1237,0.4122],[8,5,16.9198,12.2712,0.2819,-0.5353],[8,6,14.9719,0.6689,0.1581,-0.6295],[8,7,-16.7656,-5.1643,-0.0454,0.3165],[8,8,0.9074,3.8844,0.2365,0.1676],
    [9,0,4.5838,0,-0.0144,0],[9,1,7.8404,-24.7980,-0.1401,-0.2752],[9,2,2.9839,12.2137,0.0891,0.2945],[9,3,-0.1637,8.3009,0.2844,-0.3204],[9,4,-2.5107,-3.3264,-0.2888,0.3357],[9,5,-13.1061,-5.1861,0.0082,0.2188],[9,6,2.3800,7.2260,0.2510,-0.1398],[9,7,8.6173,-0.6207,-0.0593,-0.2259],[9,8,-8.7204,0.7746,0.1251,0.3983],[9,9,-12.8525,9.9581,-0.1286,0.0824],
    [10,0,-1.3481,0,0.0979,0],[10,1,-6.3648,3.2690,0.0020,-0.0004],[10,2,0.2205,0.0416,0.0865,-0.0035],[10,3,2.0352,2.4255,0.0649,-0.1812],[10,4,-0.9743,5.3440,-0.0187,0.0923],[10,5,-0.5621,-9.0544,-0.2532,-0.0774],[10,6,-0.9037,0.3532,0.0097,0.0812],[10,7,1.4979,-4.1664,-0.0731,0.0394],[10,8,0.8957,-3.7949,-0.0767,-0.0683],[10,9,-2.6617,0.9485,-0.0422,0.2253],[10,10,-3.8865,-9.0551,-0.0148,-0.0209],
    [11,0,2.9215,0,0.0246,0],[11,1,-1.4627,0.0249,-0.0417,-0.0021],[11,2,-2.4769,2.8701,0.0369,0.1018],[11,3,2.3862,-0.5669,0.0292,-0.0242],[11,4,-0.6353,0.1679,0.0322,0.1173],[11,5,-0.0530,0.4986,-0.0680,-0.0140],[11,6,-0.5744,-0.2888,0.0196,-0.0030],[11,7,-0.1063,-1.1611,-0.0112,0.1044],[11,8,1.0846,-1.7363,-0.0844,-0.0213],[11,9,-0.9710,-2.8732,-0.0805,0.0470],[11,10,-0.1596,-1.8440,-0.0934,0.0381],[11,11,2.6188,-2.3138,-0.0801,0.0352],
    [12,0,-1.9768,0,0.0115,0],[12,1,-0.1524,-1.2626,0.0018,-0.0184],[12,2,0.3253,0.6554,-0.0173,0.0295],[12,3,1.2277,0.9892,-0.0100,-0.0744],[12,4,-1.2638,-1.4361,-0.0234,0.0760],[12,5,0.5604,-0.0249,-0.0304,-0.0213],[12,6,0.5713,0.6257,0.0518,-0.0156],[12,7,0.4631,-0.1497,-0.0067,-0.0008],[12,8,-0.0774,0.7903,0.0339,0.0474],[12,9,-0.4493,0.0971,0.0025,-0.0116],[12,10,-0.1941,-0.9497,-0.0569,-0.0043],[12,11,-1.2584,0.1267,-0.0249,0.0362],[12,12,-0.7218,0.2361,-0.0751,-0.0577]
  ];

  var MAXORD = 12, WA = 6378.137, WB = 6356.7523142, RE = 6371.2;
  var A2 = WA * WA, B2 = WB * WB, C2 = A2 - B2, A4 = A2 * A2, B4 = B2 * B2, C4 = A4 - B4;
  var C = [], CD = [], K = [], SNORM = [];
  (function () {
    function arr() { var a = []; for (var i = 0; i <= MAXORD; i++) { a.push(new Array(MAXORD + 1).fill(0)); } return a; }
    C = arr(); CD = arr(); K = arr(); SNORM = arr();
    WMM_COF.forEach(function (r) {
      var n = r[0], m = r[1];
      C[m][n] = r[2]; CD[m][n] = r[4];
      if (m !== 0) { C[n][m - 1] = r[3]; CD[n][m - 1] = r[5]; }
    });
    /* Schmidt -> unnormalisiert (wie geomag.c) */
    SNORM[0][0] = 1;
    for (var n = 1; n <= MAXORD; n++) {
      SNORM[0][n] = SNORM[0][n - 1] * (2 * n - 1) / n;
      var j = 2;
      for (var m = 0, D2 = (n - m + 1); D2 > 0; D2--, m++) {
        K[m][n] = (((n - 1) * (n - 1)) - (m * m)) / ((2 * n - 1) * (2 * n - 3));
        if (m > 0) {
          var flnmj = ((n - m + 1) * j) / (n + m);
          SNORM[m][n] = SNORM[m - 1][n] * Math.sqrt(flnmj);
          j = 1;
          C[n][m - 1] = SNORM[m][n] * C[n][m - 1];
          CD[n][m - 1] = SNORM[m][n] * CD[n][m - 1];
        }
        C[m][n] = SNORM[m][n] * C[m][n];
        CD[m][n] = SNORM[m][n] * CD[m][n];
      }
    }
    K[1][1] = 0;
  })();

  /* Deklination (Ost positiv) + Inklination in Grad – Port von NOAA geomag.c (public domain), Hoehe 0. */
  function wmmField(glat, glon, year) {
    var alt = 0, dt = year - WMM_EPOCH;
    var rlat = glat * Math.PI / 180, rlon = glon * Math.PI / 180;
    var srlon = Math.sin(rlon), crlon = Math.cos(rlon), srlat = Math.sin(rlat), crlat = Math.cos(rlat);
    var srlat2 = srlat * srlat, crlat2 = crlat * crlat;
    var q = Math.sqrt(A2 - C2 * srlat2), q1 = alt * q, q2 = ((q1 + A2) / (q1 + B2)) * ((q1 + A2) / (q1 + B2));
    var ct = srlat / Math.sqrt(q2 * crlat2 + srlat2), st = Math.sqrt(1 - ct * ct);
    var r2 = (alt * alt) + 2 * q1 + (A4 - C4 * srlat2) / (q * q), r = Math.sqrt(r2);
    var d = Math.sqrt(A2 * crlat2 + B2 * srlat2), ca = (alt + d) / r, sa = C2 * crlat * srlat / (r * d);
    var sp = [0], cp = [1], pp = [1];
    sp[1] = srlon; cp[1] = crlon;
    for (var m = 2; m <= MAXORD; m++) { sp[m] = sp[1] * cp[m - 1] + cp[1] * sp[m - 1]; cp[m] = cp[1] * cp[m - 1] - sp[1] * sp[m - 1]; }
    var aor = RE / r, ar = aor * aor;
    var p = [], dp = [], tc = [];
    for (var i = 0; i <= MAXORD; i++) { p.push(new Array(MAXORD + 1).fill(0)); dp.push(new Array(MAXORD + 1).fill(0)); tc.push(new Array(MAXORD + 1).fill(0)); }
    p[0][0] = 1;
    var br = 0, bt = 0, bp = 0, bpp = 0, D4;
    var fn = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], fm = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    for (var n = 1; n <= MAXORD; n++) {
      ar = ar * aor;
      for (m = 0, D4 = (n + m + 1); D4 > 0; D4--, m++) {
        if (n === m) { p[m][n] = st * p[m - 1][n - 1]; dp[m][n] = st * dp[m - 1][n - 1] + ct * p[m - 1][n - 1]; }
        else if (n === 1 && m === 0) { p[m][n] = ct * p[m][n - 1]; dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1]; }
        else if (n > 1 && n !== m) {
          if (m > n - 2) { p[m][n - 2] = 0; dp[m][n - 2] = 0; }
          p[m][n] = ct * p[m][n - 1] - K[m][n] * p[m][n - 2];
          dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1] - K[m][n] * dp[m][n - 2];
        }
        tc[m][n] = C[m][n] + dt * CD[m][n];
        if (m !== 0) { tc[n][m - 1] = C[n][m - 1] + dt * CD[n][m - 1]; }
        var par = ar * p[m][n], temp1, temp2;
        if (m === 0) { temp1 = tc[m][n] * cp[m]; temp2 = tc[m][n] * sp[m]; }
        else { temp1 = tc[m][n] * cp[m] + tc[n][m - 1] * sp[m]; temp2 = tc[m][n] * sp[m] - tc[n][m - 1] * cp[m]; }
        bt = bt - ar * temp1 * dp[m][n];
        bp += (fm[m] * temp2 * par);
        br += (fn[n] * temp1 * par);
        if (st === 0 && m === 1) {
          if (n === 1) { pp[n] = pp[n - 1]; } else { pp[n] = ct * pp[n - 1] - K[m][n] * pp[n - 2]; }
          bpp += (fm[m] * temp2 * (ar * pp[n]));
        }
      }
    }
    bp = (st === 0 ? bpp : bp / st);
    var bx = -bt * ca - br * sa, by = bp, bz = bt * sa - br * ca;
    var bh = Math.sqrt(bx * bx + by * by);
    return { dec: Math.atan2(by, bx) * 180 / Math.PI, dip: Math.atan2(bz, bh) * 180 / Math.PI };
  }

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
