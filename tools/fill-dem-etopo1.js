#!/usr/bin/env node
/*
 * fill-dem-etopo1.js – dem = -9999 ("unbekannt", GeoNames-Platzhalter) per ETOPO1-Gitter füllen.
 *
 * Quelle: ETOPO1 Ice Surface Grid (NOAA/NCEI, public domain), dasselbe binäre Gitter
 *   (etopo1_ice_g_i2.bin, int16 little-endian, 21601 x 10801 Zellen à 1/60°, NODATA -32768),
 *   das die App bereits für das Höhenprofil in sonne-mond.js lädt (js/etopo1.js).
 *   Download/Release-Asset: Tag "etopo1" (etopo1_ice_g_i2.zip) bzw.
 *   https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO1/data/ice_surface/grid_registered/binary/
 *   Auf dem eigenen Server liegt das Gitter bereits im Webroot (etopo1_ice_g_i2.bin).
 *
 * Die Gitter-Mathematik wird 1:1 aus js/etopo1.js übernommen (kein zweites Modell).
 * Die SQL-Datei wird als Buffer byteweise geparst (UTF-8-Mehrbytezeichen kollidieren nie
 * mit den ASCII-Trennern ' ( ) , \ '), dadurch laufen auch Megadumps > 512 MB.
 *
 * Aufruf:
 *   node tools/fill-dem-etopo1.js --sql ort-db.sql --grid etopo1_ice_g_i2.bin --out dem-etopo1.patch.sql
 *   node tools/fill-dem-etopo1.js --sql ort-db.sql --grid etopo1_ice_g_i2.bin --out-sql ort-db-dem.sql
 *
 * Optionen:
 *   --sql DATEI        Eingabedatei (ort-db.sql; 8-, 9- oder 16-Spalten-Schema, auch Megazeilen)
 *   --grid DATEI       ETOPO1-Binärgitter (etopo1_ice_g_i2.bin, 466624802 Bytes)
 *   --out DATEI        Patch-SQL mit UPDATEs (zum Einspielen in die laufende MySQL-DB)
 *   --out-sql DATEI    komplette SQL-Datei neu schreiben (dem ersetzt; für Release-Asset/Neuimport)
 *   --sea-null         negative ETOPO1-Werte (Meerestiefe) als NULL schreiben statt -4000 usw.
 *   --include-null     zusätzlich dem = NULL füllen (nicht nur -9999)
 *   --batch N          UPDATE-Batch-Grösse (Default: 1000)
 *
 * Patch einspielen:  mysql -u USER -p notfallblatt < dem-etopo1.patch.sql
 *
 * Hinweis: dem ist SMALLINT – ETOPO1 reicht von ca. -10984 m (Marianengraben) bis +8848 m,
 *   passt also hinein. ort-db.php gibt reale Werte (auch negative) als Zahl aus,
 *   nur <= -9999 wird weiterhin als null ausgegeben.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const etopoSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'etopo1.js'), 'utf8');
const E = new Function(etopoSrc + '\nreturn { etopo1Elev: etopo1Elev, ETOPO1_NCOL: ETOPO1_NCOL, ETOPO1_NROW: ETOPO1_NROW, ETOPO1_NODATA: ETOPO1_NODATA };')();
const GRID_BYTES = E.ETOPO1_NCOL * E.ETOPO1_NROW * 2;

const B_LP = 0x28, B_RP = 0x29, B_COMMA = 0x2C, B_QUOTE = 0x27, B_BS = 0x5C;

function help() {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 32).join('\n').replace(/^ \* ?/gm, ''));
}

function parseArgs(argv) {
  const o = { sql: null, grid: null, out: null, outSql: null, seaNull: false, includeNull: false, batch: 1000 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '--sql': o.sql = argv[++i]; break;
      case '--grid': o.grid = argv[++i]; break;
      case '--out': o.out = argv[++i]; break;
      case '--out-sql': o.outSql = argv[++i]; break;
      case '--sea-null': o.seaNull = true; break;
      case '--include-null': o.includeNull = true; break;
      case '--batch': o.batch = parseInt(argv[++i], 10) || 1000; break;
      case '--help': case '-h': help(); process.exit(0); break;
      default: console.error('unbekannte Option: ' + a + ' (--help für Hilfe)'); process.exit(2);
    }
  }
  if (!o.sql || !o.grid || (!o.out && !o.outSql)) {
    console.error('Pflicht: --sql DATEI --grid DATEI und --out DATEI oder --out-sql DATEI (--help für Hilfe)');
    process.exit(2);
  }
  return o;
}

// naechste INSERT-Header-Position ab from (case-insensitive, byteweise, O(n) gesamt)
function nextInsert(buf, from) {
  const pat = 'insert into';
  const L = buf.length, PL = pat.length;
  for (let i = from; i + PL <= L; i++) {
    let ok = true;
    for (let j = 0; j < PL; j++) {
      let c = buf[i + j];
      if (c >= 0x41 && c <= 0x5A) c += 0x20;
      if (c !== pat.charCodeAt(j)) { ok = false; break; }
    }
    if (ok) return i;
  }
  return -1;
}

// dem-Feld auf -9999 / NULL pruefen ohne String-Allokation pro Zeile
function demIsTodo(buf, f, includeNull) {
  let s = f.start, e = f.end;
  while (s < e && isWs(buf[s])) s++;
  while (e > s && isWs(buf[e - 1])) e--;
  const len = e - s;
  if (len === 5 && buf[s] === 0x2D && buf[s + 1] === 0x39 && buf[s + 2] === 0x39 && buf[s + 3] === 0x39 && buf[s + 4] === 0x39) return true;
  if (includeNull && len === 4 && buf.toString('latin1', s, e).toUpperCase() === 'NULL') return true;
  return false;
}

function isWs(c) { return c === 0x20 || c === 0x0A || c === 0x0D || c === 0x09; }

// ein Tupel ab Position pos (steht auf '(') byteweise parsen
function parseTuple(buf, pos) {
  const fields = [];
  const L = buf.length;
  let i = pos + 1, fStart = i, inStr = false;
  while (i < L) {
    const c = buf[i];
    if (inStr) {
      if (c === B_BS) { i += 2; continue; }
      if (c === B_QUOTE) inStr = false;
      i++; continue;
    }
    if (c === B_QUOTE) { inStr = true; i++; continue; }
    if (c === B_COMMA) { fields.push({ start: fStart, end: i }); i++; fStart = i; continue; }
    if (c === B_RP) { fields.push({ start: fStart, end: i }); return { fields: fields, end: i + 1 }; }
    i++;
  }
  return null;
}

function fieldText(buf, f) { return buf.toString('utf8', f.start, f.end); }

function unquote(t) {
  t = t.trim();
  if (t.length >= 2 && t[0] === "'" && t[t.length - 1] === "'") {
    return t.slice(1, -1).replace(/\\(.)/g, '$1');
  }
  return t;
}

function sqlStr(t) { return "'" + t.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }

function main() {
  const o = parseArgs(process.argv);
  if (!fs.existsSync(o.sql)) { console.error('SQL-Datei nicht gefunden: ' + o.sql); process.exit(1); }
  if (!fs.existsSync(o.grid)) { console.error('Gitter nicht gefunden: ' + o.grid + ' (siehe --help: Release-Asset Tag "etopo1" bzw. NOAA-Download bzw. Datei vom Webroot)'); process.exit(1); }

  console.error('lese Gitter: ' + o.grid + ' ...');
  const grid = fs.readFileSync(o.grid);
  if (grid.length < GRID_BYTES) {
    console.error('WARNUNG: Gitter ist nur ' + grid.length + ' Bytes (erwartet ' + GRID_BYTES + ') – etopo1Elev liefert null.');
  }

  console.error('lese SQL: ' + o.sql + ' ...');
  const buf = fs.readFileSync(o.sql);

  const stats = { inserts: 0, rows: 0, todo: 0, filled: 0, nodata: 0, seaNeg: 0, fallback: 0 };
  const edits = [];
  let h = nextInsert(buf, 0);
  while (h >= 0) {
    // Spaltenliste zwischen '(' und ')'
    let p = buf.indexOf('(', h);
    if (p < 0) break;
    let q = buf.indexOf(')', p);
    if (q < 0) break;
    const cols = buf.toString('utf8', p + 1, q).split(',').map(function (c) { return c.trim().replace(/`/g, '').toLowerCase(); });
    const iLat = cols.indexOf('lat'), iLon = cols.indexOf('lon'), iDem = cols.indexOf('dem');
    const iGid = cols.indexOf('geonameid'), iNorm = cols.indexOf('norm');
    // VALUES steht direkt nach der Spaltenliste (kleines Fenster, kein Voll-Scan)
    const win = buf.toString('latin1', q + 1, Math.min(q + 40, buf.length)).toLowerCase();
    const vRel = win.indexOf('values');
    const v = vRel < 0 ? -1 : q + 1 + vRel;
    if (iLat < 0 || iLon < 0 || iDem < 0 || v < 0) { h = nextInsert(buf, q + 1); continue; }
    stats.inserts++;
    let pos = v + 6;
    for (;;) {
      while (pos < buf.length && isWs(buf[pos])) pos++;
      if (buf[pos] === B_COMMA) { pos++; continue; }
      if (buf[pos] !== B_LP) break;
      const t = parseTuple(buf, pos);
      if (!t) break;
      pos = t.end;
      stats.rows++;
      if (!t.fields[iDem] || !demIsTodo(buf, t.fields[iDem], o.includeNull)) continue;
      stats.todo++;
      const lat = parseFloat(fieldText(buf, t.fields[iLat]));
      const lon = parseFloat(fieldText(buf, t.fields[iLon]));
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const elev = E.etopo1Elev(lat, lon, grid);
      if (elev === null) { stats.nodata++; continue; }
      let demVal = elev;
      if (elev < 0) { if (o.seaNull) { demVal = null; } else { stats.seaNeg++; } }
      const gid = iGid >= 0 && t.fields[iGid] ? fieldText(buf, t.fields[iGid]).trim() : '';
      const norm = iNorm >= 0 && t.fields[iNorm] ? unquote(fieldText(buf, t.fields[iNorm])) : '';
      if (gid && gid.toUpperCase() !== 'NULL') {
        edits.push({ kind: 'gid', gid: gid, demVal: demVal, demField: t.fields[iDem] });
      } else {
        edits.push({
          kind: 'fb', demVal: demVal, demField: t.fields[iDem],
          norm: norm, latText: fieldText(buf, t.fields[iLat]).trim(), lonText: fieldText(buf, t.fields[iLon]).trim()
        });
        stats.fallback++;
      }
      stats.filled++;
    }
    h = nextInsert(buf, pos);
  }

  console.error('gelesen: ' + stats.rows + ' Datensaetze in ' + stats.inserts + ' INSERT-Batches');
  console.error('dem=-9999' + (o.includeNull ? '/NULL' : '') + ': ' + stats.todo +
    ' | gefüllt: ' + stats.filled + ' (davon negativ/Meer: ' + stats.seaNeg + ')' +
    ' | NODATA übersprungen: ' + stats.nodata +
    ' | ohne geonameid (Fallback norm+lat+lon): ' + stats.fallback);

  if (o.out) {
    const w = fs.createWriteStream(o.out);
    w.write('-- dem-etopo1.patch.sql – dem=-9999 per ETOPO1 (NOAA/NCEI, public domain, Gitter etopo1_ice_g_i2.bin) gefüllt\n' +
      '-- Einspielen: mysql -u USER -p notfallblatt < dem-etopo1.patch.sql\n' +
      '-- Erzeugt von tools/fill-dem-etopo1.js am ' + new Date().toISOString().slice(0, 10) + '\n');
    let gidBuf = [], fbBuf = [];
    function flush() {
      if (gidBuf.length) {
        w.write('UPDATE orte SET dem = CASE geonameid ' +
          gidBuf.map(function (e) { return 'WHEN ' + e.gid + ' THEN ' + (e.demVal === null ? 'NULL' : e.demVal); }).join(' ') +
          ' ELSE dem END WHERE geonameid IN (' + gidBuf.map(function (e) { return e.gid; }).join(',') + ');\n');
        gidBuf = [];
      }
      for (const e of fbBuf) {
        w.write('UPDATE orte SET dem = ' + (e.demVal === null ? 'NULL' : e.demVal) +
          ' WHERE norm = ' + sqlStr(e.norm) + ' AND lat = ' + e.latText + ' AND lon = ' + e.lonText + ';\n');
      }
      fbBuf = [];
    }
    for (const e of edits) {
      if (e.kind === 'gid') { gidBuf.push(e); if (gidBuf.length >= o.batch) flush(); }
      else { fbBuf.push(e); if (fbBuf.length >= o.batch) flush(); }
    }
    flush();
    w.end();
    w.on('finish', function () {
      console.error('Patch geschrieben: ' + o.out + ' (' + fs.statSync(o.out).size + ' Bytes)');
      finish();
    });
  } else {
    const sorted = edits.slice().sort(function (a, b) { return a.demField.start - b.demField.start; });
    const parts = [];
    let last = 0;
    for (const e of sorted) {
      parts.push(buf.slice(last, e.demField.start));
      parts.push(Buffer.from(e.demVal === null ? 'NULL' : String(e.demVal), 'utf8'));
      last = e.demField.end;
    }
    parts.push(buf.slice(last));
    fs.writeFileSync(o.outSql, Buffer.concat(parts));
    console.error('SQL geschrieben: ' + o.outSql + ' (' + fs.statSync(o.outSql).size + ' Bytes)');
    finish();
  }

  function finish() {
    if (stats.filled === 0) { console.error('nichts zu füllen (dem=-9999 nicht gefunden oder Gitter leer/NODATA)'); }
  }
}

main();
