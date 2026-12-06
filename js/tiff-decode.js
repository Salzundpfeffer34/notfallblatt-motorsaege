/* Minimaler Decoder fuer unkomprimierte TIFF-Dateien (Compression = 1, Streifen,
 * 8 oder 16 bit pro Sample, Grau (PhotometricInterpretation 0/1) oder RGB/RGBA (2),
 * PlanarConfiguration = 1). Liefert RGBA-Pixeldaten oder null (z. B. bei Kompression,
 * Tiles oder nicht unterstuetzten Formaten) – rein lokal, ohne Abhaengigkeiten.
 * Wird von js/bild-konv.js als Fallback genutzt, wenn der Browser das TIFF nicht
 * direkt dekodieren kann und kein eingebettetes JPEG vorhanden ist. */

function decodeTiffUncompressed(buf) {
  try {
    var v = new DataView(buf);
    if (!v || v.byteLength < 8) { return null; }
    var bo = v.getUint16(0);
    if (bo !== 0x4949 && bo !== 0x4D4D) { return null; }
    var le = bo === 0x4949;
    function u16(o) { return v.getUint16(o, le); }
    function u32(o) { return v.getUint32(o, le); }
    if (u16(2) !== 42) { return null; }
    var ifd = u32(4);
    if (!(ifd >= 8 && ifd + 2 <= v.byteLength)) { return null; }
    var n = u16(ifd);
    if (n < 1 || n > 500 || ifd + 2 + n * 12 + 4 > v.byteLength) { return null; }
    var tags = {};
    for (var i = 0; i < n; i++) {
      var e = ifd + 2 + i * 12;
      tags[u16(e)] = { typ: u16(e + 2), cnt: u32(e + 4), val: u32(e + 8), off: e + 8 };
    }
    function readVals(t) {
      if (!t || (t.typ !== 1 && t.typ !== 3 && t.typ !== 4)) { return null; }
      var ts = t.typ === 3 ? 2 : (t.typ === 4 ? 4 : 1);
      var base = (t.cnt * ts > 4) ? t.val : t.off;
      var out = [];
      for (var k = 0; k < t.cnt; k++) {
        var p = base + k * ts;
        if (p + ts > v.byteLength) { return null; }
        out.push(t.typ === 3 ? v.getUint16(p, le) : (t.typ === 4 ? v.getUint32(p, le) : v.getUint8(p)));
      }
      return out;
    }
    function one(tag, def) {
      var r = readVals(tags[tag]);
      return (r && r.length) ? r[0] : def;
    }
    var w = one(0x0100, 0), h = one(0x0101, 0);
    if (!w || !h || w > 30000 || h > 30000) { return null; }
    if (one(0x0103, 1) !== 1) { return null; }
    var photo = one(0x0106, 1);
    if (photo !== 0 && photo !== 1 && photo !== 2) { return null; }
    var spp = one(0x0115, 1);
    if (spp < 1 || spp > 4) { return null; }
    if (photo === 2 && spp < 3) { return null; }
    if (one(0x011C, 1) !== 1) { return null; }
    var bitsArr = readVals(tags[0x0102]) || [8];
    var bits = bitsArr[0];
    if (bits !== 8 && bits !== 16) { return null; }
    for (var b = 1; b < bitsArr.length; b++) { if (bitsArr[b] !== bits) { return null; } }
    var rowsPerStrip = one(0x0116, h);
    if (!(rowsPerStrip >= 1)) { rowsPerStrip = h; }
    var offs = readVals(tags[0x0111]);
    if (!offs || !offs.length) { return null; }
    var cnts = readVals(tags[0x0117]) || offs.map(function () { return 0; });
    var bps = bits / 8;
    var rowBytes = w * spp * bps;
    var data = new Uint8ClampedArray(w * h * 4);
    var row0 = 0;
    for (var s = 0; s < offs.length && row0 < h; s++) {
      var stripRows = Math.min(rowsPerStrip, h - row0);
      var baseOff = offs[s];
      var limit = cnts[s] > 0 ? Math.min(baseOff + cnts[s], v.byteLength) : v.byteLength;
      for (var r = 0; r < stripRows; r++) {
        var src = baseOff + r * rowBytes;
        if (src + rowBytes > limit) { break; }
        var dst = (row0 + r) * w * 4;
        for (var x = 0; x < w; x++) {
          var p = src + x * spp * bps;
          var sm = [];
          for (var c = 0; c < spp; c++) {
            sm.push(bits === 16 ? (v.getUint16(p + c * 2, le) >> 8) : v.getUint8(p + c));
          }
          var o = dst + x * 4;
          if (photo === 2) {
            data[o] = sm[0]; data[o + 1] = sm[1]; data[o + 2] = sm[2];
            data[o + 3] = spp >= 4 ? sm[3] : 255;
          } else {
            var g = photo === 0 ? 255 - sm[0] : sm[0];
            data[o] = g; data[o + 1] = g; data[o + 2] = g;
            data[o + 3] = spp >= 2 ? sm[1] : 255;
          }
        }
      }
      row0 += stripRows;
    }
    if (row0 < h) { return null; }
    return { width: w, height: h, data: data };
  } catch (e) {
    return null;
  }
}
