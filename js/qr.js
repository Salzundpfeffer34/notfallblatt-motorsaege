/* Minimaler QR-Code-Encoder (Byte-Modus, Fehlerkorrektur L, Versionen 1-10).
   Self-contained, kein Netzwerk - CSP-konform (script-src 'self').
   API: qrMatrix(text) -> { size, modules: [[bool]] } oder null bei zu langem Text.
       qrDraw(canvas, text, scale) -> true/false */
(function (global) {
  'use strict';

  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1, i;
    for (i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) { x ^= 0x11D; } }
    for (i = 255; i < 512; i++) { EXP[i] = EXP[i - 255]; }
  })();
  function gfMul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]; }

  function rsGenPoly(deg) {
    var poly = [1], i, j, next;
    for (i = 0; i < deg; i++) {
      next = new Array(poly.length + 1).fill(0);
      for (j = 0; j < poly.length; j++) {
        next[j] ^= gfMul(poly[j], EXP[i]);
        next[j + 1] ^= poly[j];
      }
      poly = next;
    }
    return poly;
  }
  function rsEncode(data, deg) {
    var gen = rsGenPoly(deg).reverse();
    var res = data.slice();
    var i, g;
    for (i = 0; i < data.length; i++) { res.push(0); }
    for (i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (g = 0; g < gen.length; g++) { res[i + g] ^= gfMul(gen[g], coef); }
      }
    }
    return res.slice(data.length);
  }

  // Version 1-10, EC-Level L: Kapazitaet (Bytes), ECC-Codewords, Bloecke [anzahl, datenProBlock]
  var VERSIONS = [null,
    { cap: 17,  ecc: 7,  blocks: [[1, 19]] },
    { cap: 32,  ecc: 10, blocks: [[1, 34]] },
    { cap: 53,  ecc: 15, blocks: [[1, 55]] },
    { cap: 78,  ecc: 20, blocks: [[1, 80]] },
    { cap: 106, ecc: 26, blocks: [[1, 108]] },
    { cap: 134, ecc: 18, blocks: [[2, 68]] },
    { cap: 154, ecc: 20, blocks: [[2, 78]] },
    { cap: 192, ecc: 24, blocks: [[2, 97]] },
    { cap: 230, ecc: 30, blocks: [[2, 116]] },
    { cap: 271, ecc: 18, blocks: [[2, 68], [2, 69]] }
  ];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

  function utf8Bytes(text) {
    var s = unescape(encodeURIComponent(String(text)));
    var out = new Array(s.length), i;
    for (i = 0; i < s.length; i++) { out[i] = s.charCodeAt(i) & 0xFF; }
    return out;
  }

  function pickVersion(len) {
    for (var v = 1; v <= 10; v++) { if (len <= VERSIONS[v].cap) { return v; } }
    return 0;
  }

  function buildData(bytes, v) {
    var info = VERSIONS[v];
    var capBits = info.blocks.reduce(function (a, b) { return a + b[0] * b[1] * 8; }, 0);
    var bits = [];
    function push(val, n) { for (var i = n - 1; i >= 0; i--) { bits.push((val >>> i) & 1); } }
    push(0x4, 4); // Byte-Modus
    push(bytes.length, v <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) { push(bytes[i], 8); }
    var term = Math.min(4, capBits - bits.length);
    for (i = 0; i < term; i++) { bits.push(0); }
    while (bits.length % 8 !== 0) { bits.push(0); }
    var data = [];
    for (i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (var k = 0; k < 8; k++) { b = (b << 1) | bits[i + k]; }
      data.push(b);
    }
    var pad = [0xEC, 0x11], pi = 0;
    while (data.length < capBits / 8) { data.push(pad[pi % 2]); pi++; }
    return data;
  }

  function addEccInterleave(data, v) {
    var info = VERSIONS[v];
    var blocks = [], i, g;
    var pos = 0;
    for (g = 0; g < info.blocks.length; g++) {
      for (i = 0; i < info.blocks[g][0]; i++) {
        blocks.push({ data: data.slice(pos, pos + info.blocks[g][1]), ecc: null });
        pos += info.blocks[g][1];
      }
    }
    for (i = 0; i < blocks.length; i++) { blocks[i].ecc = rsEncode(blocks[i].data, info.ecc); }
    var out = [], maxD = 0, maxE = info.ecc;
    for (i = 0; i < blocks.length; i++) { maxD = Math.max(maxD, blocks[i].data.length); }
    for (var c = 0; c < maxD; c++) { for (i = 0; i < blocks.length; i++) { if (c < blocks[i].data.length) { out.push(blocks[i].data[c]); } } }
    for (c = 0; c < maxE; c++) { for (i = 0; i < blocks.length; i++) { out.push(blocks[i].ecc[c]); } }
    return out;
  }

  function bchFormat(data5) {
    var rem = data5, i;
    for (i = 0; i < 10; i++) { rem = (rem << 1) ^ ((rem >> 9) * 0x537); }
    return (((data5 << 10) | (rem & 0x3FF)) ^ 0x5412) & 0x7FFF;
  }

  var MASKS = [
    function (i, j) { return (i + j) % 2 === 0; },
    function (i) { return i % 2 === 0; },
    function (i, j) { return j % 3 === 0; },
    function (i, j) { return (i + j) % 3 === 0; },
    function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; },
    function (i, j) { return (i * j) % 2 + (i * j) % 3 === 0; },
    function (i, j) { return ((i * j) % 2 + (i * j) % 3) % 2 === 0; },
    function (i, j) { return ((i + j) % 2 + (i * j) % 3) % 2 === 0; }
  ];

  function buildMatrix(v, codewords, mask) {
    var n = 17 + 4 * v;
    var m = [], reserved = [], r, c, i;
    for (r = 0; r < n; r++) { m.push(new Array(n).fill(null)); reserved.push(new Array(n).fill(false)); }

    function setFinder(r0, c0) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var rr = r0 + dr, cc = c0 + dc;
          if (rr < 0 || cc < 0 || rr >= n || cc >= n) { continue; }
          var dark = (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) || (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
          m[rr][cc] = dark; reserved[rr][cc] = true;
        }
      }
    }
    setFinder(0, 0); setFinder(0, n - 7); setFinder(n - 7, 0);

    for (i = 8; i < n - 8; i++) {
      m[6][i] = i % 2 === 0; reserved[6][i] = true;
      m[i][6] = i % 2 === 0; reserved[i][6] = true;
    }

    var centers = ALIGN[v];
    for (var a = 0; a < centers.length; a++) {
      for (var b = 0; b < centers.length; b++) {
        var cr = centers[a], cc = centers[b];
        if ((a === 0 && b === 0) || (a === 0 && b === centers.length - 1) || (a === centers.length - 1 && b === 0)) { continue; }
        for (var dr = -2; dr <= 2; dr++) {
          for (var dc = -2; dc <= 2; dc++) {
            m[cr + dr][cc + dc] = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            reserved[cr + dr][cc + dc] = true;
          }
        }
      }
    }

    // Format-Info-Platzhalter reservieren (werden nach Mask-Wahl gesetzt)
    for (i = 0; i <= 8; i++) {
      if (!reserved[8][i]) { reserved[8][i] = true; }
      if (!reserved[i][8]) { reserved[i][8] = true; }
    }
    for (i = 0; i < 8; i++) { reserved[n - 1 - i][8] = true; reserved[8][n - 1 - i] = true; }
    reserved[n - 8][8] = true; // dunkles Modul

    // Daten zigzag
    var maskFn = MASKS[mask];
    var bitIndex = 7, byteIndex = 0, inc = -1, row = n - 1;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) { col -= 1; }
      while (true) {
        for (c = 0; c < 2; c++) {
          var cc2 = col - c;
          if (!reserved[row][cc2]) {
            var dark = false;
            if (byteIndex < codewords.length) { dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1; }
            if (maskFn(row, cc2)) { dark = !dark; }
            m[row][cc2] = dark;
            bitIndex--;
            if (bitIndex === -1) { byteIndex++; bitIndex = 7; }
          }
        }
        row += inc;
        if (row < 0 || row >= n) { row -= inc; inc = -inc; break; }
      }
    }

    // Format-Info schreiben (EC L = 01)
    var bits = bchFormat((1 << 3) | mask);
    for (i = 0; i < 15; i++) {
      var mod = ((bits >> i) & 1) === 1;
      if (i < 6) { m[i][8] = mod; }
      else if (i < 8) { m[i + 1][8] = mod; }
      else { m[n - 15 + i][8] = mod; }
      if (i < 8) { m[8][n - 1 - i] = mod; }
      else if (i < 9) { m[8][15 - i] = mod; }
      else { m[8][14 - i] = mod; }
    }
    m[n - 8][8] = true;
    return m;
  }

  function penalty(m) {
    var n = m.length, score = 0, r, c, run, i;
    for (r = 0; r < n; r++) {
      run = 1;
      for (c = 1; c < n; c++) {
        if (m[r][c] === m[r][c - 1]) { run++; } else { if (run >= 5) { score += 3 + (run - 5); } run = 1; }
      }
      if (run >= 5) { score += 3 + (run - 5); }
    }
    for (c = 0; c < n; c++) {
      run = 1;
      for (r = 1; r < n; r++) {
        if (m[r][c] === m[r - 1][c]) { run++; } else { if (run >= 5) { score += 3 + (run - 5); } run = 1; }
      }
      if (run >= 5) { score += 3 + (run - 5); }
    }
    for (r = 0; r < n - 1; r++) {
      for (c = 0; c < n - 1; c++) {
        if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) { score += 3; }
      }
    }
    var pat = [true, false, true, true, true, false, true];
    function matchAt(get, idx, len) {
      for (var k = 0; k < 7; k++) { if (get(idx + k) !== pat[k]) { return false; } }
      var light = 0;
      for (var k2 = 1; k2 <= 4; k2++) {
        var p = idx - k2, q = idx + 7 + k2 - 1;
        if (p >= 0 && !get(p)) { light++; }
        if (q < len && !get(q)) { light++; }
      }
      return light >= 4;
    }
    for (r = 0; r < n; r++) {
      for (c = 0; c + 7 <= n; c++) {
        if (matchAt(function (k) { return m[r][k]; }, c, n)) { score += 40; }
        if (matchAt(function (k) { return m[k][r]; }, c, n)) { score += 40; }
      }
    }
    var dark = 0;
    for (r = 0; r < n; r++) { for (c = 0; c < n; c++) { if (m[r][c]) { dark++; } } }
    var ratio = dark * 100 / (n * n);
    score += 10 * Math.floor(Math.abs(ratio - 50) / 5);
    return score;
  }

  function qrMatrix(text) {
    var bytes = utf8Bytes(text);
    var v = pickVersion(bytes.length);
    if (v === 0) { return null; }
    var data = buildData(bytes, v);
    var all = addEccInterleave(data, v);
    var best = null, bestScore = Infinity, mask;
    for (mask = 0; mask < 8; mask++) {
      var m = buildMatrix(v, all, mask);
      var s = penalty(m);
      if (s < bestScore) { bestScore = s; best = m; }
    }
    return { size: best.length, modules: best };
  }

  function qrDraw(canvas, text, scale) {
    var qr = qrMatrix(text);
    if (!qr || !canvas || !canvas.getContext) { return false; }
    var quiet = 4;
    var px = Math.max(2, scale || 6);
    var dim = (qr.size + quiet * 2) * px;
    canvas.width = dim;
    canvas.height = dim;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#1c1c1c';
    for (var r = 0; r < qr.size; r++) {
      for (var c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) { ctx.fillRect((c + quiet) * px, (r + quiet) * px, px, px); }
      }
    }
    return true;
  }

  global.qrMatrix = qrMatrix;
  global.qrDraw = qrDraw;
})(typeof window !== 'undefined' ? window : this);
