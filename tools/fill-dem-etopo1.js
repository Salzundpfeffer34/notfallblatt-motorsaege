#!/usr/bin/env node
/*
 * fill-dem-etopo1.js – dem = -9999 ("unbekannt", GeoNames-Platzhalter) per ETOPO1-Gitter füllen.
 *
 * Quelle: ETOPO1 Ice Surface Grid (NOAA/NCEI, public domain), dasselbe binäre Gitter
 *   (etopo1_ice_g_i2.bin, int16 little-endian, 21601 x 10801 Zellen à 1/60°, NODATA -32768),
 *   das die App bereits für das Höhenprofil in sonne-mond.js lädt (js/etopo1.js).
 *   Download: https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO1/data/ice_surface/grid_registered/binary/etopo1_ice_g_i2.bin
 *   Auf dem eigenen Server liegt das Gitter bereits im Webroot (etopo1_ice_g_i2.bin).
 *
 * Die Gitter-Mathematik wird 1:1 aus js/etopo1.js übernommen (kein zweites Modell).
 *
 * Aufruf:
 *   node tools/fill-dem-etopo1.js --sql ort-db.sql --grid etopo1_ice_g_i2.bin --out dem-etopo1.patch.sql
 *   node tools/fill-dem-etopo1.js --sql ort-db.sql --grid etopo1_ice_g_i2.bin --out-sql ort-db-dem.sql
 *
 * Optionen:
 *   --sql DATEI        Eingabedatei (ort-db.sql; 8-, 9- oder 16-Spalten-Schema, auch Megazeilen)
 *   --grid DATEI       ETOPO1-Binärgitter (etopo1_ice_g_i2.bin, ca. 467 MB)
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

function help() {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 30).join('\n').replace(/^ \* ?/gm, ''));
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

// ein Tupel ('a','b',1,...) ab Position pos (steht auf '(') parsen; liefert Felder mit Text + Position
function parseTuple(s, pos) {
  const fields = [];
  let i = pos + 1, fStart = i, inStr = false;
  while (i < s.length) {
    const c = s[i];
    if (inStr) {
      if (c === '\\') { i += 2; continue; }
      if (c === "'") { inStr = false; }
      i++; continue;
    }
    if (c === "'") { inStr = true; i++; continue; }
    if (c === ',') { fields.push({ start: fStart, end: i, text: s.slice(fStart, i) }); i++; fStart = i; continue; }
    if (c === ')') { fields.push({ start: fStart, end: i, text: s.slice(fStart, i) }); return { fields: fields, end: i + 1 }; }
    i++;
  }
  return null;
}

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
  if (!fs.existsSync(o.grid)) { console.error('Gitter nicht gefunden: ' + o.grid + ' (siehe --help: NOAA-Download bzw. Datei vom Webroot)'); process.exit(1); }

  console.error('lese Gitter: ' + o.grid + ' ...');
  const grid = fs.readFileSync(o.grid);
  if (grid.length < GRID_BYTES) {
    console.error('WARNUNG: Gitter ist nur ' + grid.length + ' Bytes (erwartet ' + GRID_BYTES + ') – etopo1Elev liefert null.');
  }

  console.error('lese SQL: ' + o.sql + ' ...');
  const sqlText = fs.readFileSync(o.sql, 'utf8');

  const reInsert = /INSERT\s+INTO\s+`?orte`?\s*\(([^)]*)\)\s*VALUES/gi;
  const stats = { inserts: 0, rows: 0, todo: 0, filled: 0, nodata: 0, seaNeg: 0, fallback: 0 };
  const edits = [];
  let m;
  while ((m = reInsert.exec(sqlText)) !== null) {
    stats.inserts++;
    const cols = m[1].split(',').map(function (c) { return c.trim().replace(/`/g, '').toLowerCase(); });
    const iLat = cols.indexOf('lat'), iLon = cols.indexOf('lon'), iDem = cols.indexOf('dem');
    const iGid = cols.indexOf('geonameid'), iNorm = cols.indexOf('norm');
    if (iLat < 0 || iLon < 0 || iDem < 0) { console.error('INSERT ohne lat/lon/dem – übersprungen'); continue; }
    let pos = m.index + m[0].length;
    for (;;) {
      while (pos < sqlText.length && (sqlText[pos] === ' ' || sqlText[pos] === '\n' || sqlText[pos] === '\r' || sqlText[pos] === '\t')) pos++;
      if (sqlText[pos] === ',') { pos++; continue; }
      if (sqlText[pos] !== '(') break;
      const t = parseTuple(sqlText, pos);
      if (!t) break;
      pos = t.end;
      stats.rows++;
      const demText = t.fields[iDem] ? t.fields[iDem].text.trim() : '';
      const isTodo = demText === '-9999' || (o.includeNull && demText.toUpperCase() === 'NULL');
      if (!isTodo) continue;
      stats.todo++;
      const lat = parseFloat(t.fields[iLat].text), lon = parseFloat(t.fields[iLon].text);
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const elev = E.etopo1Elev(lat, lon, grid);
      if (elev === null) { stats.nodata++; continue; }
      let demVal = elev;
      if (elev < 0) { if (o.seaNull) { demVal = null; } else { stats.seaNeg++; } }
      const gid = iGid >= 0 && t.fields[iGid] ? t.fields[iGid].text.trim() : '';
      const norm = iNorm >= 0 && t.fields[iNorm] ? unquote(t.fields[iNorm].text) : '';
      if (gid && gid.toUpperCase() !== 'NULL') {
        edits.push({ kind: 'gid', gid: gid, demVal: demVal, demField: t.fields[iDem] });
      } else {
        edits.push({
          kind: 'fb', demVal: demVal, demField: t.fields[iDem],
          norm: norm, latText: t.fields[iLat].text.trim(), lonText: t.fields[iLon].text.trim()
        });
        stats.fallback++;
      }
      stats.filled++;
    }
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
    let out = '', last = 0;
    for (const e of sorted) {
      out += sqlText.slice(last, e.demField.start);
      out += e.demVal === null ? 'NULL' : String(e.demVal);
      last = e.demField.end;
    }
    out += sqlText.slice(last);
    fs.writeFileSync(o.outSql, out);
    console.error('SQL geschrieben: ' + o.outSql + ' (' + fs.statSync(o.outSql).size + ' Bytes)');
    finish();
  }

  function finish() {
    if (stats.filled === 0) { console.error('nichts zu füllen (dem=-9999 nicht gefunden oder Gitter leer/NODATA)'); }
  }
}

main();
