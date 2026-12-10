// Node-Test ohne Abhängigkeiten: testet die reinen Funktionen aus koordinaten/index.html
// (Konverter-Mathematik, Parser, EXIF-GPS) sowie die Beispiel-Chips aus dem Markup.
// Aufruf: node tests/run-tests.js   (Exit-Code 1 bei Fehler)
'use strict';
const fs = require('fs');
const path = require('path');
const deRaw = fs.readFileSync(path.join(__dirname, '..', 'js', 'texte-de.js'), 'utf8').replace(/\\u([0-9a-fA-F]{4})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); });

const html = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8')
  + '\n/*JS*/\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'koordinaten.js'), 'utf8');
const KONV_LANGS_ALL = ['en','fr','it','es','pt'].map(l => fs.readFileSync(path.join(__dirname, '..', 'js', 'konv-texte-' + l + '.js'), 'utf8')).join('\n');

function extract(startMarker, endMarker) {
  const a = html.indexOf(startMarker);
  const b = html.indexOf(endMarker, a);
  if (a < 0 || b < 0) { throw new Error('Marker nicht gefunden: ' + startMarker); }
  return html.slice(a, b);
}

const code = extract('function utmZoneFromLon', 'function parseInput')   // Konverter, Parser, exifGps/XMP
  + '\n' + extract('function parseInput', 'function formatNum')
  + '\nfunction t(k){return k;}\n';

const F = new Function(code + '\nreturn { parseInput, exifGps, parseExifTimeStr, sortPhotoPoints, photoPointLine, distM, filterMinDist, filterMinDistTime, latlonToUtm, utmToLatLon, latlonToMgrs, mgrsToLatLon, latlonToLv95, lv95ToLatLon, latlonToMercator, mercatorToLatLon };')();

let failures = 0;
function ok(name, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + name);
  if (!cond) { failures++; }
}
function near(a, b, eps) { return Math.abs(a - b) <= eps; }
/* Dark-Mode-Regeln sind mit :root:not([data-theme="light"]) eingegrenzt (Schalter
   «Dark Mode aus»). Fuer die Farb-/Selektor-Pruefungen wird die Eingrenzung entfernt,
   damit die Zusicherungen unabhaengig von der Schalter-Technik bleiben. */
function ohneGate(t) {
  return String(t)
    .replace(/:root:not\(\[data-theme="light"\]\) (.)/g, function (m, ch) { return ch === '{' ? ':root {' : ch; })
    .replace(/:root\[data-theme="dark"\] (.)/g, function (m, ch) { return ch === '{' ? ':root {' : ch; })
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s*\{\s*/g, ' { ')
    .replace(/\s*\}\s*/g, ' } ')
    .replace(/\s+/g, ' ');
}

// --- 1. Beispiele aus der Hilfeseite müssen parsen -------------------------
const cases = [
  ['48.8566, 2.3522', 48.8566, 2.3522],                       // Paris WGS84
  ["41° 54' 10.1\" N, 12° 29' 47\" E", 41.9028056, 12.4963889], // Rom DMS
  ["41°54'10.1\"N 12°29'47\"E", 41.9028056, 12.4963889],        // Rom DMS kompakt
  ["48° 51' 23.8\" N, 2° 21' 7.9\" E", 48.8566111, 2.3521944], // Paris DMS
  ["48° 51.396' N, 2° 21.132' E", 48.8566, 2.3522],             // Paris Dezimalminuten
  ['N40 42.767 W74 00.367', 40.7127833, -74.0061167],           // New York Dezimalminuten
  ['2624043, 1096620', 46.0207, 7.7491],                        // Zermatt LV95
  ["2'624'043, 1'096'620", 46.0207, 7.7491],                    // Zermatt LV95 mit Apostroph
  ['30U 699316 5710164', 51.5074, -0.1278],                     // London UTM
  ['54SUE8843349290', 35.6812, 139.7671],                       // Tokio MGRS
  ['54SUE 88433 49290', 35.6812, 139.7671],                     // Tokio MGRS mit Leerzeichen
  ['-8238310, 4970072', 40.7128, -74.0060],                     // New York Mercator
];
for (const [inp, lat, lon] of cases) {
  try {
    const r = F.parseInput(inp, 'auto', false);
    ok('parseInput ' + JSON.stringify(inp), near(r.lat, lat, 0.001) && near(r.lon, lon, 0.001));
  } catch (e) {
    ok('parseInput ' + JSON.stringify(inp) + ' -> threw: ' + e.message, false);
  }
}

// --- 2. Alle Beispiel-Chips aus dem Markup müssen parsen -------------------
const chips = [...html.matchAll(/data-q="([^"]+)"/g)]
  .map(m => m[1].replace(/&quot;/g, '"').replace(/&#176;/g, '°').replace(/&prime;/g, "'").replace(/&Prime;/g, '"').replace(/&#8242;/g, '′').replace(/&#8243;/g, '″'));
ok('Chips gefunden: ' + chips.length, chips.length >= 8);
for (const c of chips) {
  try {
    const r = F.parseInput(c, 'auto', false);
    ok('chip ' + JSON.stringify(c), isFinite(r.lat) && isFinite(r.lon) && Math.abs(r.lat) <= 90 && Math.abs(r.lon) <= 180);
  } catch (e) {
    ok('chip ' + JSON.stringify(c) + ' -> threw: ' + e.message, false);
  }
}

// --- 3. Roundtrips ----------------------------------------------------------
{
  const ll = F.lv95ToLatLon(2600000, 1200000); // Bern (Referenz swisstopo)
  ok('LV95 Bern 2600000/1200000 -> ~46.9511, 7.4386', near(ll.lat, 46.9511, 0.001) && near(ll.lon, 7.4386, 0.001));
  const back = F.latlonToLv95(ll.lat, ll.lon);
  ok('LV95 roundtrip', near(back.east, 2600000, 5) && near(back.north, 1200000, 5));
}
{
  const u = F.latlonToUtm(47.376895, 8.541694);
  const ll = F.utmToLatLon(u.zone, u.east, u.north, false);
  ok('UTM roundtrip', near(ll.lat, 47.376895, 1e-6) && near(ll.lon, 8.541694, 1e-6));
  ok('UTM Zone Zürich = 32', u.zone === 32);
}
{
  const m = F.latlonToMgrs(47.376895, 8.541694);
  const ll = F.mgrsToLatLon(m);
  ok('MGRS roundtrip ' + m, near(ll.lat, 47.376895, 1e-4) && near(ll.lon, 8.541694, 1e-4));
}
{
  const mc = F.latlonToMercator(47.376895, 8.541694);
  const ll = F.mercatorToLatLon(mc.x, mc.y);
  ok('Mercator roundtrip', near(ll.lat, 47.376895, 1e-6) && near(ll.lon, 8.541694, 1e-6));
}

// --- 4. exifGps: synthetische Dateien ---------------------------------------
function buildIfd(magicLo, magicHi, latD, latM, latS, latRef, lonD, lonM, lonS, lonRef) {
  const b = Buffer.alloc(128);
  b.write('II', 0, 'ascii');
  b.writeUInt8(magicLo, 2); b.writeUInt8(magicHi, 3);
  b.writeUInt32LE(8, 4);                       // IFD0 at offset 8
  b.writeUInt16LE(1, 8);                       // 1 entry
  b.writeUInt16LE(0x8825, 10); b.writeUInt16LE(4, 12); b.writeUInt32LE(1, 14); b.writeUInt32LE(26, 18);
  b.writeUInt32LE(0, 22);                      // next IFD
  b.writeUInt16LE(4, 26);                      // GPS IFD: 4 entries
  b.writeUInt16LE(1, 28); b.writeUInt16LE(2, 30); b.writeUInt32LE(2, 32); b.write(latRef, 36, 'ascii');
  b.writeUInt16LE(2, 40); b.writeUInt16LE(5, 42); b.writeUInt32LE(3, 44); b.writeUInt32LE(80, 48);
  b.writeUInt16LE(3, 52); b.writeUInt16LE(2, 54); b.writeUInt32LE(2, 56); b.write(lonRef, 60, 'ascii');
  b.writeUInt16LE(4, 64); b.writeUInt16LE(5, 66); b.writeUInt32LE(3, 68); b.writeUInt32LE(104, 72);
  b.writeUInt32LE(0, 76);
  const rats = [[latD, 1], [latM, 1], [Math.round(latS * 10), 10], [lonD, 1], [lonM, 1], [Math.round(lonS * 10), 10]];
  let off = 80;
  for (const [n, d] of rats) { b.writeUInt32LE(n, off); b.writeUInt32LE(d, off + 4); off += 8; }
  return b;
}
function toAB(buf) { return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength); }
function jpegWrap(payload) {
  const seg = Buffer.alloc(4);
  seg.writeUInt16BE(0xFFE1, 0); seg.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xFF, 0xD8]), seg, payload, Buffer.from([0xFF, 0xD9])]);
}
{
  const rw2 = buildIfd(0x55, 0x00, 47, 22, 36.8, 'N', 8, 32, 30.1, 'E'); // "IIU\0"
  const r = F.exifGps(toAB(rw2));
  ok('exifGps RW2 (magic 0x0055)', r && near(r.lat, 47.3768889, 1e-4) && near(r.lon, 8.5416944, 1e-4));
}
{
  const orf = buildIfd(0x52, 0x4F, 33, 48, 12.0, 'S', 122, 16, 24.0, 'W'); // "IIRO", Süden/Westen
  const r = F.exifGps(toAB(orf));
  ok('exifGps ORF (magic 0x4F52, S/W negativ)', r && near(r.lat, -33.8033333, 1e-4) && near(r.lon, -122.2733333, 1e-4));
}
{
  const tiff = buildIfd(0x2A, 0x00, 47, 22, 36.8, 'N', 8, 32, 30.1, 'E');
  const jpeg = jpegWrap(Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]));
  const r = F.exifGps(toAB(jpeg));
  ok('exifGps JPEG+EXIF', r && near(r.lat, 47.3768889, 1e-4) && near(r.lon, 8.5416944, 1e-4));
}
{
  const xmp = '<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="47.376895" exif:GPSLongitude="8.541694"/></rdf:RDF></x:xmpmeta>';
  const payload = Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'binary'), Buffer.from(xmp, 'utf8')]);
  const r = F.exifGps(toAB(jpegWrap(payload)));
  ok('exifGps JPEG+XMP only', r && near(r.lat, 47.376895, 1e-6) && near(r.lon, 8.541694, 1e-6));

{
  const t0 = F.parseExifTimeStr('2026:11:20 14:03:05');
  ok('parseExifTimeStr: gültig -> UTC-ms; leer/kaputt -> null', t0 === Date.UTC(2026, 10, 20, 14, 3, 5) && F.parseExifTimeStr('') === null && F.parseExifTimeStr('20.11.2026 14:03') === null && F.parseExifTimeStr(null) === null);
  const pts = [{ lat: 1, lon: 1, time: 300, name: 'c.jpg' }, { lat: 2, lon: 2, time: null, name: 'z.jpg' }, { lat: 3, lon: 3, time: 100, name: 'a.jpg' }, { lat: 4, lon: 4, time: 100, name: 'b.jpg' }];
  const sp = F.sortPhotoPoints(pts);
  ok('sortPhotoPoints: Zeit aufsteigend, ohne Zeit zuletzt, Namens-Tiebreak; photoPointLine', sp.map(p => p.name).join(',') === 'a.jpg,b.jpg,c.jpg,z.jpg' && F.photoPointLine({ lat: 47.3768889, lon: 8.5416944 }) === '47.376889, 8.541694');
}
{
  const b = Buffer.alloc(256);
  b.write('II', 0, 'ascii'); b.writeUInt8(0x2A, 2); b.writeUInt8(0, 3); b.writeUInt32LE(8, 4);
  b.writeUInt16LE(2, 8);
  b.writeUInt16LE(0x8825, 10); b.writeUInt16LE(4, 12); b.writeUInt32LE(1, 14); b.writeUInt32LE(60, 18);
  b.writeUInt16LE(0x8769, 22); b.writeUInt16LE(4, 24); b.writeUInt32LE(1, 26); b.writeUInt32LE(120, 30);
  b.writeUInt32LE(0, 34);
  b.writeUInt16LE(4, 60);
  b.writeUInt16LE(1, 62); b.writeUInt16LE(2, 64); b.writeUInt32LE(2, 66); b.write('N', 70, 'ascii');
  b.writeUInt16LE(2, 74); b.writeUInt16LE(5, 76); b.writeUInt32LE(3, 78); b.writeUInt32LE(170, 82);
  b.writeUInt16LE(3, 86); b.writeUInt16LE(2, 88); b.writeUInt32LE(2, 90); b.write('E', 94, 'ascii');
  b.writeUInt16LE(4, 98); b.writeUInt16LE(5, 100); b.writeUInt32LE(3, 102); b.writeUInt32LE(194, 106);
  b.writeUInt32LE(0, 110);
  b.writeUInt16LE(1, 120);
  b.writeUInt16LE(0x9003, 122); b.writeUInt16LE(2, 124); b.writeUInt32LE(20, 126); b.writeUInt32LE(140, 130);
  b.writeUInt32LE(0, 134);
  b.write('2026:11:20 14:03:05\0', 140, 'ascii');
  const rats = [[47, 1], [22, 1], [368, 10], [8, 1], [32, 1], [301, 10]];
  let off = 170;
  for (const [n, d] of rats) { b.writeUInt32LE(n, off); b.writeUInt32LE(d, off + 4); off += 8; }
  const r = F.exifGps(toAB(b));
  ok('exifGps liefert time (DateTimeOriginal 0x9003) als UTC-ms', r && near(r.lat, 47.3768889, 1e-4) && near(r.lon, 8.5416944, 1e-4) && r.time === Date.UTC(2026, 10, 20, 14, 3, 5));
}
ok('koordinaten Foto-Stapel: #batchFiles multiple + accept, #fotosMsg, JS (fotosHandle, slice 256KB, count>5000, capShown, 0x9003, time im exifGps-Return), i18n-Keys in de+en+fr+it+es mit cap 5000', html.indexOf('id="batchFiles"') >= 0 && html.indexOf('multiple') >= 0 && html.indexOf('id="fotosMsg"') >= 0 && html.indexOf('function fotosHandle') >= 0 && html.indexOf('f.slice(0, 262144)') >= 0 && html.indexOf('count > 5000') >= 0 && html.indexOf("t('capShown')") >= 0 && html.indexOf('0x9003') >= 0 && html.indexOf('time: parseExifTimeStr(timeStr)') >= 0 && ['js/koordinaten.js','js/konv-texte-en.js','js/konv-texte-fr.js','js/konv-texte-it.js','js/konv-texte-es.js'].every(f => { const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return s.indexOf('noteFotosFertig') >= 0 && s.indexOf('capShown') >= 0 && s.indexOf('lblBatchFiles') >= 0 && s.indexOf('5000') >= 0; }));

ok('koordinaten Bild-Dropzone Mehrfachauswahl: #bildFile multiple, bildHandleFiles (1 Datei -> bildHandle, mehrere -> fotosHandle + Scroll zu fotosMsg), Drop/Change verdrahtet, lblBild "Bild(er)" im HTML, noteBildStapel in de+en+fr+it+es', html.indexOf('id="bildFile" multiple') >= 0 && html.indexOf('function bildHandleFiles(') >= 0 && html.indexOf('if (list.length === 1) { bildHandle(list[0]); return; }') >= 0 && html.indexOf('fotosHandle(list)') >= 0 && html.indexOf('bildHandleFiles(bildFileEl.files)') >= 0 && html.indexOf('bildHandleFiles(e.dataTransfer.files)') >= 0 && html.indexOf('Bild(er) mit GPS-Daten') >= 0 && ['js/koordinaten.js','js/konv-texte-en.js','js/konv-texte-fr.js','js/konv-texte-it.js','js/konv-texte-es.js'].every(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').indexOf('noteBildStapel') >= 0));
ok('koordinaten Foto-Stapel: GPS wird ANHÄNGEND in #batchInput geschrieben (curVal + addLines), nicht überschrieben (kein "batchInputEl.value = kept.map"), kein Auto-GPX-Download mehr (kein "batchGpx\').click()")', html.indexOf("curVal + '\\n' + addLines") >= 0 && html.indexOf('batchInputEl.value = kept.map') < 0 && html.indexOf("batchGpx').click()") < 0 && html.indexOf('runBatch();') >= 0);

{
  const d = F.distM(47.0, 8.0, 47.0, 8.0001);
  const pts = [{ lat: 47, lon: 8, time: 1, name: 'a' }, { lat: 47, lon: 8.00005, time: 2, name: 'b' }, { lat: 47.001, lon: 8, time: 3, name: 'c' }, { lat: 47.001, lon: 8.00005, time: 4, name: 'd' }];
  const f5 = F.filterMinDist(pts, 5);
  ok('distM (Haversine, ~7,6 m bei 0,0001° Lon auf 47°N) + filterMinDist: Greedy gegen letzten behaltenen Punkt, minM=0 -> alle, leer ok', Math.abs(d - 7.58) < 0.2 && f5.map(p => p.name).join(',') === 'a,c' && F.filterMinDist(pts, 0).length === 4 && F.filterMinDist([], 5).length === 0 && F.filterMinDist(pts, 1000).length === 1);
}
ok('koordinaten Foto-Stapel Dedup: #fotoMinDist select (0/2/5/10/25/50 m, Default 0 m = jeder Punkt selected), filterMinDist+distM im JS, fotosHandle nutzt minD (Fallback 0), i18n-Keys noteFotosDup+lblFotoMinDist in de/en/fr/it/es', html.indexOf('id="fotoMinDist"') >= 0 && html.indexOf('<option value="0" selected>0 m</option>') >= 0 && html.indexOf('function distM(') >= 0 && html.indexOf('function filterMinDist(') >= 0 && html.indexOf('function filterMinDist(') >= 0 && html.indexOf('filterMinDistTime(sorted, minD, minS)') >= 0 && html.indexOf(': 0;') >= 0 && ['js/koordinaten.js','js/konv-texte-en.js','js/konv-texte-fr.js','js/konv-texte-it.js','js/konv-texte-es.js'].every(f => { const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return s.indexOf('noteFotosDup') >= 0 && s.indexOf('lblFotoMinDist') >= 0; }));
}
{
  const pts = [{ lat: 47, lon: 8, time: 0, name: 'a' }, { lat: 47, lon: 8.00005, time: 10000, name: 'b' }, { lat: 47.001, lon: 8, time: 20000, name: 'c' }, { lat: 47.001, lon: 8.00005, time: 30000, name: 'd' }, { lat: 47.001, lon: 8.00005, time: 90000, name: 'e' }, { lat: 47.002, lon: 8, time: 95000, name: 'f' }];
  const names = a => a.map(p => p.name).join(',');
  ok('filterMinDistTime (Option 4: Abstand >= minM zu ALLEN behaltenen ODER Zeitluecke >= minSec zum letzten): (5 m, 60 s) -> a,c,e,f; (5 m, 0) -> a,c,f; (0, 60 s) -> a,e; ohne Zeit bleibt Paar stehen; (0,0) -> alle; leer ok', names(F.filterMinDistTime(pts, 5, 60)) === 'a,c,e,f' && names(F.filterMinDistTime(pts, 5, 0)) === 'a,c,f' && names(F.filterMinDistTime(pts, 0, 60)) === 'a,e' && F.filterMinDistTime([{ lat: 47, lon: 8, time: null }, { lat: 47, lon: 8.00001, time: null }], 5, 60).length === 2 && F.filterMinDistTime(pts, 0, 0).length === 6 && F.filterMinDistTime([], 5, 60).length === 0);
}
ok('koordinaten Foto-Stapel Dedup Option 4: #fotoMinSec select (0/15/30/60/120/300 s, Default 0 s = aus selected), filterMinDistTime im JS, fotosHandle nutzt minD+minS, noteFotosDup mit {e}, i18n lblFotoMinSec in de/en/fr/it/es', html.indexOf('id="fotoMinSec"') >= 0 && html.indexOf('<option value="0" selected>0 s</option>') >= 0 && html.indexOf('function filterMinDistTime(') >= 0 && html.indexOf('filterMinDistTime(sorted, minD, minS)') >= 0 && html.indexOf("replace('{e}', String(minS))") >= 0 && ['js/koordinaten.js','js/konv-texte-en.js','js/konv-texte-fr.js','js/konv-texte-it.js','js/konv-texte-es.js'].every(f => { const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return s.indexOf('lblFotoMinSec') >= 0 && s.indexOf('noteFotosDup') >= 0 && s.indexOf('{e}') >= 0; }));
{
  const plain = Buffer.from([0xFF, 0xD8, 0xFF, 0xD9]);
  ok('exifGps JPEG ohne GPS -> null', F.exifGps(toAB(plain)) === null);
}

// --- 4b. RW2-Varianten: GPS im Exif-Sub-IFD, XMP (0x02BC), ASCII-Rationale ---
function putIfd(b, off, entries) {
  b.writeUInt16LE(entries.length, off);
  entries.forEach((en, i) => {
    const e = off + 2 + i * 12;
    b.writeUInt16LE(en.tag, e); b.writeUInt16LE(en.type, e + 2); b.writeUInt32LE(en.count, e + 4);
    if (en.inline !== undefined) { b.write(en.inline, e + 8, 'latin1'); } else { b.writeUInt32LE(en.off, e + 8); }
  });
  b.writeUInt32LE(0, off + 2 + entries.length * 12);
}
function putRationals(b, off, tri) {
  tri.forEach((r, i) => { b.writeUInt32LE(r[0], off + i * 8); b.writeUInt32LE(r[1], off + i * 8 + 4); });
}
function rawHeader(b, magicLo, magicHi, ifd0) {
  b.write('II', 0, 'ascii'); b.writeUInt8(magicLo, 2); b.writeUInt8(magicHi, 3); b.writeUInt32LE(ifd0, 4);
}
{
  // RW2: GPS-Pointer (0x8825) sitzt im Exif-Sub-IFD (0x8769)
  const b = Buffer.alloc(256);
  rawHeader(b, 0x55, 0x00, 8);
  putIfd(b, 8, [{ tag: 0x8769, type: 4, count: 1, off: 40 }]);          // IFD0 -> ExifIFD @40
  putIfd(b, 40, [{ tag: 0x8825, type: 4, count: 1, off: 64 }]);         // ExifIFD -> GPS @64
  putIfd(b, 64, [
    { tag: 1, type: 2, count: 2, inline: 'N\0\0\0' },
    { tag: 2, type: 5, count: 3, off: 128 },
    { tag: 3, type: 2, count: 2, inline: 'E\0\0\0' },
    { tag: 4, type: 5, count: 3, off: 152 },
  ]);
  putRationals(b, 128, [[47, 1], [22, 1], [368, 10]]);
  putRationals(b, 152, [[8, 1], [32, 1], [301, 10]]);
  const r = F.exifGps(toAB(b));
  ok('exifGps RW2 GPS im Exif-Sub-IFD', r && near(r.lat, 47.3768889, 1e-4) && near(r.lon, 8.5416944, 1e-4));
}
{
  // RW2: GPS nur als XMP in Tag 0x02BC (ApplicationNotes)
  const xmp = '<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="47.376895" exif:GPSLongitude="8.541694" exif:GPSLatitudeRef="N" exif:GPSLongitudeRef="E"/></rdf:RDF></x:xmpmeta>';
  const b = Buffer.alloc(64 + xmp.length + 8);
  rawHeader(b, 0x55, 0x00, 8);
  putIfd(b, 8, [{ tag: 0x02BC, type: 7, count: xmp.length, off: 64 }]);
  b.write(xmp, 64, 'utf8');
  const r = F.exifGps(toAB(b));
  ok('exifGps RW2 XMP (0x02BC)', r && near(r.lat, 47.376895, 1e-6) && near(r.lon, 8.541694, 1e-6));
}
{
  // RW2: GPS-Koordinaten als ASCII-Rationale (Typ 2) "47/1,22/1,368/10"
  const latS = '47/1,22/1,368/10', lonS = '8/1,32/1,301/10';
  const b = Buffer.alloc(256);
  rawHeader(b, 0x55, 0x00, 8);
  putIfd(b, 8, [{ tag: 0x8825, type: 4, count: 1, off: 26 }]);
  putIfd(b, 26, [
    { tag: 1, type: 2, count: 2, inline: 'N\0\0\0' },
    { tag: 2, type: 2, count: latS.length, off: 128 },
    { tag: 3, type: 2, count: 2, inline: 'E\0\0\0' },
    { tag: 4, type: 2, count: lonS.length, off: 160 },
  ]);
  b.write(latS, 128, 'ascii'); b.write(lonS, 160, 'ascii');
  const r = F.exifGps(toAB(b));
  ok('exifGps RW2 ASCII-Rationale', r && near(r.lat, 47.3768889, 1e-4) && near(r.lon, 8.5416944, 1e-4));
}

// --- 4c. RW2 mit eingebettetem JpgFromRaw (0x002E), GPS im EXIF des Preview-JPEG ---
{
  const innerTiff = buildIfd(0x2A, 0x00, 46, 2, 7.3, 'N', 7, 45, 12.3, 'E');
  const innerJpeg = jpegWrap(Buffer.concat([Buffer.from('Exif\0\0', 'binary'), innerTiff]));
  // outer RW2: IFD0 with tag 0x002E (type 7, cnt=len, offset of inner jpeg)
  const jpgOff = 256;
  const b = Buffer.alloc(jpgOff + innerJpeg.length + 16);
  rawHeader(b, 0x55, 0x00, 8);
  putIfd(b, 8, [{ tag: 0x002E, type: 7, count: innerJpeg.length, off: jpgOff }]);
  innerJpeg.copy(b, jpgOff);
  const r = F.exifGps(toAB(b));
  ok('exifGps RW2 JpgFromRaw (0x002E) mit EXIF-GPS im Preview', r && near(r.lat, 46.0353611, 1e-4) && near(r.lon, 7.7534167, 1e-4));
}

// --- 5. gpx-reduce.html: Reduktion (Douglas-Peucker + Limit) & GPX-Output ---
{
  const gpxJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'gpx-reduce.js'), 'utf8');
  const gpxHtml = fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8') + '\n/*JS*/\n' + gpxJs;
  const gpxDe = deRaw;
  ok('gpx-reduce.html: JS extern (js/gpx-reduce.js), kein Inline-Script mehr', gpxHtml.indexOf('src="js/gpx-reduce.js"') >= 0 && !/<script>\n/.test(fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8')));
  ok('DOMParser mit unterstuetztem MIME (text/xml, nicht application/gpx+xml)', gpxHtml.indexOf("parseFromString(text, 'text/xml')") >= 0 && gpxHtml.indexOf("parseFromString(text, 'application/gpx+xml')") < 0);
  ok('Limit-Presets 50/100/250/500 mit Default 250', ['value="50"', 'value="100"', 'value="250" selected', 'value="500"'].every(o => gpxHtml.indexOf(o) >= 0));
  ok('alte Presets 200/1000 entfernt', gpxHtml.indexOf('value="200"') < 0 && gpxHtml.indexOf('value="1000"') < 0);
  ok('Zurück-Link zum Konverter vorhanden', gpxHtml.indexOf('href="koordinaten/index.html"') >= 0);
  ok('Einstellungen (inkl. Limit-Dropdown) sofort sichtbar (kein display:none)', gpxHtml.indexOf('<div class="card" id="settings">') >= 0 && gpxHtml.indexOf('id="settings" style="display:none"') < 0);
  ok('Hinweis wenn noch keine GPX geladen', (gpxHtml + gpxDe).indexOf('Bitte zuerst eine GPX-Datei laden') >= 0);
  ok('nach Reduzieren: run-Button BLEIBT sichtbar (Limit aenderbar + erneut reduzierbar), dl aktiv, Msg weist auf Limit-Aenderung hin', gpxJs.indexOf("getElementById('run').style.display = 'none'") < 0 && gpxJs.indexOf("classList.remove('secondary')") >= 0 && (gpxJs + gpxDe).indexOf('Limit oben') >= 0);
  ok('bei neuer Datei: run wieder sichtbar, dl deaktiviert+secondary', gpxHtml.indexOf("getElementById('run').style.display = ''") >= 0 && gpxHtml.indexOf("dlBtn0.disabled = true") >= 0 && gpxHtml.indexOf("classList.add('secondary')") >= 0);
  ok('gpx-reduce.html: Verwerfen-Button (clearFile) vorhanden; Hint/Labels nennen KEINE Speicher-Details und KEIN Markup-Code mehr (kein localStorage/Arbeitsspeicher/sofort-entfernt/&lt;...&gt; im HTML)', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8'); return h.indexOf('id="clearFile"') >= 0 && h.indexOf('nie localStorage/Cookies') < 0 && h.indexOf('Arbeitsspeicher') < 0 && h.indexOf('sofort entfernt') < 0 && h.indexOf('&lt;') < 0 && h.indexOf('<code>') < 0; })());
  ok('gpx-reduce.html: erster Hint-Satz (Limit + Binaersuche) bleibt sichtbar im <p class="hint">, GPX-Type/Direkt-Detail in ausklappbarem <details class="hint">', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8'); return h.indexOf('Routen erlauben meist max. 250 Punkte') >= 0 && h.indexOf('nie mehr entfernt als nötig.</p>') >= 0 && h.indexOf('<details class="hint">') >= 0 && h.indexOf('trp:ViaPoint') > h.indexOf('<details class="hint">'); })());
  ok('Datenschutz: clearGpx nach Download/Verwerfen loescht Datei aus Speicher (gpx=null, reduced=null, file.value=""), gpx-reduce.js nutzt KEIN localStorage', gpxJs.indexOf('function clearGpx(note)') >= 0 && gpxJs.indexOf('gpx = null; reduced = null;') >= 0 && gpxJs.indexOf('localStorage.getItem') < 0 && gpxJs.indexOf('localStorage.setItem') < 0 && (gpxJs + gpxDe).indexOf('Arbeitsspeicher entfernt') >= 0);
  const G = new Function(gpxJs + '\nreturn { reducePoints, buildGpx, trackKm, haversineKm, gpxLayers };')();
  // synthetische Tour: 2000 Punkte auf gewellter Linie + benannte Punkte
  const pts = [];
  for (let i = 0; i < 2000; i++) {
    const t = i / 1999;
    pts.push({ lat: 46.0 + t * 1.0 + Math.sin(t * 40) * 0.01, lon: 7.0 + t * 1.0, ele: String(500 + i % 100), time: '2026-11-15T10:00:00Z' });
  }
  pts[0].name = 'Parkplatz'; pts[1000].name = 'Hütte'; pts[1999].name = 'Gipfel';
  const forced = [0, 1000, 1999];
  const res = G.reducePoints(pts, 100, forced, 10);
  ok('reducePoints: <= Limit', res.indices.length <= 100);
  ok('reducePoints: Start/Ziel/benannt behalten', res.indices.indexOf(0) >= 0 && res.indices.indexOf(1999) >= 0 && res.indices.indexOf(1000) >= 0);
  ok('reducePoints: sortiert & eindeutig', res.indices.every((v, i, a) => i === 0 || a[i - 1] < v));
  const kept = res.indices.map(i => pts[i]);
  const xml = G.buildGpx({ trkpts: pts, wpts: [{ lat: 46.0, lon: 7.0, name: 'Parkplatz' }], trkName: 'Testtour & Co' }, kept, { keepMeta: true, asRoute: true });
  const nTrk = (xml.match(/<trkpt /g) || []).length;
  ok('buildGpx: trkpt-Anzahl = reduziert (' + nTrk + ')', nTrk === kept.length);
  ok('buildGpx: rte vorhanden', xml.indexOf('<rte>') >= 0 && (xml.match(/<rtept /g) || []).length === kept.length);
  ok('buildGpx: Schema-Reihenfolge metadata<wpt<rte<trk (BaseCamp!)', xml.indexOf('<metadata>') < xml.indexOf('<trk>') && xml.indexOf('<rte>') < xml.indexOf('<trk>') && xml.indexOf('</rte>') < xml.indexOf('<trk>'));
  ok('buildGpx: wpt-Name erhalten', xml.indexOf('Parkplatz') >= 0);
  ok('buildGpx: Namen in trkpts erhalten', xml.indexOf('Hütte') >= 0 && xml.indexOf('Gipfel') >= 0);
  ok('buildGpx: XML escaped', xml.indexOf('Testtour &amp; Co') >= 0);
  ok('buildGpx: Tags balanciert', /<gpx[\s>]/.test(xml) && xml.indexOf('</gpx>') > 0 && xml.indexOf('</trk>') > 0 && xml.indexOf('</rte>') > 0);
  ok('trackKm positiv', G.trackKm(pts) > 100);
  // Limit groesser als Anzahl -> keine Reduktion
  const res2 = G.reducePoints(pts, 5000, forced, 10);
  ok('reducePoints: Limit > Anzahl -> alles behalten', res2.indices.length === 2000);
  ok('gpx-reduce.html: GPX-Type-Auswahl (Label "GPX-Type", id=gpxType), Direkt als erste/Standard-Option', gpxHtml.indexOf('for="gpxType"') >= 0 && gpxHtml.indexOf('GPX-Type</label>') >= 0 && ['id="gpxType"', 'value="direct" selected', 'value="hiking"', 'value="driving"', 'value="other"'].every(o => gpxHtml.indexOf(o) >= 0) && gpxHtml.indexOf('value="direct" selected') < gpxHtml.indexOf('value=""'));
  ok('gpx-reduce.js: dl liest gpxType, buildGpx nutzt opts.gpxType', gpxJs.indexOf("getElementById('gpxType').value") >= 0 && gpxJs.indexOf('opts.gpxType') >= 0);
  ok('buildGpx: ohne gpxType kein <type>-Tag', xml.indexOf('<type>') < 0);
  const xmlT = G.buildGpx({ trkpts: pts, wpts: [], trkName: 'Typtest' }, kept, { keepMeta: true, asRoute: true, gpxType: 'hiking' });
  ok('buildGpx: gpxType -> <type>hiking</type> genau 2x (rte + trk)', xmlT.split('<type>hiking</type>').length - 1 === 2);
  ok('buildGpx: Reihenfolge name < type < rtept bzw. trkseg', xmlT.indexOf('<name>Typtest</name>') < xmlT.indexOf('<type>hiking</type>') && xmlT.indexOf('<type>hiking</type>') < xmlT.indexOf('<rtept ') && xmlT.indexOf('<type>hiking</type>', xmlT.indexOf('<trk>')) < xmlT.indexOf('<trkseg>'));
  const xmlX = G.buildGpx({ trkpts: pts, wpts: [], trkName: 'X' }, kept, { gpxType: '<b>&"' });
  ok('buildGpx: gpxType wird XML-escaped', xmlX.indexOf('<type>&lt;b&gt;&amp;&quot;</type>') >= 0);
  ok('buildGpx: anderer Typ (hiking) -> kein trp', xmlT.indexOf('trp:') < 0 && xmlT.indexOf('xmlns:trp') < 0);
  const xmlD = G.buildGpx({ trkpts: pts, wpts: [], trkName: 'Direkt' }, kept, { keepMeta: false, asRoute: true, gpxType: 'direct' });
  ok('buildGpx: direct -> <type>direct</type> in rte + trk', xmlD.split('<type>direct</type>').length - 1 === 2);
  ok('buildGpx: direct -> xmlns:trp am gpx-Root + trp:CalculationMode Direct pro rtept (nicht im trk)', xmlD.indexOf('xmlns:trp="http://www.garmin.com/xmlschemas/TripExtensions/v1"') >= 0 && xmlD.split('<extensions><trp:ViaPoint><trp:CalculationMode>Direct</trp:CalculationMode></trp:ViaPoint></extensions>').length - 1 === kept.length && xmlD.split('<trk>')[1].indexOf('trp:') < 0);
  ok('gpx-reduce.html: Karte mit GPX-Punkten (showMap-Checkbox + map-div, kein iframe mehr)', gpxHtml.indexOf('id="showMap"') >= 0 && gpxHtml.indexOf('id="map"') >= 0 && gpxHtml.indexOf('id="osmmap"') < 0);
  ok('gpx-reduce.js: Leaflet lazy aus vendor/leaflet (lokal) + OSM-Tiles; updateMap/drawMap nur bei Haken', gpxJs.indexOf("css.href = 'vendor/leaflet/leaflet.css'") >= 0 && gpxJs.indexOf("sc.src = 'vendor/leaflet/leaflet.js'") >= 0 && gpxJs.indexOf('unpkg') < 0 && gpxJs.indexOf("L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png'") >= 0 && gpxJs.indexOf('function loadLeaflet') >= 0 && gpxJs.indexOf('function drawMap') >= 0 && gpxJs.indexOf('function updateMap()') >= 0 && gpxJs.indexOf("getElementById('showMap')") >= 0 && gpxJs.indexOf("style.display = 'none'") >= 0);
  const gl = G.gpxLayers(pts, kept);
  ok('gpxLayers: orig/kept-Polylinien + Marker mit Namen fuer die Overlay-Karte', gl.orig.length === pts.length && gl.kept.length === kept.length && gl.markers.length === kept.length && gl.markers.some(function (m) { return m.name === 'Hütte'; }) && gl.orig[0][0] === pts[0].lat && gl.kept[0][1] === kept[0].lon);
}

// --- 5a. schweizer-orte-usa.html: OSM-Tiles muessen zur CSP passen ---
{
  const souJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'schweizer-orte-usa.js'), 'utf8');
  const souHtml = fs.readFileSync(path.join(__dirname, '..', 'schweizer-orte-usa.html'), 'utf8');
  const csp = (souHtml.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
  ok('schweizer-orte-usa: Tile-URL ohne {s}-Subdomain (CSP erlaubt nur https://tile.openstreetmap.org), Leaflet lokal aus vendor/leaflet', souJs.indexOf('L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png"') >= 0
    && souJs.indexOf('{s}.tile.openstreetmap.org') < 0
    && csp.indexOf('https://tile.openstreetmap.org') >= 0
    && souHtml.indexOf('<script src="vendor/leaflet/leaflet.js" defer></script>') >= 0
    && souHtml.indexOf('<link rel="stylesheet" href="vendor/leaflet/leaflet.css">') >= 0
    && souHtml.indexOf('unpkg') < 0);
}

// --- 5a2. Leaflet lokal (vendor/leaflet) + Karten-Opt-in ---
{
  const vend = f => fs.readFileSync(path.join(__dirname, '..', 'vendor', 'leaflet', f), 'utf8');
  const img = f => fs.existsSync(path.join(__dirname, '..', 'vendor', 'leaflet', 'images', f));
  ok('vendor/leaflet: Leaflet 1.9.4 lokal (js + css + images + LICENSE), css referenziert images/', vend('leaflet.js').indexOf('Leaflet 1.9.4') >= 0
    && vend('leaflet.css').indexOf('url(images/marker-icon.png)') >= 0
    && vend('leaflet.css').indexOf('leaflet-default-icon-path') >= 0
    && vend('LICENSE').indexOf('BSD') >= 0
    && ['marker-icon.png', 'marker-icon-2x.png', 'marker-shadow.png', 'layers.png', 'layers-2x.png'].every(img));
  const keineCdn = ['notfallblatt.html', 'ort-suche.html', 'gpx-reduce.html', 'schweizer-orte-usa.html', 'js/gpx-reduce.js', 'js/datenschutz.js', 'koordinaten/datenschutz.html'];
  ok('kein CDN mehr: keine der Karten-Seiten/Skripte/Datenschutztexte laedt Leaflet von unpkg.com', keineCdn.every(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').indexOf('unpkg') < 0));
  ok('Datenschutz: s4li2 (unpkg.com) in allen 6 Sprachen + HTML-Fallback entfernt, s4li1 (OpenStreetMap) bleibt', (function () {
    const dj = fs.readFileSync(path.join(__dirname, '..', 'js', 'datenschutz.js'), 'utf8');
    const dh = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8');
    return dj.indexOf('s4li2') < 0 && dh.indexOf('s4li2') < 0
      && dj.split('s4li1:').length - 1 === 6 && dh.indexOf('data-i18n="s4li1"') >= 0;
  })());
  ok('schweizer-orte-usa: Karte erst nach Klick (Hinweis + #sou-karte-laden, #sou-map hidden, L.map/tileLayer nur in karteLaden)', (function () {
    const h = fs.readFileSync(path.join(__dirname, '..', 'schweizer-orte-usa.html'), 'utf8');
    const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'schweizer-orte-usa.js'), 'utf8');
    const vorKarteLaden = j.slice(0, j.indexOf('function karteLaden'));
    return h.indexOf('id="sou-karte-hinweis"') >= 0 && h.indexOf('id="sou-karte-laden"') >= 0 && h.indexOf('<div id="sou-map" hidden></div>') >= 0
      && vorKarteLaden.indexOf('tileLayer') < 0 && vorKarteLaden.indexOf('L.map(') < 0
      && j.indexOf('function karteLaden') >= 0 && j.indexOf('addEventListener("click", karteLaden)') >= 0
      && j.indexOf('tbody.appendChild(tr)') >= 0;
  })());
  ok('sw.js: vendor/leaflet (js, css, Marker-Bilder) im Precache', (function () {
    const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    return ["'vendor/leaflet/leaflet.js'", "'vendor/leaflet/leaflet.css'", "'vendor/leaflet/images/marker-icon.png'", "'vendor/leaflet/images/marker-shadow.png'", "'vendor/leaflet/images/layers.png'"].every(x => sw.indexOf(x) >= 0);
  })());
}

// --- 5b. Verlinkung gpx-reduce.html im Koordinaten-Konverter ---
{
  const konv = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8') + '\n/*JS*/\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'koordinaten.js'), 'utf8');
  ok('Konverter verlinkt ../gpx-reduce.html', konv.indexOf('href="../gpx-reduce.html"') >= 0);
  ok('Link ist als Button gestylt (class="btn")', konv.indexOf('class="btn" href="../gpx-reduce.html"') >= 0 && konv.indexOf('href="../css/buttons.css"') >= 0);
  ok('linkGpxReduce in allen 6 Sprachen (de + konv en/fr/it/es/pt)', ((konv + KONV_LANGS_ALL).match(/linkGpxReduce:/g) || []).length === 6);
  ok('Hinweis als h3-Ueberschrift (linkGpxReduceHint)', konv.indexOf('<h3 class="batchhint" data-i18n="linkGpxReduceHint">') >= 0 && konv.indexOf('<span data-i18n="linkGpxReduceHint">') < 0);
  ok('Button separat darunter in p.batchhint', konv.indexOf('<p class="batchhint"><a class="btn" href="../gpx-reduce.html"') >= 0);
  ok('linkGpxReduceHint in allen 6 Sprachen', ((konv + KONV_LANGS_ALL).match(/linkGpxReduceHint:/g) || []).length === 6);
  ok('Button-Text kurz (\u2192 Hier reduzieren)', konv.indexOf('data-i18n="linkGpxReduce">→ Hier reduzieren</a>') >= 0);
  ok('alter Langtext nicht mehr im Markup', konv.indexOf('Hier reduzieren (gpx-reduce.html)</a>') < 0);
  ok('Konverter: gpxType-Select im Markup (Label "GPX-Type"), Direkt als Standard', konv.indexOf('id="gpxType"') >= 0 && konv.indexOf('>GPX-Type (Art auf dem Garmin-Ger&auml;t)</label>') >= 0 && konv.indexOf('value="direct" selected') >= 0 && konv.indexOf('value="hiking"') >= 0 && konv.indexOf('data-i18n="lblGpxType"') >= 0 && konv.indexOf('data-i18n-aria="ariaGpxType"') >= 0);
  ok('Konverter: finishGpx schreibt <type> nach <name> im trk', konv.indexOf("'<type>' + esc(gpxType) + '</type>'") >= 0);
  ok('Konverter: gpxtype persistiert (konverter-gpxtype)', konv.indexOf('konverter-gpxtype') >= 0);
  ok('lblGpxType + ariaGpxType in allen 6 Sprachen', ((konv + KONV_LANGS_ALL).match(/lblGpxType:/g) || []).length === 6 && ((konv + KONV_LANGS_ALL).match(/ariaGpxType:/g) || []).length === 6);
}

// --- 6. counter.php: beide Kopien identisch + Dashboard-Härtung vorhanden --
{
  const c1 = fs.readFileSync(path.join(__dirname, '..', 'counter.php'), 'utf8');
  const c2 = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'counter.php'), 'utf8');
  ok('counter.php Kopien identisch', c1 === c2);
  ok('CSS: .ft-card a:not(.btn) – Link-Farbe greift nicht auf .btn/.btn-primary (weisser Text auf rot lesbar)', fs.readFileSync(path.join(__dirname, '..', 'css', 'foto-theorie.css'), 'utf8').indexOf('.ft-card a:not(.btn) { color: var(--rot-dunkel); }') >= 0 && fs.readFileSync(path.join(__dirname, '..', 'css', 'buttons.css'), 'utf8').indexOf('.btn-primary, button.primary {') >= 0);
  {
    const btnCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'buttons.css'), 'utf8');
    ok('buttons.css zentral: Basis button/.btn + primary/go/danger/secondary/glow/disabled/hidden + print', ['button, .btn {', '.btn-primary, button.primary {', 'button.go, .btn.go {', '.btn-danger, button.danger {', 'button.secondary, .btn.secondary {', 'button.glow, .btn.glow {', 'button:disabled, .btn:disabled {', '.btn.hidden, button.hidden {', '@media print'].every(x => btnCss.indexOf(x) >= 0));
    const allHtml = fs.readdirSync(path.join(__dirname, '..')).filter(x => x.endsWith('.html')).map(x => [x, 'css/buttons.css'])
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(x => x.endsWith('.html')).map(x => ['koordinaten/' + x, '../css/buttons.css']))
      .concat([['koordinaten/index.php', '../css/buttons.css']]);
    ok('alle 19 Seiten/PHP laden css/buttons.css', allHtml.every(([f2, href]) => fs.readFileSync(path.join(__dirname, '..', f2), 'utf8').indexOf('href="' + href + '"') >= 0));
    const styleCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
    const smCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8');
    const fkCss2 = fs.readFileSync(path.join(__dirname, '..', 'css', 'foto-konv.css'), 'utf8');
    const ftCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'foto-theorie.css'), 'utf8');
    const konvHtml = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8');
    const gpxHtml = fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8');
    const phpSrc = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.php'), 'utf8');
    ok('keine dezentralen Button-Regeln mehr (style.css/sonne-mond.css/foto-konv.css/foto-theorie.css/inline)', styleCss.indexOf('.btn {') < 0 && smCss.indexOf('button, a.btn {') < 0 && fkCss2.indexOf('a.btn.hidden') < 0 && ftCss.indexOf('.ft-links .btn') < 0 && konvHtml.indexOf('button.go {') < 0 && konvHtml.indexOf('a.btn {') < 0 && gpxHtml.indexOf('button, a.btn {') < 0 && phpSrc.indexOf('button.go {') < 0);
  }
  for (const needle of ['function counterDayChart', 'function counterBarRow', 'X-Robots-Tag', 'COUNTER_FILE_HEADER', 'function counterThrottled', 'hash_equals', 'hits-\' . $site . \'.php']) {
    ok('counter.php enthält ' + needle, c1.indexOf(needle) >= 0);
  }
  const expectedSites = ['index', 'notfallblatt', 'gpx-reduce', 'sonne-mond', 'foto-konv', 'bokeh', 'reitplatz', 'ort-db-editor', 'foto-theorie', 't-stop', 'weissabgleich', 'belichtungsmessung', 'fokus', 'blitz-verschluss', 'komposition', 'raw-jpeg', 'koordinaten', 'datenschutz'];
  ok('counter.php: counterSites() enthaelt alle 18 Seiten (site = Dateiname)', expectedSites.every(x => c1.indexOf("'" + x + "'") >= 0));
  const rootPages = fs.readdirSync(path.join(__dirname, '..')).filter(x => x.endsWith('.html'));
  const subPages = fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(x => x.endsWith('.html'));
  ok('alle HTML-Seiten binden js/counter.js ein (root: js/counter.js, koordinaten: ../js/counter.js)', rootPages.every(x => fs.readFileSync(path.join(__dirname, '..', x), 'utf8').indexOf('src="js/counter.js"') >= 0) && subPages.every(x => fs.readFileSync(path.join(__dirname, '..', 'koordinaten', x), 'utf8').indexOf('src="../js/counter.js"') >= 0));
  const counterJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'counter.js'), 'utf8');
  ok('js/counter.js leitet site aus location.pathname ab (Dateiname, index.* -> Verzeichnis)', counterJs.indexOf('location.pathname') >= 0 && counterJs.indexOf("site === 'index'") >= 0);
  ok('js/counter.js: Beacon nur bei http/https, sendBeacon + fetch-Fallback', counterJs.indexOf("location.protocol !== 'http:'") >= 0 && counterJs.indexOf("sendBeacon('counter.php'") >= 0 && counterJs.indexOf("fetch('counter.php'") >= 0);
  ok('kein Doppel-Ping: js/sonne-mond.js und js/koordinaten.js beachen nicht mehr selbst', fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8').indexOf("sendBeacon('counter.php'") < 0 && fs.readFileSync(path.join(__dirname, '..', 'js', 'koordinaten.js'), 'utf8').indexOf("sendBeacon('counter.php'") < 0);
  ok('koordinaten/index.html: CSP connect-src enthaelt self (counter.php erlaubt)', fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8').indexOf("connect-src 'self' https://nominatim.openstreetmap.org") >= 0);
  ok('notfallblatt.html: CSP connect-src enthaelt self (counter.php-Beacon war sonst blockiert)', fs.readFileSync(path.join(__dirname, '..', 'notfallblatt.html'), 'utf8').indexOf("connect-src 'self' https://photon.komoot.io") >= 0);
  ok('counter.php: View-URL site=sonne-mond im Kommentar (Key per POST, nicht in URL)', c1.indexOf('counter.php?view=1&site=sonne-mond') >= 0);
  ok('counter.php: Dashboard-Switcher iteriert ueber alle Sites (kein hartkodiertes $other mehr)', c1.indexOf('foreach (counterSites() as') >= 0 && c1.indexOf('$other =') < 0);
  ok('robots.txt vorhanden', fs.existsSync(path.join(__dirname, '..', 'robots.txt')));
}

// --- 7. Motors\u00e4gen-Icon (Favicon + Header) im Notfallblatt ---
{
  const root = fs.readFileSync(path.join(__dirname, '..', 'notfallblatt.html'), 'utf8');
  ok('Notfallblatt verlinkt SVG-Favicon', root.indexOf('<link rel="icon" type="image/svg+xml" href="img/motorsaege.svg">') >= 0);
  ok('Notfallblatt verlinkt favicon.ico + apple-touch-icon', root.indexOf('href="img/favicon.ico"') >= 0 && root.indexOf('href="img/apple-touch-icon.png"') >= 0);
  ok('Header nutzt Motors\u00e4gen-Bild statt Emoji', root.indexOf('<span class="brand-icon"><img src="img/motorsaege.svg"') >= 0 && root.indexOf('brand-icon">\uD83E\uDE93') < 0);
  for (const f of ['img/motorsaege.svg', 'img/favicon.ico', 'img/apple-touch-icon.png']) {
    ok('Icon-Datei vorhanden: ' + f, fs.existsSync(path.join(__dirname, '..', f)));
  }
  const svg = fs.readFileSync(path.join(__dirname, '..', 'img', 'motorsaege.svg'), 'utf8');
  ok('SVG ist g\u00fcltiges SVG mit viewBox', svg.indexOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">') === 0);
  const ico = fs.readFileSync(path.join(__dirname, '..', 'img', 'favicon.ico'));
  ok('favicon.ico ist ICO mit 2 PNG-Gr\u00f6\u00dfen', ico.readUInt16LE(2) === 1 && ico.readUInt16LE(4) === 2);
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  ok('CSS sizing f\u00fcr .brand-icon img', css.indexOf('.brand-icon img {') >= 0);
}

// --- 7b. Header-Icon der Startseite: Kompassrose (Motorsaege nur auf notfallblatt.html) ---
{
  const hub = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const svg = fs.readFileSync(path.join(__dirname, '..', 'img', 'kompassrose.svg'), 'utf8');
  ok('Hub: Header-Icon ist die Kompassrose (img/kompassrose.svg) statt der Motorsaege, SVG gueltig mit viewBox 200 200, im sw-Precache', hub.indexOf('<span class="brand-icon"><img src="img/kompassrose.svg" alt="Kompassrose"') >= 0
    && hub.indexOf('brand-icon"><img src="img/motorsaege.svg"') < 0
    && svg.indexOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">') === 0
    && fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').indexOf("'img/kompassrose.svg'") >= 0);
  ok('Hub: Navigations-Icon (navi-brand) und Motorsaegen-Karte bleiben bei img/motorsaege.svg', hub.indexOf('<a class="navi-brand"') >= 0 && hub.indexOf('href="index.html"><img src="img/motorsaege.svg"') >= 0 && hub.indexOf('<span class="hub-ic"><img src="img/motorsaege.svg"') >= 0);
  const lies = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const allgemein = ['index.html', 'impressum.html', 'ort-suche.html', 'schweizer-orte-usa.html', 'gefahrenermittlung.html',
    '400.html', '401.html', '402.html', '403.html', '404.html', '408.html', '500.html', '503.html'];
  const fehlerSeiten = ['errors/400.html', 'errors/401.html', 'errors/402.html', 'errors/403.html', 'errors/404.html', 'errors/408.html', 'errors/500.html', 'errors/503.html'];
  ok('Favicon: allgemeine Seiten + Fehlerseiten nutzen die Kompassrose (img/kompassrose.svg), notfallblatt.html behaelt die Motorsaege', allgemein.every(f => lies(f).indexOf('<link rel="icon" type="image/svg+xml" href="img/kompassrose.svg">') >= 0)
    && fehlerSeiten.every(f => lies(f).indexOf('<link rel="icon" type="image/svg+xml" href="/img/kompassrose.svg">') >= 0)
    && lies('notfallblatt.html').indexOf('<link rel="icon" type="image/svg+xml" href="img/motorsaege.svg">') >= 0);
  ok('Favicon: Themen-Seiten behalten ihr eigenes Icon (foto-theorie/sonne-mond/foto-konv/koordinaten-lernen/samtreitkappe), koordinaten/ bleibt Kompassrose', lies('foto-theorie.html').indexOf('href="img/foto-theorie.svg"') >= 0
    && lies('sonne-mond.html').indexOf('href="img/sonne-mond.svg"') >= 0
    && lies('foto-konv.html').indexOf('href="img/foto-konv.svg"') >= 0
    && lies('koordinaten-lernen.html').indexOf('href="img/koordinaten-lernen.svg"') >= 0
    && lies('reitplatz.html').indexOf('href="img/samtreitkappe.webp"') >= 0
    && lies('koordinaten/index.html').indexOf('rel="icon" type="image/svg+xml" href="data:image/svg+xml,') >= 0);
}

// --- 5c. Verlinkung sonne-mond.html im Koordinaten-Konverter ---
{
  const konv = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8') + '\n/*JS*/\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'koordinaten.js'), 'utf8');
  ok('Konverter verlinkt ../sonne-mond.html', konv.indexOf('href="../sonne-mond.html"') >= 0);
  ok('Link ist als Button gestylt (class="btn")', konv.indexOf('class="btn" href="../sonne-mond.html"') >= 0);
  ok('linkSonne in allen 6 Sprachen', ((konv + KONV_LANGS_ALL).match(/linkSonne:/g) || []).length === 6);
  ok('linkSonneHint in allen 6 Sprachen', ((konv + KONV_LANGS_ALL).match(/linkSonneHint:/g) || []).length === 6);
}

// --- 8. sonne-mond.html: Parser, Sonne/Mond-Berechnung, Markup ---
{
  const sm = fs.readFileSync(path.join(__dirname, '..', 'sonne-mond.html'), 'utf8')
    + '\n/*CSS*/\n' + ohneGate(fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'))
    + '\n/*JS*/\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8')
    + '\n/*DE*/\n' + deRaw;
  const coordsSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'coords.js'), 'utf8');
  const tzSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'tz-cities.js'), 'utf8');
  const ortSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-data.js'), 'utf8');
  const ortDbSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-db.js'), 'utf8');
  const edSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-db-editor.js'), 'utf8');
  const impr = fs.readFileSync(path.join(__dirname, '..', 'impressum.html'), 'utf8');
  const p404 = fs.readFileSync(path.join(__dirname, '..', '404.html'), 'utf8');
  const manif = fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8');
  const swjs = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const swreg = fs.readFileSync(path.join(__dirname, '..', 'js', 'sw-register.js'), 'utf8');
  const kphp = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.php'), 'utf8');
  const smCss = ohneGate(fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'));
  const styleCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  const printCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'print.css'), 'utf8');
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

  const etopoSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'etopo1.js'), 'utf8');
  const smJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8') + '\n/*DE*/\n' + deRaw;
  ok('sonne-mond.html: CSS+JS extern (css/sonne-mond.css, js/sonne-mond.js), nur Framebusting inline', sm.indexOf('href="css/sonne-mond.css"') >= 0 && sm.indexOf('src="js/sonne-mond.js"') >= 0 && sm.indexOf('<script>\n') < 0 && sm.indexOf('src="js/framebust.js"') >= 0);
  const S = new Function('var window = {};\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'texte-de.js'), 'utf8') + '\n' + coordsSrc + '\n' + tzSrc + '\n' + ortSrc + '\n' + ortDbSrc + '\n' + edSrc + '\n' + etopoSrc + '\n' + smJs + '\nreturn { toJD, sunParams, RAD, DEG, parseCoordInput, sunEventsForDay, sunPosition, shadowWindows, shadowRatio, dayLengthExtremes, dayLengthSeries, dayLengthChartSvg, yearLenChartSvg, fmtDurHM, visibleDays, dayLenCsv, dayRowsWithDelta, sortDayRows, fmtDayDelta, fmtDeltaCsv, dayLenChartSvgFile, moonPosition, moonIllumination, moonPhaseInfo, moonEvents, astroAltAz, milkyWayInfo, GAL_CENTER, cloudIcon, cloudLabel, moonPhaseEmoji, MOON_PHASE_EMOJI, MOON_PHASE_NAMES, moonEcliptic, MOON_TERMS_LR, MOON_TERMS_B, fullMoonsInMonth, eclipseAt, specialMoonInfo, specMoonClass, specMoonB, SPEC_MOON_COLORS, SPEC_MOON_EMOJI, nextEclipse, nextTotalEclipse, nextFullMoonWhere, nextSuperMoon, nextMicroMoon, nextMilkyWayNight, icsStamp, icsEsc, collectCalendarEvents, buildEventsIcs, nextBlueMoon, phaseInfo, hexA, fmtHM, fmtDateDE, dateStrOf, shiftDateStr, calendarGrid, monthLabel, buildSearchUrls, dedupeOrtResults, nominatimSub, photonLabel, normalizeQuery, stripLeadingWs, queryVariants, levenshtein, similarity, rankOrtResults, isStrongOrtMatch, haversineKm, ortDbLookup, ortDbParse, ORT_DB, parseOrtDb, ortNorm, serializeOrtDb, ortDbValidate, addOrtEntry, applyOrtDbEdits, findOrtEntries, ortDbFileContent, ortDbSqlContent, ortDbCsvContent, parseOrtDbImport, usStateToken, detectCountryToken, EU_COUNTRIES, COUNTRY_ALIASES, CH_CANTONS, tzName, TIME_SOURCES, compass, localDayStart, escHtml, tzOffsetMs, dayStartUtc, fmtUtcOffset, viewTz, viewOffsetMs, dayStartView, TZ_CITY_LIST, TZ_CITY_MAP, TZ_CITY_ALIASES, parseTzInput, normalizeTzKey, tzZoneList, calIconSvg, hatHoehe, demWert, ETOPO1_NCOL, ETOPO1_NROW, ETOPO1_NODATA, etopo1RowCol, etopo1ByteOffset, etopo1Elev };')();  const pc = [
    ['46.5225, 6.6325', 46.5225, 6.6325],
    ['46.5225 6.6325', 46.5225, 6.6325],
    ['-33.8688, 151.2093', -33.8688, 151.2093],
    ['151.2093, -33.8688', -33.8688, 151.2093],
    ["46°31'21\"N, 6°37'57\"E", 46.5225, 6.6325],
    ["46°31.375'N 6°37.95'E", 46.5229167, 6.6325],
    ['N46 31.375 E6 37.95', 46.5229167, 6.6325],
    ['46.5225 N, 6.6325 E', 46.5225, 6.6325],
    ['2624043, 1096620', 46.0207, 7.7491],
    ["2'624'043 1'096'620", 46.0207, 7.7491]
  ];
  for (const [inp, lat, lon] of pc) {
    try {
      const r = S.parseCoordInput(inp);
      ok('parseCoordInput ' + JSON.stringify(inp), near(r.lat, lat, 0.001) && near(r.lon, lon, 0.001));
    } catch (e) {
      ok('parseCoordInput ' + JSON.stringify(inp) + ' -> threw: ' + e.message, false);
    }
  }
  let threw = 0;
  for (const bad of ['abc', '', '91, 200', '200, 10']) {
    try { S.parseCoordInput(bad); } catch (e) { threw++; }
  }
  ok('parseCoordInput: ungueltige Eingaben werfen Fehler (' + threw + '/4)', threw === 4);
  {
    const ds = Date.UTC(2026, 2, 20);
    const ev = S.sunEventsForDay(0, 0, ds);
    const noonH = (ev.solarNoon - ds) / 3600000;
    ok('Aequator 20.3.2026: Wahrer Mittag ~12:07 UTC (war ' + noonH.toFixed(2) + ' h)', noonH > 11.9 && noonH < 12.35);
    ok('Aequator 20.3.2026: Sonnenaufgang ~06:04 UTC', (ev.sunrise - ds) / 3600000 > 5.8 && (ev.sunrise - ds) / 3600000 < 6.35);
    ok('Aequator 20.3.2026: Tageslaenge ~12 h', ev.dayLength / 3600000 > 11.8 && ev.dayLength / 3600000 < 12.45);
    ok('Aequator 20.3.2026: Mittagshoehe ~90°', ev.noonAlt > 89);
    ok('Aequator 20.3.2026: Azimut am Mittag = Sueden', near(ev.noonAz, 180, 2));
  }
  {
    const ds = Date.UTC(2026, 5, 21);
    const ev = S.sunEventsForDay(47.3769, 8.5417, ds);
    const noonH = (ev.solarNoon - ds) / 3600000;
    ok('Zuerich 21.6.2026: Wahrer Mittag ~11:28 UTC = 13:28 MESZ (war ' + noonH.toFixed(2) + ' h)', noonH > 11.3 && noonH < 11.65);
    ok('Zuerich 21.6.2026: Mittagshoehe ~66°', near(ev.noonAlt, 66.06, 0.6));
    ok('Zuerich 21.6.2026: Azimut am Mittag ~180°', near(ev.noonAz, 180, 1.5));
    ok('Zuerich 21.6.2026: Sonnenaufgang ~03:29 UTC = 05:29 MESZ', (ev.sunrise - ds) / 3600000 > 3.25 && (ev.sunrise - ds) / 3600000 < 3.75);
    ok('Zuerich 21.6.2026: Tageslaenge ~15 h 58 min', ev.dayLength / 3600000 > 15.5 && ev.dayLength / 3600000 < 16.25);
    const b = ev.byAlt;
    ok('Zuerich 21.6.2026: Ereignisreihenfolge korrekt', b['-0.833'].morning < b['0'].morning && b['0'].morning < b['6'].morning && b['6'].morning < ev.solarNoon && ev.solarNoon < b['6'].evening && b['6'].evening < b['0'].evening && b['0'].evening < b['-0.833'].evening);
    const sp = S.sunPosition(47.3769, 8.5417, ev.solarNoon);
    ok('sunPosition am Mittag stimmt mit noonAlt/noonAz ueberein', near(sp.alt, ev.noonAlt, 0.01) && near(sp.az, ev.noonAz, 0.01));
  }
  {
    const evS = S.sunEventsForDay(78, 20, Date.UTC(2026, 5, 21));
    ok('78°N 21.6.2026: Polartag (kein Auf-/Untergang, Mittagshoehe ~35°)', evS.sunrise === null && evS.sunset === null && evS.noonAlt > 34 && evS.noonAlt < 37);
    const evW = S.sunEventsForDay(78, 20, Date.UTC(2026, 11, 21));
    ok('78°N 21.12.2026: Polarnacht, aber astronomische Daemmerung existiert', evW.sunrise === null && evW.byAlt['-18'].morning !== null);
  }
  {
    const nm = S.moonIllumination(Date.UTC(2025, 0, 29, 12, 36));
    ok('Neumond 29.1.2025 12:36 UTC: Beleuchtung < 3 %', nm.fraction < 0.03);
    ok('Neumond 29.1.2025: Phase ~0 und Name Neumond', (nm.phase < 0.05 || nm.phase > 0.95) && S.moonPhaseInfo(Date.UTC(2025, 0, 29, 12, 36)).name === 'Neumond');
    const fm = S.moonIllumination(Date.UTC(2025, 2, 14, 6, 54));
    ok('Vollmond 14.3.2025 06:54 UTC: Beleuchtung > 97 % und Name Vollmond', fm.fraction > 0.97 && S.moonPhaseInfo(Date.UTC(2025, 2, 14, 6, 54)).name === 'Vollmond');
    const ev = S.moonEvents(47.3769, 8.5417, Date.UTC(2025, 2, 14, 12), 24 * 3600000);
    ok('Mond: in 48 h mind. 1 Auf- und 1 Untergang', ev.filter(e => e.rise).length >= 1 && ev.filter(e => !e.rise).length >= 1);
    ok('Mond: Horizontkreuzungen bei Hoehe ~0°', ev.every(e => Math.abs(S.moonPosition(47.3769, 8.5417, e.t).alt) < 0.3));
    const mp = S.moonPosition(47.3769, 8.5417, Date.UTC(2025, 2, 14, 18, 0));
    ok('Mondposition im gueltigen Bereich', mp.alt >= -90 && mp.alt <= 90 && mp.az >= 0 && mp.az < 360);
  }
  ok('fmtHM (UTC)', S.fmtHM(Date.UTC(2026, 0, 2, 7, 5), true) === '07:05');
  ok('compass-Richtungen', S.compass(0) === 'N' && S.compass(90) === 'O' && S.compass(180) === 'S' && S.compass(270) === 'W');
  ok('phaseInfo: -5° = Blaue Stunde', S.phaseInfo(-5).l.indexOf('Blaue Stunde') >= 0);
  ok('phaseInfo: +3° = Goldene Stunde', S.phaseInfo(3).l.indexOf('Goldene Stunde') >= 0);
  ok('phaseInfo: +30° = Tageslicht', S.phaseInfo(30).l.indexOf('Tageslicht') >= 0);
  ok('localDayStart', S.localDayStart('2026-06-21') === new Date(2026, 5, 21).getTime() && S.localDayStart('xx') === null);
  ok('fmtDateDE: ISO -> DD.MM.YYYY', S.fmtDateDE('2026-06-21') === '21.06.2026' && S.fmtDateDE('2026-01-05') === '05.01.2026');
  ok('fmtDateDE: Fallback bei ungueltigem Format', S.fmtDateDE('xx') === 'xx');
  ok('sonne-mond.html: Datum wird europaeisch angezeigt (fmtDateDE in stTime + coordInfo)', (sm.match(/fmtDateDE\(state\.datum\)/g) || []).length === 2);
  ok('sonne-mond.html: internes Datum bleibt ISO (URL/localStorage/date input)', sm.indexOf("qs.get('datum')") >= 0 && sm.indexOf("$('datum').value = state.datum") >= 0);
  ok('sonne-mond.html: Begriffe Blaue Stunde / Goldene Stunde / Wahrer Mittag / Mondaufgang / Mondphase', ['Blaue Stunde', 'Goldene Stunde', 'Wahrer Mittag', 'Mondaufgang', 'Mondphase'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: Zurueck-Link + Footer-Links', sm.indexOf('href="koordinaten/index.html"') >= 0 && sm.indexOf('href="gpx-reduce.html"') >= 0 && sm.indexOf('href="index.html"') >= 0);
ok('sonne-mond Ort-Suche: #ortBtn leuchtet (class="glow", secondary raus), Hinweis #ortHint (Enter/Suchen, kein Auto-Start beim Tippen); CSS button.glow + @keyframes ortPulse + prefers-reduced-motion + .ort-hint + color-mix', sm.indexOf('id="ortBtn" class="glow"') >= 0 && sm.indexOf('id="ortBtn" class="secondary"') < 0 && sm.indexOf('id="ortHint"') >= 0 && sm.indexOf('nicht') >= 0 && sm.indexOf('automatisch beim Tippen') >= 0 && (function () { const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'buttons.css'), 'utf8'); const smc = fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'); return c.indexOf('button.glow, .btn.glow {') >= 0 && c.indexOf('@keyframes btnGlowPulse') >= 0 && c.indexOf('prefers-reduced-motion') >= 0 && c.indexOf('color-mix') >= 0 && smc.indexOf('.ort-hint') >= 0; })());
  ok('sonne-mond: Suchen-Button pulsiert erst bei Eingabe (#ort input -> #ortBtn classList aktiv), sonst nur dezenter statischer Glow; CSS button.glow ohne animation, button.glow.aktiv mit ortPulse, reduced-motion schaltet Puls ab', smJs.indexOf("$('ort').addEventListener('input'") >= 0 && smJs.indexOf("classList.toggle('aktiv', trimField($('ort')).length > 0)") >= 0 && (function () { const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'buttons.css'), 'utf8'); return c.indexOf('button.glow.aktiv, .btn.glow.aktiv { animation: btnGlowPulse') >= 0 && !/button\.glow, \.btn\.glow \{[^}]*animation:/.test(c) && c.indexOf('@keyframes btnGlowPulse') >= 0 && c.indexOf('button.glow.aktiv, .btn.glow.aktiv { animation: none; }') >= 0; })());
  ok('sonne-mond: beim Laden + nach auto Ort-TZ = aktuelle Zeit in Ortszeit (minutenJetztView), Slider gesetzt; nowBtn/heuteBtn nutzen Ortszeit statt Geraetezeit; Formel: minutes == lokale Uhrzeit (device tz im Test)', smJs.indexOf('function minutenJetztView()') >= 0 && (smJs.match(/state\.minutes = minutenJetztView\(\);/g) || []).length === 4 && smJs.indexOf('now.getHours() * 60 + now.getMinutes()') < 0 && smJs.indexOf('var x2 = minutenJetztView();') >= 0 && (function () { const now = Date.now(); const heute = S.dateStrOf(now); const ds = S.dayStartView(heute); const m = ds == null ? 720 : Math.max(0, Math.min(1439, Math.floor((now - ds) / 60000))); const d = new Date(now); return Math.abs(m - (d.getHours() * 60 + d.getMinutes())) <= 1; })());
  ok('sonne-mond: die Ortssuche fragt den Geraetestandort NICHT ungefragt ab (kein Dialog «… moechte deinen aktuellen Ort verwenden» beim Suchen) – geoStandort() nutzt ihn nur, wenn navigator.permissions «granted» meldet, merkt ihn 10 Minuten, und der Berechtigungs-Dialog kommt nur vom Knopf «Mein Geraetestandort» (#posBtn)', (function () {
    const iSearch = sm.indexOf('function searchOrt(q)');
    const iBtn = sm.indexOf("\$('ortBtn').addEventListener", iSearch);
    const suche = sm.slice(iSearch, iBtn > iSearch ? iBtn : iSearch + 6000);
    const iGeo = sm.indexOf('function geoStandort(cb)');
    const iPos = sm.indexOf("\$('posBtn').addEventListener", iGeo);
    const geo = sm.slice(iGeo, iPos);
    return iSearch > 0 && iGeo > 0 && iPos > iGeo
      && suche.indexOf('getCurrentPosition') < 0
      && suche.indexOf("if (\$('biasGeo').checked) { geoStandort(starte); } else { starte(null); }") >= 0
      && geo.indexOf("permissions.query({ name: 'geolocation' })") >= 0
      && geo.indexOf("st.state === 'granted'") >= 0
      && geo.indexOf('getCurrentPosition') >= 0
      && geo.indexOf('600000') >= 0
      && sm.indexOf('function merkeGeo(pos)') >= 0
      && (sm.match(/navigator\.geolocation\.getCurrentPosition/g) || []).length === 2;
  })());
  ok('sonne-mond Chips wie im Koordinaten-Konverter: .beispiele-Box + .beispiele-titel "Beispiele \u2013 zum Ausprobieren anklicken:" + #chips + title-Tooltips mit Koordinaten; CSS wie Konverter (.chips margin-top:8px/.chip padding 6px 10px, hover mit bg #fff wg. button:hover) + Box hebt sich ab (hellblau #eef4f9/#c7d9e8 wie .card.help) + Titel wie .card h2 (1.05rem/700) + Dark Mode (#1c2735/#2f4a66)', sm.indexOf('class="beispiele"') >= 0 && sm.indexOf('class="beispiele-titel"') >= 0 && sm.indexOf('Beispiele \u2013 zum Ausprobieren anklicken:') >= 0 && sm.indexOf('id="chips"') >= 0 && sm.indexOf('title="46.0207, 7.7491"') >= 0 && sm.indexOf('title="48.8584, 2.2945"') >= 0 && (function () { const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'); return c.indexOf('.beispiele { margin-top:14px; border:1px solid #c7d9e8; border-radius:10px; padding:10px 12px; background:#eef4f9;') >= 0 && c.indexOf('.beispiele-titel { margin:0 0 8px; font-size:1.05rem; font-weight:700;') >= 0 && c.indexOf('.beispiele { background:#1c2735; border-color:#2f4a66; }') >= 0 && c.indexOf('.chips { margin-top:8px; display:flex; flex-wrap:wrap; gap:8px; }') >= 0 && c.indexOf('.chip { font-size:.82rem; padding:6px 10px;') >= 0 && c.indexOf('.chip:hover { border-color:var(--accent); color:var(--accent); background:#fff; }') >= 0 && c.indexOf('.beispiele { background:#262a33;') >= 0; })());
  ok('sonne-mond.html: CSP mit self + nominatim connect-src, keine externen Skripte', sm.indexOf("connect-src 'self' https://nominatim.openstreetmap.org") >= 0 && !/<script src="http/.test(sm));
  ok('sonne-mond.html: nutzt js/coords.js (LV95)', sm.indexOf('<script src="js/coords.js" defer></script>') >= 0);
  ok('sonne-mond.html: Slider + Sky-SVG + 24h-Balken + Tabelle', ['id="timeSlider"', 'id="sky"', 'id="bar"', 'id="times"'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: Zahlen-Spalten (Zeit/Höhe/Azimut) rechts ausgerichtet + tabular-nums in #times (th+td nth-child 2-4)', sm.indexOf('#times th:nth-child(2), #times th:nth-child(3), #times th:nth-child(4), #times td:nth-child(2), #times td:nth-child(3), #times td:nth-child(4) { text-align:right; font-variant-numeric:tabular-nums; }') >= 0);
      ok('shadowRatio: 45° -> 1.0, 30° -> 1.73, 90° -> ~0, unter/am Horizont (<=0.5°) -> null', Math.abs(S.shadowRatio(45) - 1) < 0.01 && Math.abs(S.shadowRatio(30) - 1.732) < 0.01 && S.shadowRatio(90) < 0.001 && S.shadowRatio(-5) === null && S.shadowRatio(0.3) === null);
  ok('Sky-Grafik mit Schatten-Stab: shadowRatio in drawSky, Stab+Schatten an Horizont (Y(0)), Gegenrichtung, Label "Schatten n×", Legende .ln.sh', ['function shadowRatio(altDeg)', 'var ratio = shadowRatio(altNow);', 'class="sk-shad"', "tx('smjShadow'", 'var yH = Y(0);', 'sp2.az > 0 && sp2.az < 180', 'var yS = yH + 10;', 'if (shPx >= 5)', 'maxShadow = pw * 0.35', '.legend .ln.sh', 'Schatten-Stab'].every(x => sm.indexOf(x) >= 0));
  ok('Kalender-Button: dynamisches Icon #calIcon mit aktuellem Tag (calIconSvg: roter Kalenderkopf + Tageszahl, clamp 1..31), Update in renderClockLine (Orts-Zeitzone via dateStrOf(nowMs()))', (function () { var a = S.calIconSvg(5), b = S.calIconSvg(31), c = S.calIconSvg(99); return a.indexOf('>5</text>') >= 0 && b.indexOf('>31</text>') >= 0 && c.indexOf('>31</text>') >= 0 && a.indexOf('rx="2.5"') >= 0 && ['id="calIcon"', 'function calIconSvg(day)', 'function updateCalIcon()', 'updateCalIcon();', "dateStrOf(nowMs()).slice(8, 10)"].every(x => sm.indexOf(x) >= 0); })());
ok('dayLengthSeries: Zürich Juni 2026 ~15 h 57 min, Dezember ~8 h 27 min; Fehlerfälle (kaputt, bis<von); Truncation auf 400 Tage', (function () { var rj = S.dayLengthSeries(47.3779, 8.5403, '2026-06-20', '2026-06-22'); var rd = S.dayLengthSeries(47.3779, 8.5403, '2026-12-20', '2026-12-22'); var re1 = S.dayLengthSeries(47.3779, 8.5403, 'kaputt', '2026-01-01'); var re2 = S.dayLengthSeries(47.3779, 8.5403, '2026-06-10', '2026-06-01'); var rt = S.dayLengthSeries(47.3779, 8.5403, '2026-01-01', '2027-06-01'); return rj.days.length === 3 && rj.days[0].date === '2026-06-20' && Math.abs(rj.days[1].len - (15*3600000 + 57*60000)) < 120000 && Math.abs(rd.days[1].len - (8*3600000 + 27*60000)) < 120000 && !!re1.error && !!re2.error && rt.days.length === 400 && rt.truncated === true && rj.days.every(d => typeof d.sunrise === 'number' && typeof d.sunset === 'number'); })());
  ok('sonne-mond: Tageslängen-Menü (details #dayLenRangeDet, date inputs #dayLenFrom/#dayLenTo, #dayLenRange), dayLengthSeries + renderDayLenRange + Liniendiagramm dayLengthChartSvg', ['id="dayLenRangeDet"', 'id="dayLenFrom"', 'id="dayLenTo"', 'type="date"', 'id="dayLenRange"', 'function dayLengthSeries(lat, lon, fromStr, toStr, maxDays)', 'function renderDayLenRange()', 'function dayLengthChartSvg(days)', 'Δ'].every(x => sm.indexOf(x) >= 0) && sm.indexOf('dlbar') < 0 && fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8').indexOf('dlbar') < 0);
  ok('dayLengthChartSvg v2: lesbar + ausführlich (Y-Labels HH:MM 15:57, >=9 Gitterlinien, Achsen-Titel Tageslänge/Datum, X-Label voll 20.06.2026, Fläche+Linie+5 Kreise, fmtDurHM), leer bei Polarnacht', (function () { var r = S.dayLengthSeries(47.3779, 8.5403, '2026-06-20', '2026-06-24'); var svg = S.dayLengthChartSvg(r.days); var rp = S.dayLengthSeries(78, 20, '2026-12-20', '2026-12-21'); return svg.indexOf('<svg') === 0 && svg.indexOf('<polyline') >= 0 && (svg.match(/<circle/g) || []).length === 5 && svg.indexOf('<polygon') >= 0 && (svg.match(/<line/g) || []).length >= 9 && svg.indexOf('15:5') >= 0 && svg.indexOf('Tageslänge') >= 0 && svg.indexOf('Datum') >= 0 && svg.indexOf('20.06.2026') >= 0 && S.fmtDurHM(15*3600000 + 57*60000) === '15:57' && S.dayLengthChartSvg(rp.days) === ''; })());
  ok('visibleDays + dayLenCsv: 31 Tage (20.11.-20.12.2026) Limit 10 -> 10 sichtbar / 21 versteckt (erster 2026-11-20, letzter 2026-12-20, dazwischen gleichmaessig verteilt), showAll -> 31 / 0; 5 Tage -> hidden 0; CSV: Header, 33 Zeilen (31 + Header + leer), Reihe 1 "2026-11-20;..:..;..:..;min;" (Delta leer), Reihe 2+ mit Delta, letzte Reihe 2026-12-20', (function () { var r = S.dayLengthSeries(47.3779, 8.5403, '2026-11-20', '2026-12-20'); var v10 = S.visibleDays(r.days, false, 10); var vAll = S.visibleDays(r.days, true, 10); var v5 = S.visibleDays(S.dayLengthSeries(47.3779, 8.5403, '2026-06-20', '2026-06-24').days, false, 10); var csv = S.dayLenCsv(r.days); var lines = csv.split('\n'); return r.days.length === 31 && v10.list.length === 10 && v10.hidden === 21 && v10.list[0].date === '2026-11-20' && v10.list[9].date === '2026-12-20' && v10.list.map(function (x) { return x.date; }).join(',') === '2026-11-20,2026-11-23,2026-11-27,2026-11-30,2026-12-03,2026-12-07,2026-12-10,2026-12-13,2026-12-17,2026-12-20' && S.visibleDays(r.days, false, 2).list.length === 2 && S.visibleDays(r.days, false, 2).list[1].date === '2026-12-20' && S.visibleDays(r.days, false, 1).list.length === 1 && S.visibleDays(r.days, false, 1).hidden === 30 && vAll.list.length === 31 && vAll.hidden === 0 && v5.list.length === 5 && v5.hidden === 0 && csv.indexOf('Datum;Aufgang;Untergang;Tageslaenge_min;Tageslaenge_h;Delta') === 0 && lines.length === 33 && lines[32] === '' && /^2026-11-20;\d\d:\d\d;\d\d:\d\d;\d+;[\d,]+;$/.test(lines[1]) && /^2026-11-21;\d\d:\d\d;\d\d:\d\d;\d+;[\d,]+;-?\d+s?$/.test(lines[2]) && /^2026-12-20;\d\d:\d\d;\d\d:\d\d;\d+;[\d,]+;-?\d+s?$/.test(lines[31]) && S.fmtDeltaCsv(null, null) === '' && S.fmtDeltaCsv(-2, -120000) === '-2' && S.fmtDeltaCsv(0, -45000) === '-45s' && S.fmtDeltaCsv(0, 30000) === '+30s' && S.fmtDeltaCsv(0, 0) === '0s' && (function () { var cj = S.dayLenCsv(S.dayLengthSeries(47.3779, 8.5403, '2026-06-19', '2026-06-24').days).split('\n'); return /^2026-06-19;\d\d:\d\d;\d\d:\d\d;\d+;[\d,]+;$/.test(cj[1]) && cj[2].endsWith(';+7s') && cj[4].endsWith(';-3s'); })() && (function () { var cl = S.dayLenCsv(r.days, { lat: 47.3779, lon: 8.5403, tz: 'Europe/Zurich', name: 'Zürich', from: '2026-11-20', to: '2026-12-20', export: '2026-11-20T21:00:00Z' }).split('\n'); return cl[0] === '# Ort: Zürich; Lat: 47.3779; Lon: 8.5403; TZ: Europe/Zurich; Zeitraum: 2026-11-20 bis 2026-12-20; Export: 2026-11-20T21:00:00Z' && cl[1] === 'Datum;Aufgang;Untergang;Tageslaenge_min;Tageslaenge_h;Delta;Lat;Lon;TZ' && cl.length === 34 && /^2026-11-20;\d\d:\d\d;\d\d:\d\d;\d+;[\d,]+;;47\.3779;8\.5403;Europe\/Zurich$/.test(cl[2]) && cl[3].endsWith(';-2;47.3779;8.5403;Europe/Zurich') && S.dayLenCsv(r.days).indexOf(';Lat;Lon') < 0 && S.dayLenCsv(r.days).indexOf('# Ort') < 0; })(); })());
  ok('CSV v2 + SVG-Export: Meta-Kopfzeile (# Ort/Lat/Lon/TZ/Zeitraum/Export), Spalte Tageslaenge_h (dezimal mit Komma), Lat/Lon/TZ-Spalten, dayLenChartSvgFile (xmlns + feste Farben statt var(), leer bei Polarnacht), Button #dlSvg "Diagramm (SVG)" + image/svg+xml + tageslaengen-diagramm_*.svg, dayLenCsv(r.days, { … tz: viewTz() … })', (function () { var r = S.dayLengthSeries(47.3779, 8.5403, '2026-11-20', '2026-12-20'); var f = S.dayLenChartSvgFile(r.days); var rp = S.dayLengthSeries(78, 20, '2026-12-20', '2026-12-21'); return f.indexOf('<svg xmlns="http://www.w3.org/2000/svg"') === 0 && f.indexOf('var(--') < 0 && f.indexOf('#e3e3dd') >= 0 && S.dayLenChartSvgFile(rp.days) === '' && ['function dayLenCsv(days, meta)', 'function dayLenChartSvgFile(days)', 'Tageslaenge_h', 'Ort: ', 'Zeitraum: ', 'Export: ', "toFixed(2).replace(", 'id="dlSvg"', 'Diagramm (SVG)', 'dayLenChartSvgFile(r.days)', 'image/svg+xml;charset=utf-8', 'tageslaengen-diagramm_', 'dayLenCsv(r.days, {', 'tz: viewTz()', 'var slug = String(state.name'].every(x => sm.indexOf(x) >= 0); })());
  ok('sonne-mond: 🗑-Button #dlReset neben Von/Bis – Klick löscht beide Felder (fromEl.value = \'\'; toEl.value = \'\') und renderDayLenRange blendet bei leer aus (if (!from || !to) { el.innerHTML = \'\'; return; }); neue Eingabe rechnet wieder', ['id="dlReset"', '🗑', 'Von/Bis löschen', "$('dlReset')", "resetBtn.addEventListener('click'", "fromEl.value = '';", "toEl.value = '';", "if (!from || !to) { el.innerHTML = ''; return; }"].every(x => sm.indexOf(x) >= 0) && (sm.match(/fromEl\.value = state\.datum/g) || []).length === 1 && (sm.match(/fromEl\.value = '';/g) || []).length === 1 && (sm.match(/toEl\.value = '';/g) || []).length === 1);
  ok('sonne-mond.css: .chip:hover setzt background explizit (#fff) – sonst gewinnt button:hover mit dunkelblauem Hintergrund (accent2) und der Text (accent) ist unleserlich; Dark Mode: .chip:hover background #2d323d', (function () { var css = fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'); return css.indexOf('.chip:hover { border-color:var(--accent); color:var(--accent); background:#fff; }') >= 0 && /\.chip:hover[^{]*\{[^}]*background:#2d323d/.test(css); })());
  ok('sonne-mond.html: kompakte Zeitraum-Tabelle – Default 10 Zeilen (visibleDays(r.days, showAll, 10)), Checkbox #dlShowAll "alle Tage anzeigen" mit Re-Render, Button #dlCsv "CSV exportieren" (Blob tageslaengen_<from>_<to>.csv, text/csv;charset=utf-8), Scroll-Wrapper max-height:340px + <thead>, Monats-Gruppen <tr class="dlmonth"> via monthLabel, Hinweis "… von … Tagen angezeigt"; CSS: sticky thead + .dlmonth', ['function visibleDays(days, showAll, limit)', 'function dayLenCsv(days, meta)', 'function fmtDeltaCsv(delta, deltaMs)', 'dayLenCsv(r.days, {', "'tageslaengen_' + (slug ? slug + '_' : '')", 'visibleDays(rows, showAll, 10)', 'id="dlShowAll"', 'alle Tage anzeigen', 'id="dlCsv"', 'CSV exportieren', 'max-height:340px;overflow:auto', '<thead>', 'class="dlmonth" style="--dlmh:', 'var mh = ', 'tageslaengen_', 'text/csv;charset=utf-8', 'Tagen angezeigt', '(Anfang + Ende + gleichmässig verteilt)'].every(x => sm.indexOf(x) >= 0) && (function () { var css = fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'); return css.indexOf('.dltab thead th { position:sticky') >= 0 && css.indexOf('.dltab .dlmonth td') >= 0; })());
  ok('dayRowsWithDelta + sortDayRows: 31 Tage (20.11.-20.12.2026) -> rows[0].i=0 delta=null, rows[1].delta<0; sort laenge dir -1 -> erster 2026-11-20 / letzter 2026-12-20, dir 1 -> erster 2026-12-20; datum dir -1 -> erster 2026-12-20; Polarnacht 78N Dez -> len/delta null, nulls last (stabil)', (function () { var r = S.dayLengthSeries(47.3779, 8.5403, '2026-11-20', '2026-12-20'); var rows = S.dayRowsWithDelta(r.days); var sl = S.sortDayRows(rows, 'laenge', -1); var sa = S.sortDayRows(rows, 'laenge', 1); var sd = S.sortDayRows(rows, 'datum', -1); var rp = S.dayLengthSeries(78, 20, '2026-12-20', '2026-12-21'); var rrows = S.dayRowsWithDelta(rp.days); var sp = S.sortDayRows(rrows, 'laenge', 1); return rows.length === 31 && rows[0].i === 0 && rows[0].delta === null && rows[1].delta < 0 && rows[1].delta >= -3 && typeof rows[1].deltaMs === 'number' && Math.abs(rows[1].deltaMs) >= 60000 && sl[0].d.date === '2026-11-20' && sl[30].d.date === '2026-12-20' && sa[0].d.date === '2026-12-20' && sd[0].d.date === '2026-12-20' && rrows.every(function (x) { return x.d.len === null && x.delta === null; }) && sp[0].i === 0 && sp[1].i === 1 && (function () { var rj = S.dayLengthSeries(47.3779, 8.5403, '2026-06-19', '2026-06-24'); var jr = S.dayRowsWithDelta(rj.days); var sub = jr.filter(function (x) { return x.delta === 0 && x.deltaMs != null && Math.abs(x.deltaMs) < 60000; }); return sub.length >= 3 && S.fmtDayDelta(0, sub[0].deltaMs).indexOf(' s</span>') >= 0 && S.fmtDayDelta(null, null) === '–' && S.fmtDayDelta(0, -45000) === '<span class="ddn">▼ -45 s</span>' && S.fmtDayDelta(0, 30000) === '<span class="dup">▲ +30 s</span>' && S.fmtDayDelta(0, 0) === '<span class="deq">0 s</span>' && S.fmtDayDelta(-1, -61000) === '<span class="ddn">▼ -1 min</span>' && S.fmtDayDelta(2, 125000) === '<span class="dup">▲ +2 min</span>'; })(); })());
  ok('Pep v2: sortierbare Spalten (th.dlsort data-key + sarr + dlSort-Toggle), Δ mit ▲/▼ + Farbklasse dup/ddn/deq, heute-Badge (dltoday + tr.today vs state.datum), Zebra/Hover (dlrow alt/hot), Kopplung Zeile↔Diagramm (data-i auf tr.dlrow + circle.dlpt, mouseover/mouseout, dlHot r 6/3); Chart-Punkte mit class="dlpt" data-i="<idx>" (31 Stueck); CSS-Regeln + Dark-Mode-Override vorhanden', (function () { var r = S.dayLengthSeries(47.3779, 8.5403, '2026-11-20', '2026-12-20'); var svg = S.dayLengthChartSvg(r.days); var css = fs.readFileSync(path.join(__dirname, '..', 'css', 'sonne-mond.css'), 'utf8'); return (svg.match(/class="dlpt" data-i="\d+"/g) || []).length === 31 && ["var dlSort = { key: 'datum', dir: 1 };", 'function dayRowsWithDelta(days)', 'function sortDayRows(rows, key, dir)', 'sortDayRows(dayRowsWithDelta(r.days), dlSort.key, dlSort.dir)', 'visibleDays(rows, showAll, 10)', 'th.dlsort', 'data-key="', "sortTh('datum'", "sortTh('laenge'", "sortTh('delta'", 'class="sarr"', 'dlSort.dir = -dlSort.dir', 'class="dlrow', ' today', 'data-i="', "tx('smjTodayTag')", 'function fmtDayDelta(delta, deltaMs)', 'fmtDayDelta(row.delta, row.deltaMs)', " s</span>", "'▲ +'", "'▼ '", 'circle.dlpt[data-i="', 'tr.dlrow[data-i="', 'mouseover', 'mouseout', 'dlHot'].every(x => sm.indexOf(x) >= 0) && ['.dltab th.dlsort', '.dltab tbody tr.dlrow.alt td', 'tr.dlrow:hover td', 'tr.dlrow.hot td', 'tr.today td:first-child', '.dltab .dltoday', '.dltab td .dup', '.dltab td .ddn', '#dayLenRange circle.dlpt.hot', '.dltab td .dup { color:#6fce8f; }', '.dltab .dlmonth td { background:hsl(var(--dlmh,210) 55% 89%); color:hsl(var(--dlmh,210) 60% 28%);', 'text-transform:uppercase', 'border-top:2px solid var(--line)', '.dltab .dlmonth td { background:hsl(var(--dlmh,210) 40% 24%); color:hsl(var(--dlmh,210) 65% 78%); }'].every(x => css.indexOf(x) >= 0); })());
ok('dayLengthExtremes: Zürich 2026 – längster Tag ~21.06. (15 h 57 min), kürzester ~21.12. (8 h 27 min), heute 21.06. = 15 h 57 min; Menü sitzt in der 24h-Karte (dayLenInfo zw. 24-Stunden-Übersicht und Tabelle, nicht in den Tipps)', (function () { var r = S.dayLengthExtremes(47.3779, 8.5403, 2026, '2026-06-21'); var L = new Date(r.longest.dayStart), K = new Date(r.shortest.dayStart); var i24 = sm.indexOf('24-Stunden-'), iDl = sm.indexOf('id="dayLenInfo"'), iTab = sm.indexOf('Alle Zeiten am gewählten Tag'), iTip = sm.indexOf('Tipps für Fotografen'); return r.today && Math.abs(r.today.len - (15 * 3600000 + 57 * 60000)) < 120000 && L.getUTCMonth() === 5 && L.getUTCDate() >= 20 && L.getUTCDate() <= 22 && K.getUTCMonth() === 11 && K.getUTCDate() >= 20 && K.getUTCDate() <= 23 && r.longest.len > 15.5 * 3600000 && r.shortest.len < 9 * 3600000 && r.longest.len > r.shortest.len && i24 >= 0 && i24 < iDl && iDl < iTab && iDl < iTip && ['function dayLengthExtremes(', 'dlEl.textContent = dlHtml', 'längster Tag ', 'kürzester Tag ', 'Sommersonnenwende'].every(x => sm.indexOf(x) >= 0); })());
ok('dayLengthExtremes: Suedhalbkugel (Sydney -33.87, 2026) – laengster Tag ~21.12., kuerzester ~21.06. (vorher vertauscht)', (function () { var r = S.dayLengthExtremes(-33.8688, 151.2093, 2026, null); var L = new Date(r.longest.dayStart), K = new Date(r.shortest.dayStart); return L.getUTCMonth() === 11 && L.getUTCDate() >= 20 && L.getUTCDate() <= 22 && K.getUTCMonth() === 5 && K.getUTCDate() >= 20 && K.getUTCDate() <= 22 && r.longest.len > r.shortest.len && r.longest.len > 14 * 3600000 && r.shortest.len < 10 * 3600000; })());
ok('dayLengthExtremes: Suedhalbkugel (Ushuaia -54.80) – laengster Tag im Dezember, kuerzester im Juni, ohne feste Monatsfenster', (function () { var r = S.dayLengthExtremes(-54.8019, -68.303, 2026, null); var L = new Date(r.longest.dayStart), K = new Date(r.shortest.dayStart); var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8'); return L.getUTCMonth() === 11 && K.getUTCMonth() === 5 && r.longest.len > 17 * 3600000 && r.shortest.len < 8 * 3600000 && src.indexOf('scan(5, 18, 5, 24') < 0; })());
ok('smDayLenBody nennt in allen 5 Sprachen beide Hemisphaeren (kein festes 21.06.=laengster mehr)', ['de', 'fr', 'it', 'es', 'pt'].every(function (l) { var s2 = fs.readFileSync(path.join(__dirname, '..', 'js', 'texte-' + l + '.js'), 'utf8'); var m = s2.match(/smDayLenBody: "([^"]*)"/); if (!m) { return false; } var t = JSON.parse('"' + m[1] + '"'); var hsp = t.indexOf('S\u00fcdhalbkugel') >= 0 || t.indexOf('h\u00e9misph\u00e8re sud') >= 0 || t.indexOf('emisfero sud') >= 0 || t.indexOf('hemisferio sur') >= 0 || t.indexOf('hemisf\u00e9rio sul') >= 0; return hsp && t.indexOf('21.06.') >= 0 && t.indexOf('21.12.') >= 0; }));
  ok('shadowWindows: schöne Schatten (Sonne ≤ 15°) – Sommer Zürich 21.06.2026 morgen 05:29–07:15 / abend 19:40–21:26, Kreuzung 15.01°; Klappmenü liegt in «Tipps für Fotografen» (details.hint.shdw + #shdwTimes, dynamisch via stEl.textContent), nicht mehr in der Tabelle', (function () { var lat = 47.3779, lon = 8.5403; var ds = S.localDayStart('2026-06-21'); var ev = S.sunEventsForDay(lat, lon, ds); var sw = S.shadowWindows(lat, lon, ds); var dw = S.shadowWindows(lat, lon, S.localDayStart('2026-12-21')); var tippsIdx = sm.indexOf('Tipps für Fotografen'); var shdwIdx = sm.indexOf('id="shdwTimes"'); return sw.morning[0] === ev.sunrise && sw.evening[1] === ev.sunset && Math.abs(S.sunPosition(lat, lon, sw.morning[1]).alt - 15) < 0.5 && sw.morning[1] < ev.solarNoon && ev.solarNoon < sw.evening[0] && dw.morning && dw.evening && dw.morning[1] > dw.morning[0] && dw.evening[1] > dw.evening[0] && tippsIdx >= 0 && shdwIdx > tippsIdx && ['function shadowWindows(', 'details class="hint shdw"', 'Schöne Schatten', 'stEl.textContent = shwHtml', 'Schattenverhältnis typisch ca. 2:1 bis 4:1'].every(x => sm.indexOf(x) >= 0) && sm.indexOf("curSec().html.push('<tr><td colspan=\"4\"><details class=\"hint shdw\"") < 0; })());
  ok('milkyWayInfo: galaktisches Zentrum – Kulmination (Aequator ~61° S, Teneriffa ~33° S, Transit im Tag)', (function () {
    var ds = S.localDayStart('2026-03-20');
    var mw0 = S.milkyWayInfo(0, 0, ds, S.sunEventsForDay(0, 0, ds));
    var mwT = S.milkyWayInfo(28.1, -16.7, ds, S.sunEventsForDay(28.1, -16.7, ds));
    return Math.abs(mw0.alt - 61.06) < 0.2 && Math.abs(mw0.az - 180) < 1 && Math.abs(mwT.alt - 32.96) < 0.3 && mwT.transit >= ds && mwT.transit <= ds + 86400000 && typeof mwT.verdict === 'string' && mwT.verdict.length > 2 && typeof mwT.windowText === 'string';
  })());
  ok('Milchstrasse-Wetter: cloudIcon/cloudLabel (☀️ frei ≤10 / 🌤️ leicht ≤35 / ⛅ mittel ≤65 / ☁️ stark), Open-Meteo hourly cloudcover gemittelt übers dunkle Fenster (darkStart/darkEnd), Mond-Symbol wenn Mond oben, Zeile #mwWetter, Datenschutz-Hinweis', (function () { var ds = S.localDayStart('2026-12-21'); var mw = S.milkyWayInfo(47.3779, 8.5403, ds, S.sunEventsForDay(47.3779, 8.5403, ds)); return S.cloudIcon(5) === '☀️' && S.cloudIcon(20) === '🌤️' && S.cloudIcon(50) === '⛅' && S.cloudIcon(90) === '☁️' && S.cloudLabel(5) === 'Himmel frei' && S.cloudLabel(20) === 'leicht bewölkt' && S.cloudLabel(50) === 'mittel bewölkt' && S.cloudLabel(90) === 'stark bewölkt' && typeof mw.darkStart === 'number' && typeof mw.darkEnd === 'number' && ['id="mwWetter"', 'renderMwWeather(state.lat, state.lon, state.dayStart, mw)', 'api.open-meteo.com/v1/forecast', 'hourly=cloudcover,temperature_2m', 'moonPhaseEmoji(ph.phase, state.lat < 0)', "' °C um ' + fmtHM(mw.bestT)", 'Wetter in der Nacht (Open-Meteo, inkl. Temperatur zur besten Zeit)', 'Wetterprognose und Zeitzone des Ortes (z. B. Atlantic/Canary) fragen die Koordinate bei api.open-meteo.com ab'].every(x => sm.indexOf(x) >= 0); })());
  ok('milkyWayInfo: Fenster nur noch dunkel (astronomisch < −18°, wie Fotopills «Darkness») + beste Zeit/Sicht (bestT/bestAlt/bestAz) in der Zeile – kein Tageslicht-Fenster mehr', (function () { var ds = S.localDayStart('2026-12-21'); var mw = S.milkyWayInfo(28.1, -16.7, ds, S.sunEventsForDay(28.1, -16.7, ds)); var ds2 = S.localDayStart('2026-06-21'); var mw2 = S.milkyWayInfo(47.3779, 8.5403, ds2, S.sunEventsForDay(47.3779, 8.5403, ds2)); var winOK = mw.windowText.indexOf('(dunkel') >= 0 && mw2.windowText.indexOf('(dunkel') >= 0 && (mw.windowText.indexOf('Zentrum > 15°') < 0 || mw.windowText.indexOf('dunkel, Zentrum > 15°') >= 0); return winOK && typeof mw.bestT === 'number' && typeof mw.bestAlt === 'number' && typeof mw.bestAz === 'number' && sm.indexOf("tx('smjMwBest') + fmtHM(mw.bestT)") >= 0 && sm.indexOf('mw.bestAlt.toFixed(0)') >= 0 && sm.indexOf('(dunkel, Zentrum > 15°)') >= 0; })());
  ok('milkyWayInfo: Zuerich (47.4°N) Zentrum nur ~14° -> «Eher nein» mit Begründung', (function () {
    var ds = S.localDayStart('2026-03-20');
    var mw = S.milkyWayInfo(47.3779, 8.5403, ds, S.sunEventsForDay(47.3779, 8.5403, ds));
    return Math.abs(mw.alt - 13.69) < 0.3 && mw.verdict.indexOf('Eher nein') === 0 && mw.verdict.indexOf('hoch') >= 0 && mw.windowText.length > 0;
  })());
  ok('sonne-mond.html: Tabelle – Azimut bei Bereichen/Tageslicht, Mond-Höhe/Azimut, Milchstrasse-Zeilen, generische Spaltenköpfe', ['azCell(t1) + \' – \' + azCell(t2)', 'azCell(ev.sunrise) + \' – \' + azCell(ev.sunset)', 'moonPosition(state.lat, state.lon, rise)', 'moonPosition(state.lat, state.lon, set)', 'milkyWayInfo(state.lat, state.lon, dayStart, ev)', 'Milchstrasse', "tx('smjThAlt')"].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: Tabelle als Ausklapp-Sektionen – sec(title, open) mit <details class="secmenu"> + eingebetteter <table class="sect">, Morgen+Abend immer offen (open), 4 sec()-Aufrufe (Mond via moonPhaseEmoji), noon-Hervorhebung bleibt', (function () {
    if (['function sec(title, open)', '<details class="secmenu"', "' open'", '<table class="sect">', '#times tr.sec > td', '#times details.secmenu > summary', '#times table.sect', '#times tr.noon td', "'noon'"].every(x => sm.indexOf(x) >= 0) === false) { return false; }
    if (sm.indexOf("sec(tx('smjSecMorn'), true)") < 0 || sm.indexOf("sec(tx('smjSecEve'), true)") < 0) { return false; }
    if ((sm.match(/sec\(tx\(/g) || []).length !== 4 || sm.indexOf("sec(moonPhaseEmoji(ph.phase, state.lat < 0) + ' ' + tx('smjSecMoon'))") < 0) { return false; }
    var a = ["crossRow('-18', 'morgens')", "compass(ev.noonAz), 'noon')", "ev.byAlt['-6'].morning", 'fmtDur(ev.dayLength)', "ev.byAlt['-6'].evening", 'fmtHM(rise)', 'milkyWayInfo(state.lat, state.lon, dayStart, ev)'].map(function (x) { return sm.indexOf(x); });
    return a.every(function (v) { return v >= 0; }) && a.every(function (v, i) { return i === 0 || v > a[i - 1]; });
  })());
  ok('sonne-mond.html: Blutmond im Ausklappmenü «Besondere Mond-Daten» – heute via specialMoonInfo (opp, specMoonB(s.label, s.label)), sonst «Nächster Blutmond» via nextTotalEclipse(dayStart + DAY_MS) als specMoonB-Zeile; keine eigene Sektion mehr', (function () { var sp = S.specialMoonInfo(S.localDayStart('2026-03-03')); var b = sp.filter(function (x) { return /blutmond/i.test(x.label); })[0]; var nt = S.nextTotalEclipse(Date.UTC(2026, 10, 17, 12) + 86400000); var ntd = new Date(nt.opp); return !!b && typeof b.opp === 'number' && b.opp > 0 && !!nt && nt.type === 'total' && ntd.getUTCFullYear() === 2028 && ntd.getUTCMonth() === 11 && ntd.getUTCDate() === 31 && sm.indexOf('var blut = null') < 0 && sm.indexOf("tx('smjNextBlood')") >= 0 && sm.indexOf('nextTotalEclipse(dayStart + DAY_MS)') >= 0 && sm.indexOf('specMoonB(s.label, s.label)') >= 0; })());
  ok('sonne-mond.html: ⏱️ Tageslicht-Zeile mit dezenter Sonderfarbe – row(…, \'day\') + CSS #times tr.day td (warmes Gelb)', sm.indexOf('#times tr.day td { background:rgba(245,182,66,.16); }') >= 0 && sm.indexOf("azCell(ev.sunrise) + ' \u2013 ' + azCell(ev.sunset), 'day')") >= 0);
  ok('Kalender (.ics): buildEventsIcs – VCALENDAR, 5 VEVENTs (Finsternis/Blutmond, Blauer Mond, Super-/Mikromond, Milchstrasse), je 3 VALARM (TRIGGER -P7D/-P1D/PT0S), unique UIDs, CRLF, DTSTART-Format', (function () { var ics = S.buildEventsIcs(47.3779, 8.5403, Date.UTC(2026, 10, 17, 12), Date.UTC(2026, 10, 17, 22, 0, 0)); var ve = (ics.match(/BEGIN:VEVENT/g) || []).length, va = (ics.match(/BEGIN:VALARM/g) || []).length, uids = ics.match(/UID:[^\r\n]+/g) || []; var ics2 = S.buildEventsIcs(47.3779, 8.5403, Date.UTC(2026, 2, 4, 12), Date.UTC(2026, 2, 4, 12, 0, 0)); var sm1 = S.nextSuperMoon(Date.UTC(2026, 10, 17, 12)), mm1 = S.nextMicroMoon(Date.UTC(2026, 10, 17, 12)), mw1 = S.nextMilkyWayNight(47.3779, 8.5403, Date.UTC(2026, 10, 17, 12)); return ics.indexOf('BEGIN:VCALENDAR') === 0 && ics.indexOf('VERSION:2.0') >= 0 && /END:VCALENDAR\r\n$/.test(ics) && ve === 5 && va === ve * 3 && ics.indexOf('TRIGGER:-P7D') >= 0 && ics.indexOf('TRIGGER:-P1D') >= 0 && ics.indexOf('TRIGGER:PT0S') >= 0 && uids.length === ve && new Set(uids).size === ve && /DTSTART:\d{8}T\d{6}Z/.test(ics) && ics.indexOf('Blauer Mond') >= 0 && ics.indexOf('Supermond') >= 0 && ics.indexOf('Mikromond') >= 0 && ics.indexOf('Milchstrasse') >= 0 && ics2.indexOf('Blutmond') >= 0 && !!sm1 && sm1.dist < 360000 && !!mm1 && mm1.dist > 405000 && !!mw1 && mw1.dayStart > Date.UTC(2026, 10, 17, 12); })());
  ok('sonne-mond.html: Dark Mode (data-theme="dark" – eigene :root-Variablen inkl. --spec-*) + spec-Farben als CSS-Variablen (CSS + inline via SPEC_MOON_COLORS) + tageszeitabhaengige Statuskarte (#statusCard, hexA + phaseInfo-Farbe als borderTop/Gradient)', ['Dark Mode: greift nur mit', '--spec-blue:#2f6db3', '--spec-blue:#7fb0e8', 'b.spec-blue { color:var(--spec-blue) !important; }', '.hint.spec b .moonred {', "'spec-red': 'var(--spec-red)'", 'id="statusCard"', "style.borderTop = '5px solid ' + pi.c", 'hexA(pi.c, 0.12)'].every(x => sm.indexOf(x) >= 0) && S.hexA('#c0392b', 0.12) === 'rgba(192,57,43,0.12)');
  ok('sonne-mond.html: «Besondere Mond-Daten» besser lesbar/grösser – .hint.spec font-size .98rem + line-height 1.55, summary .92rem, li margin 5px, b 1.12em', ['.hint.spec { font-size:.98rem; line-height:1.55; }', '.hint.spec > summary { font-size:.92rem; }', '.hint.spec ul li { margin:5px 0; }', '.hint.spec b { font-size:1.12em; }'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: Dark Mode (data-theme="dark" – eigene :root-Variablen inkl. --spec-*) + spec-Farben als CSS-Variablen (CSS + inline via SPEC_MOON_COLORS) + tageszeitabhaengige Statuskarte (#statusCard, hexA + phaseInfo-Farbe als borderTop/Gradient)', ['Dark Mode: greift nur mit', '--spec-blue:#2f6db3', '--spec-blue:#7fb0e8', 'b.spec-blue { color:var(--spec-blue) !important; }', "'spec-red': 'var(--spec-red)'", 'id="statusCard"', "style.borderTop = '5px solid ' + pi.c", 'hexA(pi.c, 0.12)'].every(x => sm.indexOf(x) >= 0) && S.hexA('#c0392b', 0.12) === 'rgba(192,57,43,0.12)');

  ok('ICS Modal: Button öffnet Fenster (#icsModal.open) mit Event-Checkboxen (#icsList/.icsEv), Export via #icsOk (downloadIcs → nur angehakte), Abbrechen/Overlay via #icsCancel/#icsModal, CSS #icsModal/#icsModal.open', ['id="icsModal"', '#icsModal.open { display:flex; }', 'id="icsOk"', 'id="icsCancel"', 'downloadIcs(sel)', "classList.add('open')", "classList.remove('open')", 'var ib = $(\'icsList\')'].every(x => sm.indexOf(x) >= 0) && (sm.match(/id="icsList"/g) || []).length === 1 && sm.indexOf("if (e.target && e.target.id === 'btnIcs') { $('icsModal').classList.add('open'); }") >= 0);
  ok('ICS Auswahl + Ort nach Koordinaten: buildEventsIcs(onlyUids) filtert, LOCATION=«Ort – Koords», VALARM-DESCRIPTION=«Event – Koords – Ort: Name» (Koords zuerst), Button nur «📅 Im Kalender eintragen», Checkboxen #icsList/.icsEv', (function () { var evs = S.collectCalendarEvents(47.3779, 8.5403, Date.UTC(2026, 10, 17, 12)); var ics = S.buildEventsIcs(47.3779, 8.5403, Date.UTC(2026, 10, 17, 12), Date.UTC(2026, 10, 17, 22, 0, 0), [evs[0].uid, evs[2].uid], 'Zürich'); var ve = (ics.match(/BEGIN:VEVENT/g) || []).length; return ve === 2 && ics.indexOf('LOCATION:Zürich – 47.3779\\, 8.5403') >= 0 && (ics.match(/47\.3779\\, 8\.5403 – Ort: Z\u00fcrich/g) || []).length === 6 && sm.indexOf("tx('smH2Ics')") >= 0 && sm.indexOf('Erinnerungen 7 T / 1 T / am Ereignis)</button>') < 0 && sm.indexOf('id="icsList"') >= 0 && sm.indexOf('class="icsEv"') >= 0 && sm.indexOf("querySelectorAll('#icsList input.icsEv:checked')") >= 0 && sm.indexOf('onlyUids.indexOf(e.uid)') >= 0 && sm.indexOf("lines.push('LOCATION:' + icsEsc(loc))") >= 0 && sm.indexOf("state.name || ''") >= 0; })());
  ok('sonne-mond.html: Footer nennt die präzise Mondtheorie (Meeus/ELP2000-82), nicht mehr «vereinfacht»', sm.indexOf('Mond nach präziser Mondtheorie (Meeus/ELP2000-82') >= 0 && sm.indexOf('vereinfachter Mondtheorie') < 0);
  ok('sonne-mond.html: Button «In Kalender eintragen» (#btnIcs) im Ausklappmenü + Event-Delegation an #times + Blob-Download sonne-mond-events.ics + CSP blob:', ['id="btnIcs"', 'buildEventsIcs(state.lat, state.lon, state.dayStart', "$('times').addEventListener('click'", "'sonne-mond-events.ics'", "default-src 'self' blob:", 'BEGIN:VALARM'].every(x => sm.indexOf(x) >= 0));
  ok('moonPhaseEmoji: 8 Stufen – Neumond 🌑, Viertel 🌓/🌗, Vollmond 🌕; tagesaktuell via moonPhaseInfo (29.01.2025 🌑, 14.03.2025 🌕)', S.moonPhaseEmoji(0) === '🌑' && S.moonPhaseEmoji(0.125) === '🌒' && S.moonPhaseEmoji(0.25) === '🌓' && S.moonPhaseEmoji(0.375) === '🌔' && S.moonPhaseEmoji(0.5) === '🌕' && S.moonPhaseEmoji(0.625) === '🌖' && S.moonPhaseEmoji(0.75) === '🌗' && S.moonPhaseEmoji(0.875) === '🌘' && S.moonPhaseEmoji(1) === '🌑' && S.moonPhaseEmoji(S.moonPhaseInfo(S.localDayStart('2025-01-29') + 43200000).phase) === '🌑' && S.moonPhaseEmoji(S.moonPhaseInfo(S.localDayStart('2025-03-14') + 43200000).phase) === '🌕');
  ok('moonPhaseEmoji: Suedhalbkugel spiegelt die Sichel (8 -> 0/4 symmetrisch, 1<->7, 2<->6, 3<->5), Nordhalbkugel unveraendert', S.moonPhaseEmoji(0.125, true) === '\ud83c\udf18' && S.moonPhaseEmoji(0.25, true) === '\ud83c\udf17' && S.moonPhaseEmoji(0.375, true) === '\ud83c\udf16' && S.moonPhaseEmoji(0.625, true) === '\ud83c\udf14' && S.moonPhaseEmoji(0.75, true) === '\ud83c\udf13' && S.moonPhaseEmoji(0.875, true) === '\ud83c\udf12' && S.moonPhaseEmoji(0, true) === '\ud83c\udf11' && S.moonPhaseEmoji(0.5, true) === '\ud83c\udf15' && S.moonPhaseEmoji(0.125) === '\ud83c\udf12' && S.moonPhaseEmoji(0.25) === '\ud83c\udf13');
  ok('smTipNoonB: kein festes \u00abAzimut 180\u00b0/S\u00fcden\u00bb mehr, alle 5 Sprachen verweisen auf Azimut-Spalte + Wendekreis', ['de', 'fr', 'it', 'es', 'pt'].every(function (l) { var src = fs.readFileSync(path.join(__dirname, '..', 'js', 'texte-' + l + '.js'), 'utf8'); var m = src.match(/smTipNoonB: "([^"]*)"/); if (!m) { return false; } var t = JSON.parse('"' + m[1] + '"'); return t.indexOf('180') < 0 && /Wendekreis|tropique|tropico|tr\u00f3pico/.test(t) && /Azimut-Spalte|colonne azimut|colonna azimut|columna de acimut|coluna de azimute/.test(t); }));
  ok('MOON_PHASE_NAMES: gebräuchliche Bezeichnungen – Neumond, Sichelmond (zu/abnehmend), Halbmond (Viertel), Vollmond; 17.11.2026 -> Halbmond', (function () { const n = S.MOON_PHASE_NAMES; const q = S.moonPhaseInfo(S.localDayStart('2026-11-17') + 43200000); return n.length === 8 && n[0] === 'Neumond' && n[4] === 'Vollmond' && /Sichelmond/.test(n[1]) && /Sichelmond/.test(n[7]) && /Halbmond/.test(n[2]) && /Halbmond/.test(n[6]) && q.name === n[2]; })());
  ok('fullMoonsInMonth: Jan 2018 + Mai 2026 je 2 Vollmonde (Blauer Mond), Nov 2026 nur 1', S.fullMoonsInMonth(2018, 0).length === 2 && S.fullMoonsInMonth(2026, 4).length === 2 && S.fullMoonsInMonth(2026, 10).length === 1);
  ok('moonEcliptic (Meeus/ELP2000-82, 60+60 Terme + Gezeiten-Term -25.858″/cy²): Referenz 12.04.1992 00:00 UT – lam 133.162655, b -3.229126, dist 368409.7 km', (function () { const e = S.moonEcliptic((2448724.5 - 2440587.5) * 86400000); return S.MOON_TERMS_LR.length === 60 && S.MOON_TERMS_B.length === 60 && sm.indexOf('-25.858') >= 0 && Math.abs(e.lam - 133.162655) < 0.001 && Math.abs(e.b - (-3.229126)) < 0.001 && Math.abs(e.dist - 368409.7) < 1; })());
  ok('moonEcliptic Langzeitbereich: Jahr 1000/3000/1919 – gueltige Werte, Konjunktion 29.05.1919 (totale SoFi) gefunden', (function () { function okDate(y) { const e = S.moonEcliptic(Date.UTC(y, 0, 1)); return isFinite(e.lam) && e.lam >= 0 && e.lam < 360 && Math.abs(e.b) <= 5.3 && e.dist > 340000 && e.dist < 420000; } var best = 1e9; for (var t = Date.UTC(1919, 4, 29, 6, 0); t <= Date.UTC(1919, 4, 29, 22, 0); t += 60000) { var jd = S.toJD(t); var e2 = S.moonEcliptic(t); var sp = S.sunParams(jd); var dRa = (e2.ra - sp.ra) * Math.cos(e2.dec * S.RAD); var d = Math.acos(Math.sin(e2.dec * S.RAD) * Math.sin(sp.dec) + Math.cos(e2.dec * S.RAD) * Math.cos(sp.dec) * Math.cos(dRa)) * S.DEG; if (d < best) { best = d; } } return okDate(1000) && okDate(3000) && okDate(1919) && best < 0.5; })());
  ok('eclipseAt: 03.03.2026 + 31.01.2018 + 14.03.2025 total (Blutmond), 20.02.2027 partiell, 24.11.2026 keine', (function () { const f = function (y, mo) { return S.fullMoonsInMonth(y, mo)[0]; }; return S.eclipseAt(f(2026, 2)).type === 'total' && S.eclipseAt(f(2025, 2)).type === 'total' && S.eclipseAt(S.fullMoonsInMonth(2018, 0)[1]).type === 'total' && S.eclipseAt(f(2027, 1)).type === 'partiell' && S.eclipseAt(f(2026, 10)).type === 'keine'; })());
  ok('specialMoonInfo: 31.05.2026 Blauer Mond + Mikromond; 03.03.2026 Blutmond; 17.11.2026 leer', (function () { const a = S.specialMoonInfo(S.localDayStart('2026-05-31')).map(x => x.label); const b = S.specialMoonInfo(S.localDayStart('2026-03-03')).map(x => x.label); const c = S.specialMoonInfo(S.localDayStart('2026-11-17')); return a.indexOf('Blauer Mond') >= 0 && a.indexOf('Mikromond') >= 0 && b.indexOf('Blutmond') >= 0 && c.length === 0; })());
  ok('nextEclipse/nextBlueMoon ab 17.11.2026: Finsternis Anfang 2027 (22.01. halbschatten / 20.02. partiell), Blauer Mond 31.12.2028', (function () { const e = S.nextEclipse(Date.UTC(2026, 10, 17)); const b = S.nextBlueMoon(Date.UTC(2026, 10, 17)); const ed = new Date(e.opp); return !!e && ed.getUTCFullYear() === 2027 && (ed.getUTCMonth() === 0 || ed.getUTCMonth() === 1) && (e.type === 'partiell' || e.type === 'total' || e.type === 'halbschatten') && !!b && b.year === 2028 && b.month === 11 && new Date(b.t).getUTCDate() === 31; })());
  ok('sonne-mond.html: Ausklappmenü «Besondere Mond-Daten» in Mond-Gruppe (details.hint.spec, Cache pro Tag)', ['<details class="hint spec">', 'Besondere Mond-Daten', 'specialMoonInfo(dayStart)', 'nextEclipse(dayStart)', 'nextBlueMoon(dayStart)', 'state.specDay !== dayStart'].every(x => sm.indexOf(x) >= 0));
  ok('specMoonClass + specMoonB (Klasse + Inline-Farbe + Emoji) + CSS: Blauer Mond blau, Blutmond rot, partiell dunkel (spec-shade), Halbschatten dezent (spec-faint), Supermond pulsiert (specPulse), Mikromond grau, reduced-motion-Fallback', S.specMoonClass('Blauer Mond') === 'spec-blue' && S.specMoonClass('Blutmond') === 'spec-red' && S.specMoonClass('Partielle Mondfinsternis') === 'spec-shade' && S.specMoonClass('Halbschatten-Mondfinsternis') === 'spec-faint' && S.specMoonClass('Supermond') === 'spec-super' && S.specMoonClass('Mikromond') === 'spec-micro' && S.specMoonClass('x') === '' && S.specMoonB('Blutmond', 'Blutmond') === '<b class="spec-red" style="color:var(--spec-red) !important"><span class="moonred"></span>Blutmond</b>' && S.specMoonB('Blauer Mond', 'Blauer Mond') === '<b class="spec-blue" style="color:var(--spec-blue) !important">🌕 Blauer Mond</b>' && S.specMoonB('Halbschatten-Mondfinsternis', 'Halbschatten-Mondfinsternis') === '<b class="spec-faint" style="color:var(--spec-faint) !important">🌔 Halbschatten-Mondfinsternis</b>' && S.specMoonB('x', 'x') === '<b class="">x</b>' && ['b.spec-blue', 'b.spec-red', 'b.spec-shade { color:var(--spec-shade) !important;', 'b.spec-faint { color:var(--spec-faint) !important;', 'b.spec-super', '@keyframes specPulse', 'prefers-reduced-motion: reduce', 'b.spec-micro { color:var(--spec-micro) !important; font-size:.85em; }'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: «Nächste Mondfinsternis» (rot/dunkel/dezent je Typ) und «Nächster Blauer Mond» (blau) als specMoonB(...) mit Klasse + Inline-Farbe + Emoji – DOM-Kette details.hint.spec > b.spec-*', (function () { return sm.indexOf('<details class="hint spec">') >= 0 && sm.indexOf("tx('smjNextEcl')") >= 0 && sm.indexOf("tx('smjNextBlue')") >= 0 && sm.indexOf('specMoonB(s.label, s.label)') >= 0 && sm.indexOf('b.spec-blue { color:') >= 0 && sm.indexOf('b.spec-red { color:') >= 0 && sm.indexOf('b.spec-shade { color:') >= 0 && sm.indexOf('b.spec-faint { color:') >= 0 && sm.indexOf('b.spec-super {') >= 0; })());
  ok('sonne-mond.html: Mondphase als dynamisches Phasen-Icon in Tabelle + Mond-Abschnittsheader + Statuskarte', ['moonPhaseEmoji(ph.phase, state.lat < 0)', "tx('smjSecMoon')", "$('stMoonPhase').textContent = moonPhaseEmoji(ph.phase, state.lat < 0)"].every(x => sm.indexOf(x) >= 0) && sm.indexOf("row('🌕 Mondphase") < 0);
  ok('TIME_SOURCES: mind. 3 Quellen mit name/url/parse/mode + kurzem label fuer die Anzeige', Array.isArray(S.TIME_SOURCES) && S.TIME_SOURCES.length >= 3 && S.TIME_SOURCES.every(s => typeof s.name === 'string' && typeof s.label === 'string' && s.label.length <= 22 && typeof s.url === 'function' && typeof s.parse === 'function' && (s.mode === 'json' || s.mode === 'text' || s.mode === 'header')) && S.TIME_SOURCES[0].label === 'Cloudflare' && sm.indexOf('source: src.label || src.name') >= 0);
  ok('TIME_SOURCES: URLs zeigen auf erlaubte Hosts', S.TIME_SOURCES.every(s => /^https:\/\/(www\.cloudflare\.com|worldtimeapi\.org|api\.open-meteo\.com)\//.test(s.url())));
  ok('TIME_SOURCES: Auto-URLs parameterfrei (keine Zeitzone/Koordinaten in der URL)', S.TIME_SOURCES.every(s => { const u = s.url(); return u.indexOf('Europe/') < 0 && u.indexOf('timeZone=') < 0 && u.indexOf('latitude=47') < 0 && u.indexOf('longitude=8') < 0; }));
  ok('Quelle worldtimeapi ist /api/ip (ohne Zeitzone in der URL)', S.TIME_SOURCES.some(s => s.url() === 'https://worldtimeapi.org/api/ip'));
  ok('Quelle open-meteo nutzt latitude=0&longitude=0&timezone=UTC', S.TIME_SOURCES.some(s => /latitude=0&longitude=0&current=temperature_2m&timezone=UTC/.test(s.url())));
  ok('tzName() liefert IANA-Zeitzone oder UTC', typeof S.tzName() === 'string' && S.tzName().length > 0);
  ok('dateStrOf', S.dateStrOf(new Date(2026, 5, 22, 0, 30).getTime()) === '2026-06-22');
  {
    const wt = S.TIME_SOURCES.find(s => s.url() === 'https://worldtimeapi.org/api/ip');
    ok('Quelle worldtimeapi /api/ip: unixtime -> ms', near(wt.parse({ unixtime: 1763400000 }), 1763400000000, 1) && isNaN(wt.parse({})));
    const om = S.TIME_SOURCES.find(s => s.name.indexOf('api.open-meteo.com') === 0);
    ok('Quelle open-meteo: current.time + utc_offset_seconds (+1h)', om.parse({ current: { time: '2025-11-17T14:30' }, utc_offset_seconds: 3600 }) === Date.UTC(2025, 10, 17, 13, 30));
    ok('Quelle open-meteo: UTC-Offset 0', om.parse({ current: { time: '2025-11-17T14:30' }, utc_offset_seconds: 0 }) === Date.UTC(2025, 10, 17, 14, 30));
    ok('Quelle open-meteo: ohne current.time -> NaN', isNaN(om.parse({})));
    const cf = S.TIME_SOURCES.find(s => s.mode === 'text');
    ok('Quelle cloudflare cdn-cgi/trace: ts= parsen', near(cf.parse('h=www.cloudflare.com\nts=1763400000.5\n'), 1763400000500, 1) && isNaN(cf.parse('garbage')));
    const hd = S.TIME_SOURCES.find(s => s.mode === 'header');
    ok('Quelle HTTP-Date-Header: RFC1123 parsen', hd.parse('Wed, 18 Nov 2026 07:20:00 GMT') === Date.UTC(2026, 10, 18, 7, 20) && isNaN(hd.parse(null)));
    ok('Header-Quelle nutzt HEAD + date', hd.method === 'HEAD' && hd.header === 'date');
  }
  {
    const csp = sm.match(/Content-Security-Policy"[^>]*/)[0];
    ok('CSP: Zeitquellen-Hosts in connect-src, timeapi.io nicht', ['https://nominatim.openstreetmap.org', 'https://worldtimeapi.org', 'https://api.open-meteo.com', 'https://www.cloudflare.com'].every(h => csp.indexOf(h) >= 0) && csp.indexOf('timeapi.io') < 0);
  }
  ok('sonne-mond.html: Zeitquellen-Liste im Markup (Auto + Nachschlagen + time.gov)', ['cdn-cgi/trace', 'worldtimeapi.org/api/ip', 'api.open-meteo.com/v1/forecast', 'worldtimeapi.org/api/timezone/', 'timeapi.io/api/time/current/zone', 'time.gov', 'Systemuhr'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: Datenschutz-Hinweis (IP-Adresse, parameterfreie URLs, client_ip)', sm.indexOf('IP-Adresse') >= 0 && sm.indexOf('parameterfreie') >= 0 && sm.indexOf('client_ip') >= 0);
  ok('sonne-mond.html: Zeitquellen-Block als Ausklappmenü (<details class="hint zeitq">, zugeklappt) – Inhalt inkl. Datenschutz darin, Abschalt-Checkbox #zeitSync bleibt sichtbar ausserhalb; Tipp-<details class="hint"> bleibt eindeutig', sm.indexOf('class="hint zeitq"') >= 0 && sm.indexOf('⏱ Zeitquellen') >= 0 && sm.indexOf('</div></details>') < sm.indexOf('id="zeitSync"') && sm.indexOf('.hint.zeitq { font-size:.9rem; }') >= 0 && (sm.match(/<details class="hint">/g) || []).length === 1);
  ok('sonne-mond.html: Zeitabgleich abschaltbar (Checkbox zeitSync)', sm.indexOf('id="zeitSync"') >= 0 && sm.indexOf('Zeitabgleich deaktiviert') >= 0);
  ok('sonne-mond.html: fetchNetTime mit Header-Modus, Fallback Systemuhr', sm.indexOf("src.mode === 'header'") >= 0 && sm.indexOf('Systemuhr (keine Verbindung)') >= 0 && sm.indexOf('function nowMs()') >= 0);
  ok('sonne-mond.html: Besucherzaehler laeuft ueber js/counter.js (site=sonne-mond aus Dateinamen)', sm.indexOf('src="js/counter.js"') >= 0);
  ok('sonne-mond.html: CSP connect-src enthaelt self (counter.php)', (sm.match(/Content-Security-Policy"[^>]*/) || [''])[0].indexOf("connect-src 'self' https://nominatim.openstreetmap.org") >= 0);
  ok('sonne-mond.html: Datenschutz-Link im Footer', sm.indexOf('href="koordinaten/datenschutz.html"') >= 0);
  ok('shiftDateStr: +1/-1 Tag, Monats-/Jahreswechsel, Schaltjahr', S.shiftDateStr('2026-06-21', 1) === '2026-06-22' && S.shiftDateStr('2026-06-21', -1) === '2026-06-20' && S.shiftDateStr('2026-03-01', -1) === '2026-02-28' && S.shiftDateStr('2024-02-28', 1) === '2024-02-29' && S.shiftDateStr('2026-12-31', 1) === '2027-01-01' && S.shiftDateStr('2026-01-01', -1) === '2025-12-31' && S.shiftDateStr('xx', 1) === 'xx');
  ok('sonne-mond.html: Tag-Schalter dayMinus/dayPlus vorhanden und verdrahtet', sm.indexOf('id="dayMinus"') >= 0 && sm.indexOf('id="dayPlus"') >= 0 && sm.indexOf('shiftDateStr(state.datum, -1)') >= 0 && sm.indexOf('shiftDateStr(state.datum, 1)') >= 0);
  ok('calendarGrid: Juni 2026 (1.6. ist Montag) – 42 Zellen, 30 im Monat, Start/Ende korrekt', (function () { const g = S.calendarGrid(2026, 5); return g.length === 42 && g[0].date === '2026-06-01' && g[0].inMonth === true && g.filter(c => c.inMonth).length === 30 && g[41].date === '2026-07-12'; })());
  ok('calendarGrid: Februar 2026 = 28 Tage, Februar 2024 (Schaltjahr) = 29 Tage', S.calendarGrid(2026, 1).filter(c => c.inMonth).length === 28 && S.calendarGrid(2024, 1).filter(c => c.inMonth).length === 29);
  ok('monthLabel deutsch', S.monthLabel(2026, 10) === 'November 2026' && S.monthLabel(2026, 0) === 'Januar 2026');
  ok('sonne-mond.html: Maus-Kalender vorhanden und verdrahtet (calBtn/calPop/Monat-Navigation/Tag-Klick via applyDatum)', ['id="calBtn"', 'id="calPop"', 'cal-day', 'id="calPrev"', 'id="calNext"', 'calendarGrid(calY, calM)', "applyDatum(b.getAttribute('data-date'))"].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html verlinkt SVG-Favicon img/sonne-mond.svg', sm.indexOf('<link rel="icon" type="image/svg+xml" href="img/sonne-mond.svg">') >= 0);
  ok('sonne-mond.html: Header nutzt brand-icon img statt Emoji', sm.indexOf('<span class="brand-icon"><img src="img/sonne-mond.svg"') >= 0 && sm.indexOf('brand-icon">☀') < 0);
  ok('sonne-mond.html: CSS sizing fuer .brand-icon img', sm.indexOf('.brand-icon img {') >= 0);
  {
    const svgF = path.join(__dirname, '..', 'img', 'sonne-mond.svg');
    ok('Icon-Datei vorhanden: img/sonne-mond.svg', fs.existsSync(svgF));
    const svg2 = fs.readFileSync(svgF, 'utf8');
    ok('SVG gueltig mit viewBox 0 0 200 200 (wie motorsaeage.svg)', svg2.indexOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">') === 0);
    ok('SVG enthaelt Sonne (Amber-Kreis + Strahlen) und Mond (Sichel)', svg2.indexOf('fill="#f5b942"') >= 0 && (svg2.match(/<line /g) || []).length >= 8 && svg2.indexOf('fill="#9db4d0"') >= 0 && svg2.indexOf('fill-rule="evenodd"') >= 0);
  }
  ok('sonne-mond.html: animierter Hintergrund sky-bg mit bg-sun + bg-moon', ['class="sky-bg"', 'class="bg-sun"', 'class="bg-moon"', '@keyframes bgSunArc', '@keyframes bgMoonArc', 'aria-hidden="true"'].every(x => sm.indexOf(x) >= 0));
    ok('Hintergrund farbiger/natuerlicher: Sonne radialGradient gelb (#fff3c4 -> #ffd54a -> #f7ad24 -> #ef9412) + Strahlen-Verlauf + Glow, Mond linearGradient blaugrau wie Icon (#eef4fd -> #b9cbe4 -> #8fa9c9) + Glow; groesser (110px) + sichtbarer (opacity .22/.18, dark .3/.24)', ['radialGradient id="bgSunG"', 'stop-color="#ffd54a"', 'stop-color="#ef9412"', 'linearGradient id="bgRayG"', 'linearGradient id="bgMoonG"', 'stop-color="#b9cbe4"', 'stop-color="#8fa9c9"', 'url(#bgSunG)', 'url(#bgMoonG)', 'width:110px; height:110px; opacity:.22', 'opacity:.18; animation:bgMoonArc', 'drop-shadow(0 0 22px rgba(247,173,36,.55))', 'drop-shadow(0 0 16px rgba(157,180,208,.5))', '.bg-sun { opacity:.3; }', '.bg-moon { opacity:.24; }'].every(x => sm.indexOf(x) >= 0));
ok('sonne-mond.html: Hintergrund-Sonne/Mond gegenlaeufig (Ebbe/Flut) + reduced-motion', sm.indexOf('animation-delay:-35s') >= 0 && /prefers-reduced-motion: reduce[\s\S]*?\.bg-sun \{ animation:none/.test(sm) && /prefers-reduced-motion: reduce[\s\S]*?\.bg-moon \{ animation:none/.test(sm));
  ok('sonne-mond.html: Hintergrund hinter dem Inhalt (z-index) und klick-durchlaessig', sm.indexOf('.sky-bg { position:fixed; inset:0; z-index:0; overflow:hidden; pointer-events:none; }') >= 0 && sm.indexOf('position:relative; z-index:1;') >= 0);
  ok('buildSearchUrls: 2 Quellen (Nominatim + Photon), q encodiert', (function () { const u = S.buildSearchUrls('San Andrés', 28.1, -16.7); return u.length === 2 && u[0].indexOf('nominatim.openstreetmap.org/search') >= 0 && u[0].indexOf('q=San%20Andr%C3%A9s') >= 0 && u[1].indexOf('photon.komoot.io/api/') >= 0; })());
  ok('buildSearchUrls: viewbox-Bias um (28.1, -16.7) + bounded=0 + photon lat/lon', (function () { const u = S.buildSearchUrls('x', 28.1, -16.7); return u[0].indexOf('viewbox=-18.7,26.1,-14.7,30.1') >= 0 && u[0].indexOf('bounded=0') >= 0 && u[1].indexOf('lat=28.1&lon=-16.7') >= 0; })());
  ok('buildSearchUrls: ohne Koordinate kein Bias', (function () { const u = S.buildSearchUrls('x', NaN, NaN); return u[0].indexOf('viewbox=') < 0 && u[0].indexOf('bounded=') < 0 && u[1].indexOf('lat=') < 0; })());
  ok('dedupeOrtResults: Duplikate entfernt, Reihenfolge stabil, kaputte Eintraege raus', (function () { const r = S.dedupeOrtResults([{ lat: 28.12, lon: -16.71, name: 'San Andrés' }, { lat: 28.1204, lon: -16.7098, name: 'san andrés' }, { lat: 28.5, lon: -16.2, name: 'La Laguna' }, { lat: NaN, lon: 1, name: 'kaputt' }]); return r.length === 2 && r[0].name === 'San Andrés' && r[1].name === 'La Laguna'; })());
  ok('nominatimSub / photonLabel', S.nominatimSub({ address: { state: 'Santa Cruz de Tenerife', country: 'Spanien' } }) === 'Santa Cruz de Tenerife, Spanien' && S.nominatimSub({}) === '' && S.photonLabel({ name: 'San Andrés', city: 'San Andrés y Sauces', state: 'Santa Cruz de Tenerife', country: 'Spain' }) === 'San Andrés, San Andrés y Sauces, Santa Cruz de Tenerife, Spain');
  ok('sonne-mond.html: Ortssuche robust verdrahtet (buildSearchUrls + Bias + Dedupe + Adressdetails + Tipp)', ['buildSearchUrls(q, lat, lon)', 'viewbox=', 'bounded=0', 'addressdetails=1', 'photon.komoot.io/api/', 'dedupeOrtResults', 'San Andrés Teneriffa'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: CSP enthaelt photon.komoot.io', (sm.match(/Content-Security-Policy"[^>]*/) || [''])[0].indexOf('https://photon.komoot.io') >= 0);
  ok('sonne-mond.html: locKnown-Tracking (Default-Koordinate ohne Bias; saved/URL/applyCoords setzen true)', sm.indexOf('locKnown: false') >= 0 && (sm.match(/state\.locKnown = true/g) || []).length >= 3);
  ok('sonne-mond.html: Suche priorisiert lokal via biasGeo-Checkbox (Geraetestandort nur bei bereits erteilter Berechtigung), Fallback gesetzte Koordinate', sm.indexOf("$('biasGeo').checked") >= 0 && sm.indexOf('if ($(\'biasGeo\').checked) { geoStandort(starte); } else { starte(null); }') >= 0 && sm.indexOf('run(geo.lat, geo.lon, geo)') >= 0 && sm.indexOf('run(state.locKnown ? state.lat : NaN, state.locKnown ? state.lon : NaN, null)') >= 0);
  ok('sonne-mond.html: biasGeo-Checkbox im Markup (default an) + Geraetestandort als erster Treffer', sm.indexOf('id="biasGeo" checked') >= 0 && sm.indexOf('Mein Gerätestandort') >= 0);
  ok('sonne-mond.html: Tipp nennt Kanarische Inseln als Beispiel', sm.indexOf('Kanarische Inseln') >= 0);
  ok('normalizeQuery: Akzente/Gross-Kleinschreibung/Zeichen raus', S.normalizeQuery('San Andrés') === 'san andres' && S.normalizeQuery('ZÜRICH!!') === 'zurich' && S.normalizeQuery('  Teneriffa  ') === 'teneriffa');
  ok('queryVariants: Original + normiert + letztes Wort abgeschnitten (max 3)', (function () { const v = S.queryVariants('San Andres Tenerifa'); return v[0] === 'San Andres Tenerifa' && v.indexOf('san andres') >= 0 && v.length <= 3 && S.queryVariants('Bern').length === 1 && S.queryVariants('San Andrés').indexOf('san andres') >= 0; })());
  ok('levenshtein', S.levenshtein('abc', 'abc') === 0 && S.levenshtein('abc', 'abd') === 1 && S.levenshtein('abc', 'abcd') === 1 && S.levenshtein('tenerifa', 'tenerife') === 1);
  ok('similarity: case/akzent-tolerant, 0 bei fremd', S.similarity('san andres', 'San Andrés, Santa Cruz de Tenerife, Spanien') === 1 && S.similarity('Bern', 'Zürich HB') === 0);
  ok('rankOrtResults: Treffer mit passendem Namen nach oben (stabil)', (function () { const r = S.rankOrtResults([{ name: 'Zürich', label: 'Zürich, Schweiz' }, { name: 'San Andrés', label: 'San Andrés, Santa Cruz de Tenerife, Spanien' }], 'San Andres'); return r[0].name === 'San Andrés' && r[1].name === 'Zürich'; })());
  ok('isStrongOrtMatch: exakt passender Name ist stark (Eiffelturm ja, Teneriffa-Strand nein, Akzente/Gross egal, leerer Query nein)', (function () { return S.isStrongOrtMatch('Eiffelturm', { name: 'Eiffelturm', label: 'Eiffelturm, Avenue Anatole France, Paris, Frankreich' }) === true && S.isStrongOrtMatch('EIFFELTURM', { name: 'Eiffelturm', label: 'Tour Eiffel, Paris' }) === true && S.isStrongOrtMatch('Eiffelturm', { name: 'Playa de las Teresitas', label: 'Playa de las Teresitas, Santa Cruz de Tenerife, Kanarische Inseln' }) === false && S.isStrongOrtMatch('San Andres', { name: 'San Andr\u00e9s', label: 'San Andr\u00e9s, Santa Cruz de Tenerife, Spanien' }) === true && S.isStrongOrtMatch('', { name: 'x', label: 'x' }) === false; })());
  ok('rankOrtResults: starker globaler Treffer vor schwachem lokalem Bias-Treffer (Fall Eiffelturm von den Kanaren aus)', (function () { const r = S.rankOrtResults([{ lat: 28.19, lon: -16.43, name: 'Puerto de Santiago', label: 'Puerto de Santiago, Santiago del Teide, Teneriffa' }, { lat: 48.8584, lon: 2.2945, name: 'Eiffelturm', label: 'Eiffelturm, 7. Arrondissement, Paris, Frankreich' }], 'Eiffelturm'); return r.length === 2 && r[0].name === 'Eiffelturm' && r[1].name === 'Puerto de Santiago'; })());
  ok('sonne-mond.js: bei Bias zusaetzlich weltweit ohne viewbox/lat-lon abfragen + Quellen-Index via i % 2', sm.indexOf('if (hasBias) { urls = urls.concat(buildSearchUrls(v, NaN, NaN)); }') >= 0 && sm.indexOf('var hasBias = isFinite(lat)') >= 0 && sm.indexOf('var src = i % 2;') >= 0 && sm.indexOf('if (src === 0)') >= 0);
  ok('sonne-mond.html: coordInfo-Zeile steht direkt unter der Ueberschrift Ort & Tag (vor Formular und Button-Zeile); tzManWrap bleibt unter der Button-Zeile vor den Chips', (function () { const iH2 = sm.indexOf('data-i18n="smH2Ort"'), iForm = sm.indexOf('id="coordForm"'), iRow = sm.indexOf('class="btnrow"'), iBtn = sm.indexOf('id="posBtn"'), iChips = sm.indexOf('<div class="chips" id="chips">'), iInfo = sm.indexOf('id="coordInfo"'), iTz = sm.indexOf('id="tzManWrap"'); return iH2 >= 0 && iInfo > iH2 && iInfo < iForm && iInfo < iRow && iBtn > iRow && iTz > iBtn && iTz < iChips; })());
  ok('sonne-mond.html: Tipp erklaert zusaetzliche weltweite Suche ohne Bias + exakter Name ganz oben', sm.indexOf('Zus\u00e4tzlich wird immer auch weltweit ohne Bias gesucht') >= 0 && sm.indexOf('exakt passendem Namen') >= 0);
  ok('haversineKm: Zuerich-Paris ~480 km, identisch 0, Antipoden ~20015 km', (function () { const a = S.haversineKm(47.3769, 8.5417, 48.8566, 2.3522); return a > 460 && a < 500 && S.haversineKm(10, 20, 10, 20) === 0 && Math.abs(S.haversineKm(0, 0, 0, 180) - 20015) < 30; })());
  ok('ortDbLookup: naechster Eintrag im Umkreis gewinnt, ausserhalb null, kaputte Zeilen/leer/NaN ignoriert', (function () { const db = 'Alpha|47.0|8.0|CHE\nBeta|48.85|2.29|FRA\nkaputt\nGamma|28.46|-16.25|ESP'; const h = S.ortDbLookup(db, 48.8584, 2.2945, 60); const h2 = S.ortDbLookup(db, 10, 10, 60); const h3 = S.ortDbLookup(db, 28.5, -16.3, 30); return h && h.name === 'Beta' && h.distKm < 1 && h2 === null && h3 && h3.name === 'Gamma' && h3.distKm < 15 && S.ortDbLookup('', 1, 1, 60) === null && S.ortDbLookup(db, NaN, 1, 60) === null; })());
  ok('ort-db.js (ORT_DB): >= 280000 Eintraege (GeoNames allCountries weltweit ALLE Siedlungen >= 50 Einw. + kuratiert; ES >= 1500, US >= 7000, CA >= 1300, AU >= 3600, NZ >= 150), Format Name|lat|lon|CC, Lookups: Paris -> Eiffelturm, Teneriffa -> Santa Cruz, Los Cristianos, Salt Lake City, Havana, Whitehorse, Niagara Falls, Sydney, Uluru, Queenstown, offenes Meer -> null', (function () { const db = S.ORT_DB; const lines = db.split('\n'); const bad = lines.filter(l => !/^[^|\n]+\|-?\d+(\.\d+)?\|-?\d+(\.\d+)?\|[A-Z0-9?]{2,3}$/.test(l)); const p = S.ortDbLookup(db, 48.8584, 2.2945, 5); const tf = S.ortDbLookup(db, 28.47, -16.25, 30); const o = S.ortDbLookup(db, 0, -30, 60); const esCount = lines.filter(l => l.endsWith('|ES')).length; const usCount = lines.filter(l => l.endsWith('|US')).length; const caCount = lines.filter(l => l.endsWith('|CA')).length; const auCount = lines.filter(l => l.endsWith('|AU')).length; const nzCount = lines.filter(l => l.endsWith('|NZ')).length; const lc = S.ortDbLookup(db, 28.0503, -16.7163, 5); const slc = S.ortDbLookup(db, 40.761, -111.891, 5); const hav = S.ortDbLookup(db, 23.113, -82.366, 5); const wh = S.ortDbLookup(db, 60.716, -135.054, 10); const nf = S.ortDbLookup(db, 43.095, -79.076, 10); const syd = S.ortDbLookup(db, -33.868, 151.209, 5); const ulu = S.ortDbLookup(db, -25.345, 131.036, 30); const qn = S.ortDbLookup(db, -45.031, 168.663, 10); return lines.length >= 280000 && esCount >= 1500 && usCount >= 7000 && caCount >= 1300 && auCount >= 3600 && nzCount >= 150 && bad.length === 0 && p && /eiffel/i.test(p.name) && tf && tf.distKm < 30 && o === null && lc && /cristianos/i.test(lc.name) && lc.distKm < 2 && slc && /salt lake/i.test(slc.name) && hav && /havana/i.test(hav.name) && wh && /whitehorse/i.test(wh.name) && nf && /niagara/i.test(nf.name) && syd && /sydney/i.test(syd.name) && ulu && /uluru/i.test(ulu.name) && qn && /queenstown/i.test(qn.name); })());
  ok('sonne-mond.js: applyCoords("") loescht alten Namen; coordForm-Submit + posBtn + Geraetestandort-Treffer rufen danach reverseGeocode()', sm.indexOf('if (name != null) { state.name = String(name); }') >= 0 && (sm.match(/applyCoords\(r\.lat, r\.lon, ''\);\s*\n\s*reverseGeocode\(\);/) || []).length === 1 && (sm.match(/applyCoords\(pos\.coords\.latitude, pos\.coords\.longitude, ''\);\s*\n\s*reverseGeocode\(\);/) || []).length === 1 && (sm.match(/applyCoords\(devPos\.lat, devPos\.lon, ''\);\s*\n\s*reverseGeocode\(\);/) || []).length === 1);
  ok('sonne-mond.js: reverseGeocode(force) + Offline-Fallback ortDbLocal -> loadOrtDb (js/ort-db.js, lazy) + ortDbLookup(...,60) + Anzeige "≈ Name (ca. x km)"', sm.indexOf('function ortDbLocal()') >= 0 && sm.indexOf("sc.src = 'js/ort-db.js'") >= 0 && sm.indexOf('function loadOrtDb(cb)') >= 0 && sm.indexOf('function ortDbLoaded()') >= 0 && sm.indexOf('var hit = ortDbLookup(ORT_DB, state.lat, state.lon, 60);') >= 0 && sm.indexOf("'\u2248 ' + hit.name") >= 0 && sm.indexOf("location.protocol === 'http:' || location.protocol === 'https:'") >= 0);
  ok('sonne-mond.js: URL-Parameter lat/lon abweichend von gespeicherten -> alter Name wird verworfen', sm.indexOf('var sameAsSaved = state.locKnown') >= 0 && sm.indexOf("if (!sameAsSaved) { state.name = ''; }") >= 0);
  ok('Daten-Dumps bleiben aus dem Repo: ort-db.sql und dem-etopo1.patch.sql sind entfernt (33 MB bzw. 3 MB, veraltetes Schema), in .gitignore eingetragen und entstehen lokal neu - das Schema legt tools/import-geonames.php an (CREATE TABLE/ALTER fuer geonameid, alt, alt2, alt3, name_xx, iata, dem)', (function () {
    const w = path.join(__dirname, '..');
    const gi = fs.readFileSync(path.join(w, '.gitignore'), 'utf8');
    const imp = fs.readFileSync(path.join(w, 'tools', 'import-geonames.php'), 'utf8');
    return !fs.existsSync(path.join(w, 'ort-db.sql'))
      && !fs.existsSync(path.join(w, 'dem-etopo1.patch.sql'))
      && !fs.existsSync(path.join(w, 'ort-db-10.sql'))
      && gi.indexOf('ort-db.sql') >= 0 && gi.indexOf('*.patch.sql') >= 0
      && imp.indexOf('ALTER TABLE orte ADD COLUMN') >= 0
      && imp.indexOf('uq_geonameid') >= 0
      && fs.readFileSync(path.join(w, 'README.md'), 'utf8').indexOf('Release-Asset') >= 0;
  })());
  ok('ort-db.php: MySQL-Endpunkt geh\u00e4rtet (PDO prepared statements, Haversine 6371 + Bounding-Box + Sortierung Siedlung-zuerst, lat/lon + maxkm validiert, 404 bei keinem Treffer, count=1, nosniff/CSP/no-store/noindex, DB_* Platzhalter, Zugangsdatei an drei Stellen gesucht: Docroot, geschuetzt/, ../private/; ?plz= sortiert exakten Treffer und Land CH zuerst, &cc= erzwingt ein Land)', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); return ['new PDO(', 'prepare(', '6371.0', 'RADIANS', 'BETWEEN', "(COALESCE(feat, '') LIKE 'PPL%') DESC, distKm ASC", 'LIMIT 25', 'abs($lat) > 90.0', 'MAX_MAXKM', 'X-Content-Type-Options: nosniff', "default-src 'none'", 'Cache-Control: no-store', 'X-Robots-Tag: noindex', "isset($_GET['count'])", "ortDbFail(404", 'JSON_UNESCAPED_UNICODE', "(COALESCE(iata, '') = ?) DESC", "(COALESCE(norm, '') = ?) DESC", 'pop DESC, ', 'ortDbGrund', 'keine Zugangsdatei gefunden', 'Access denied', 'to database', 'ortDbGrundText', 'ORT_DB_DEBUG', 'Passwortlaenge: ', 'debugVoll', "enthaelt noch DB_USER/DB_PASS = CHANGEME", 'Unknown database', "define('DB_PASS', 'CHANGEME')", "db-lesen.local.php", "__DIR__ . '/geschuetzt/db-lesen.local.php'", "__DIR__ . '/../private/db-lesen.local.php'", "ORDER BY (plz IN (", ")) DESC, (cc = ?) DESC, CHAR_LENGTH(plz) ASC", "AND cc = ?", "strtoupper(preg_replace('/\\s+/', '', $plz))", "plz LIKE ? ESCAPE ?", "$vorLand = $landWunsch !== '' ? $landWunsch : 'CH';", "if (!defined('DB_HOST'))"].every(x => f.indexOf(x) >= 0) && f.indexOf("isset($_GET['debug'])") < 0 && fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8').indexOf('db-lesen.local.php') >= 0; })());
ok('Ort-Suche: Zeitzone und Ortszeit stimmen - ort-db.php liefert tz auch in der Namenssuche (q=), ort-suche-page.js holt eine fehlende Zeitzone ueber den naechsten Ort nach und zeigt ohne sie einen Strich statt der Geraetezeit', (function () { const odb = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); return odb.indexOf("$tzSel = $hasTz ? 'tz' : \"CAST('' AS CHAR(40))\"") >= 0 && odb.indexOf("'tz' => (string) ($r['tz'] ?? ''),") >= 0 && os.indexOf('function tzNachtragen(r)') >= 0 && os.indexOf("api('ort-db.php?lat=' + encodeURIComponent(r.lat) + '&lon=' + encodeURIComponent(r.lon) + '&maxkm=250')") >= 0 && os.indexOf('id="osTz"') >= 0 && os.indexOf("off = tx('osZeitzoneUnbekannt')") >= 0 && os.indexOf("toLocaleTimeString('de-CH')") < 0; })());
ok('Ort-Suche: der Bundesstaat/Kanton (admin1) unterscheidet gleichnamige Orte - ort-db.php liefert admin1 auch in der Namenssuche (q=, Rueckfall fuer alte Schemas ohne die Spalte), die Trefferliste zeigt "US · ID" und die Detailzeile "Land" ebenfalls', (function () { const odb = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); return odb.indexOf("$admin1Sel = $hasAdmin1 ? 'admin1' : \"CAST('' AS CHAR(20))\"") >= 0 && odb.indexOf(". $tzSel . ' AS tz, ' . $admin1Sel . ' AS admin1'") >= 0 && odb.indexOf("'admin1' => (string) ($r['admin1'] ?? ''),") >= 0 && os.indexOf("(r.admin1 ? ' · ' + esc(r.admin1) : '')") >= 0 && os.indexOf("esc(r.cc || '') + (r.admin1 ? ' · ' + esc(r.admin1) : '')") >= 0; })());
ok('sonne-mond.html: Ortssuche zeigt denselben Spinner - css/spinner.css + js/spinner.js werden geladen (Precache vorhanden), ortSucheLaeuft(true) beim Start von searchOrt, ortSucheLaeuft(false) sobald nichts mehr laeuft (renderResults bei pending <= 0, Cache-Treffer und Promise.all-Ende)', (function () { const sm = fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8'); const h = fs.readFileSync(path.join(__dirname, '..', 'sonne-mond.html'), 'utf8'); const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'); return h.indexOf('<link rel="stylesheet" href="css/spinner.css">') >= 0 && h.indexOf('<script src="js/spinner.js" defer></script>') >= 0 && h.indexOf('src="js/spinner.js" defer></script>\n<script src="js/coords.js"') >= 0 && sm.indexOf('function ortSucheLaeuft(on)') >= 0 && sm.indexOf("Spinner.show(b.parentNode, 'Ortsuche läuft …')") >= 0 && sm.indexOf('Spinner.hide(b.parentNode)') >= 0 && sm.indexOf('ortSucheLaeuft(true);\n    if (!ortDataLoaded())') >= 0 && sm.indexOf('if (pending <= 0) { ortSucheLaeuft(false); }') >= 0 && (sm.match(/ortSucheLaeuft\(false\)/g) || []).length >= 2 && sw.indexOf("'css/spinner.css', 'js/spinner.js'") >= 0; })());
ok('Ort-Suche: IATA-Zeile nur mit Daten - eigener Code direkt, sonst der naechste Flughafen mit Distanz (iataNear/iataNearKm aus ortDbIataNear, max 150 km), ohne Code und ohne Flughafen faellt die Zeile ganz weg (kein "IATA -")', (function () { const odb = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); return odb.indexOf('function ortDbIataNear(PDO $pdo, float $lat, float $lon, float $maxKm = 150.0): ?array') >= 0 && odb.indexOf("WHERE iata IS NOT NULL AND iata <> '' AND lat BETWEEN ? AND ?") >= 0 && (odb.match(/\$iataNear = ortDbIataNear\(/g) || []).length >= 2 && odb.indexOf("$e['iataNear'] = $iataNear['iata']; $e['iataNearKm'] = $iataNear['km'];") >= 0 && odb.indexOf("$out['iataNear'] = $iataNear['iata']; $out['iataNearKm'] = $iataNear['km'];") >= 0 && os.indexOf("['IATA', esc(r.iata || '–')]") < 0 && os.indexOf('var iataZeile') >= 0 && os.indexOf("iataZeile = esc(tx('osNaechsterFlughafen', { code: r.iataNear, km: Math.round(+r.iataNearKm) }))") >= 0 && os.indexOf("if (iataZeile) { rows.push([esc(tx('osIata')), iataZeile]); }") >= 0; })());
ok('Ort-Suche: eigenes css/ort-suche.css mit Tokens statt Inline-<style> - Radien/Abstaende/Tempo als --os-*, Fokus-Ringe (box-shadow am Suchfeld), Einblend-Animation + prefers-reduced-motion, Druck-Layout (Bedienteile weg, Karte 240 px), Leaflet im Dark Mode abgedunkelt; Datei im sw.js-Precache', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche.css'), 'utf8'); const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'); return h.indexOf('<style>') < 0 && h.indexOf('<link rel="stylesheet" href="css/ort-suche.css">') >= 0 && c.indexOf('--os-radius:') >= 0 && c.indexOf('--os-tempo:') >= 0 && c.indexOf('box-shadow: 0 0 0 3px') >= 0 && c.indexOf('@keyframes os-einblenden') >= 0 && c.indexOf('@media (prefers-reduced-motion: reduce)') >= 0 && c.indexOf('@media print {') >= 0 && c.indexOf('#osMap { height: 240px') >= 0 && c.indexOf('.leaflet-tile-pane { filter: brightness(') >= 0 && sw.indexOf("'ort-suche.html', 'js/ort-suche-page.js', 'js/ort-reverse.js', 'css/ort-suche.css'") >= 0; })());
ok('Ort-Suche: Wetterzeile ueber js/wetter.js - Anbieterwahl nach Land (USA NWS/NOAA, Schweiz MeteoSchweiz ICON-CH1, Island Vedurstofa Islands, sonst Open-Meteo), nur die Koordinate geht raus (CSP connect-src mit api.open-meteo.com und api.weather.gov), WMO-Codes als Symbol + Text, gefuehlte Temperatur/Wind/Luftfeuchte/Tagesbereich, Generation-Guard gegen veraltete Antworten, bei Fehler/ohne Netz bleibt die Zeile verborgen, fehlt die aktuelle Temperatur (JMA/IPMA) steht «–» statt dass die Zeile verschwindet, Datenschutz nennt die Ort-Suche', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const ds = fs.readFileSync(path.join(__dirname, '..', 'js', 'datenschutz.js'), 'utf8'); return h.indexOf("connect-src 'self' https://api.open-meteo.com https://api.weather.gov https://xmlweather.vedur.is https://api.brightsky.dev https://dataset.api.hub.geosphere.at https://api.weather.gc.ca https://www.jma.go.jp https://api.ipma.pt https://openaccess.pf.api.met.ie;") >= 0 && h.indexOf('js/wetter.js') >= 0 && os.indexOf('function wetterLaden(r)') >= 0 && os.indexOf('window.Wetter.jetzt(r.lat, r.lon, r.cc)') >= 0 && os.indexOf("0: '\u2600\ufe0f'") >= 0 && os.indexOf("95: '\u26c8\ufe0f'") >= 0 && os.indexOf("tx('osWmo' + code)") >= 0 && os.indexOf('if (!j || gen !== wetterGen) { return; }') >= 0 && os.indexOf("var temp = isFinite(+j.temp) ? Math.round(+j.temp) : null;") >= 0 && os.indexOf('(temp === null ? \'–\' : temp)') >= 0 && os.indexOf('esc(j.quelle') >= 0 && os.indexOf('}).catch(function () {});') >= 0 && os.indexOf('id="osWetter" class="os-wetter" aria-live="polite" hidden') >= 0 && os.indexOf('wetterLaden(r);') >= 0 && ds.indexOf('Wetter-Check (Notfallblatt und Ort-Suche)') >= 0; })());

  ok('js/wetter.js (ausgefuehrt): Anbieterwahl nach Land – CH/LI -> MeteoSchweiz (ICON-CH1 fuer jetzt, ICON-CH2 fuer die Tagesliste, beides ueber Open-Meteo, weil die MeteoSchweiz-Rohdaten kein CORS haben), US/PR/VI -> NWS/NOAA (api.weather.gov), IS -> Vedurstofa Islands (vedur.is, 8 Synop-Stationen), SE -> SMHI und FI -> FMI ueber den eigenen Proxy wetter-proxy.php (kein CORS bzw. Key), jedes andere Land -> Open-Meteo; ohne Laendercode entscheidet der Laenderrahmen (Zuerich CH, Leadville US, Wien AT, Ottawa CA); Beschriftung «NWS · NOAA» / «MeteoSwiss» / «Open-Meteo»; gefuehlte Temperatur aus T/RH/Wind, Kurztext -> WMO-Code (Gewitter 95, Schauer 80, leichter Regen 61, halb bewoelkt 2, bewoelkt 3, klar 0, Schnee 73); vedur-XML ohne DOM geparst (Stundenwerte, m/s -> km/h, Tagesgruppen, valid=0 abgelehnt)', (function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'wetter.js'), 'utf8');
    const w = {};
    new Function('window', src)(w);
    const W = w.Wetter;
    if (!W) { console.log('    Wetter-Objekt fehlt'); return false; }
    const hat = (a, b) => W.anbieter(a[0], a[1], b) === a[2];
    const faelle = [
      [46.52, 6.63, 'meteoschweiz', 'CH'],
      [47.14, 9.52, 'meteoschweiz', 'LI'],
      [39.25, -106.29, 'nws', 'US'],
      [18.47, -66.11, 'nws', 'PR'],
      [48.21, 16.37, 'geosphere', 'AT'],
      [46.52, 6.63, 'meteoschweiz', ''],
      [39.25, -106.29, 'nws', undefined],
      [48.21, 16.37, 'geosphere', ''],
      [64.13, -21.90, 'vedur', 'IS'],
      [64.13, -21.90, 'vedur', ''],
      [65.68, -18.10, 'vedur', ''],
      [55.68, 12.57, 'openmeteo', 'DK'],
      [59.33, 18.07, 'smhi', 'SE'],
      [59.33, 18.07, 'smhi', ''],
      [60.17, 24.94, 'fmi', 'FI'],
      [60.17, 24.94, 'fmi', ''],
      [59.91, 10.75, 'openmeteo', 'NO']
    ];
    const anbieterOk = faelle.every(f => W.anbieter(f[0], f[1], f[3]) === f[2]);
    if (!anbieterOk) { console.log('    Anbieterwahl falsch'); }
    const gef = W.gefuehlt(30, 60, 10);
    return anbieterOk
      && W.beschriftung('nws') === 'NWS · NOAA'
      && W.beschriftung('meteoschweiz') === 'MeteoSwiss'
      && W.beschriftung('openmeteo') === 'Open-Meteo'
      && gef !== null && gef > 30 && gef < 35
      && W.gefuehlt(null, 60, 10) === null
      && W.codeAusText('Thunderstorm') === 95
      && W.codeAusText('Chance Rain Showers') === 80
      && W.codeAusText('Light Rain') === 61
      && W.codeAusText('Partly Cloudy') === 2
      && W.codeAusText('Mostly Cloudy') === 3
      && W.codeAusText('Clear') === 0
      && W.codeAusText('Snow') === 73
      && src.indexOf("var CH_KURZ = 'meteoswiss_icon_ch1';") >= 0
      && src.indexOf("var CH_LANG = 'meteoswiss_icon_ch2';") >= 0
      && src.indexOf("var NWS = 'https://api.weather.gov';") >= 0
      && src.indexOf("'/points/'") >= 0
      && src.indexOf('function mitRueckfall') >= 0
      && (src.match(/mitRueckfall\(/g) || []).length >= 11
      && W.beschriftung('vedur') === 'Ve\u00f0urstofa \u00cdslands'
      && Array.isArray(W.vedurStationen) && W.vedurStationen.length === 8
      && W.vedurStationen.every(st => st.id && st.name && st.lat > 62 && st.lat < 68 && st.lon > -26 && st.lon < -12)
      && typeof W.vedurAusXml === 'function'
      && typeof W.proxyLaden === 'function'
      && W.beschriftung('smhi') === 'SMHI'
      && W.beschriftung('fmi') === 'Ilmatieteen laitos'
      && src.indexOf("var PROXY = 'wetter-proxy.php';") >= 0
      && src.indexOf("'?anbieter=' + encodeURIComponent(anbieter)") >= 0
      && src.indexOf("'&lage=' +") < 0
      && (function () {
        const xml = '<?xml version="1.0" encoding="UTF-8"?><forecasts><station id="1"  valid="1"><name>Reykjav\u00edk</name>' +
          '<atime>2026-12-19 06:00:00</atime><err></err>' +
          '<forecast><ftime>2026-12-19 07:00:00</ftime><F>4</F><D>N</D><T>-2</T><W>Clear sky</W></forecast>' +
          '<forecast><ftime>2026-12-19 08:00:00</ftime><F>10</F><D>ESE</D><T>3</T><W>Rain showers</W></forecast>' +
          '<forecast><ftime>2026-12-20 12:00:00</ftime><F>2</F><D>S</D><T>7</T><W>Overcast</W></forecast>' +
          '</station></forecasts>';
        const d = W.vedurAusXml(xml);
        const gruppen = [];
        d.stunden.forEach(st => {
          const tag = new Date(st.t).toISOString().slice(0, 10);
          if (!gruppen.length || gruppen[gruppen.length - 1].tag !== tag) { gruppen.push({ tag: tag, temps: [] }); }
          gruppen[gruppen.length - 1].temps.push(st.temp);
        });
        let ungueltigAbgelehnt = false;
        try { W.vedurAusXml('<forecasts><station id="495" valid="0"><name>X</name></station></forecasts>'); }
        catch (e) { ungueltigAbgelehnt = true; }
        return d.id === '1' && d.name === 'Reykjav\u00edk' && d.stunden.length === 3
          && d.stunden[0].temp === -2 && d.stunden[0].wind === 14 && d.stunden[0].richtung === 'N'
          && d.stunden[1].wind === 36 && d.stunden[1].text === 'Rain showers'
          && d.stunden[0].t === Date.parse('2026-12-19T07:00:00Z')
          && gruppen.length === 2 && gruppen[0].temps.join(',') === '-2,3' && gruppen[1].temps.join(',') === '7'
          && ungueltigAbgelehnt;
      })();
  })());
  ok('js/wetter.js (ausgefuehrt): die weiteren Landesdienste – DE -> Bright Sky/DWD (api.brightsky.dev, Symbole als Textkennung), AT -> GeoSphere Austria (nwp-v2-1h-1km, 1 km, 61 Stunden, Wettersymbol aus Bewoelkung + Niederschlag abgeleitet), CA -> ECCC/GeoMet (citypageweather-realtime per bbox, Wochentagsnamen -> Datum), JP -> JMA (Vorhersagebuero statt Koordinate, 47+ Praefektursitze, Wettercodes ueber die Hunderterstelle), PT -> IPMA (naechste Stadt aus distrits-islands.json, idWeatherType 1..30 vollstaendig zugeordnet), IE -> Met Eireann (XML pro Koordinate, Symbolcodes der yr.no-Reihe); ohne Laendercode entscheidet der Laenderrahmen, ueberall Rueckfall auf Open-Meteo', (function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'wetter.js'), 'utf8');
    const w = {};
    new Function('window', src)(w);
    const W = w.Wetter;
    if (!W) { console.log('    Wetter-Objekt fehlt'); return false; }

    const faelle = [
      [52.52, 13.40, 'brightsky', 'DE'], [48.21, 16.37, 'geosphere', 'AT'],
      [45.42, -75.70, 'geomet', 'CA'], [35.69, 139.69, 'jma', 'JP'],
      [38.72, -9.14, 'ipma', 'PT'], [53.35, -6.26, 'meteireann', 'IE'],
      [52.52, 13.40, 'brightsky', ''], [48.21, 16.37, 'geosphere', ''],
      [45.42, -75.70, 'geomet', ''], [35.69, 139.69, 'jma', ''],
      [38.72, -9.14, 'ipma', ''], [53.35, -6.26, 'meteireann', ''],
      [52.52, 13.40, 'brightsky', undefined], [48.21, 16.37, 'geosphere', undefined]
    ];
    const anbieterOk = faelle.every(f => W.anbieter(f[0], f[1], f[3]) === f[2]);
    if (!anbieterOk) { console.log('    Anbieterwahl falsch'); }

    // Die Schweiz und Oesterreich liegen im deutschen Rahmen und muessen gewinnen.
    const vorrang = W.anbieter(46.52, 6.63, '') === 'meteoschweiz' && W.anbieter(47.14, 9.52, '') === 'meteoschweiz';

    const namen = W.beschriftung('brightsky') === 'DWD · Bright Sky'
      && W.beschriftung('geosphere') === 'GeoSphere Austria'
      && W.beschriftung('geomet') === 'ECCC · GeoMet'
      && W.beschriftung('jma') === 'JMA'
      && W.beschriftung('ipma') === 'IPMA'
      && W.beschriftung('meteireann') === 'Met Éireann'
      && W.beschriftung('unbekannt') === 'Open-Meteo';

    const brightsky = W.brightskySymbol('clear-day') === 0
      && W.brightskySymbol('partly-cloudy-day') === 2
      && W.brightskySymbol('cloudy') === 3
      && W.brightskySymbol('fog') === 45
      && W.brightskySymbol('rain') === 63
      && W.brightskySymbol('sleet') === 66
      && W.brightskySymbol('snow') === 73
      && W.brightskySymbol('thunderstorm') === 95;

    const geosphere = W.codeAusBewoelkung(95, 0) === 3
      && W.codeAusBewoelkung(60, 0) === 2
      && W.codeAusBewoelkung(5, 0) === 1
      && W.codeAusBewoelkung(0, 0.5) === 61
      && W.codeAusBewoelkung(0, 2) === 63
      && W.codeAusBewoelkung(0, 6) === 65;

    const gebiete = Array.isArray(W.jmaGebiete) && W.jmaGebiete.length >= 47
      && W.jmaGebiete.some(g => g.code === '130000' && g.name === 'Tokyo')
      && W.jmaGebiete.every(g => /^\d{6}$/.test(g.code) && g.lat > 24 && g.lat < 46 && g.lon > 122 && g.lon < 146);

    // JMA-Antwort wie sie www.jma.go.jp/bosai/forecast/data/forecast/130000.json liefert.
    const jmaDatei = [
      { publishingOffice: '\u6c17\u8c61\u5e81', reportDatetime: '2026-12-19T17:00:00+09:00', timeSeries: [
        { timeDefines: ['2026-12-19T17:00:00+09:00', '2026-12-20T00:00:00+09:00'],
          areas: [{ area: { name: '\u6771\u4eac\u5730\u65b9', code: '130010' }, weatherCodes: ['200', '315'], weathers: ['\u304f\u3082\u308a', '\u96e8'], winds: [], waves: [] }] },
        { timeDefines: ['2026-12-19T18:00:00+09:00', '2026-12-20T00:00:00+09:00'],
          areas: [{ area: { name: '\u6771\u4eac\u5730\u65b9', code: '130010' }, pops: ['10', '30'] }] },
        { timeDefines: ['2026-12-20T00:00:00+09:00', '2026-12-20T09:00:00+09:00'],
          areas: [{ area: { name: '\u6771\u4eac', code: '44132' }, temps: ['6', '9'] }] }
      ] },
      { publishingOffice: '\u6c17\u8c61\u5e81', timeSeries: [
        { timeDefines: ['2026-12-20T00:00:00+09:00', '2026-12-21T00:00:00+09:00'],
          areas: [{ area: { name: '\u6771\u4eac\u5730\u65b9', code: '130010' }, weatherCodes: ['315', '260'], pops: ['', '50'], reliabilities: ['', 'A'] }] },
        { timeDefines: ['2026-12-20T00:00:00+09:00', '2026-12-21T00:00:00+09:00'],
          areas: [{ area: { name: '\u6771\u4eac', code: '44132' }, tempsMin: ['', '2'], tempsMax: ['', '8'] }] }
      ] }
    ];
    const jmaTage = W.jmaAusJson(jmaDatei);
    const jmaOk = jmaTage.length === 3
      && jmaTage[0].tag === '2026-12-19' && jmaTage[0].code === 2 && jmaTage[0].p === 10
      && jmaTage[1].tag === '2026-12-20' && jmaTage[1].code === 65 && jmaTage[1].p === 30
      && jmaTage[1].min === 6 && jmaTage[1].max === 9
      && jmaTage[2].tag === '2026-12-21' && jmaTage[2].code === 3 && jmaTage[2].p === 50
      && jmaTage[2].min === 2 && jmaTage[2].max === 8;
    if (!jmaOk) { console.log('    JMA-Parser falsch: ' + JSON.stringify(jmaTage)); }

    const ipmaAlle = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30]
      .every(i => typeof W.ipmaCodes[i] === 'number');
    const ipmaOk = ipmaAlle && Object.keys(W.ipmaCodes).length === 30
      && W.ipmaCodes[1] === 0 && W.ipmaCodes[2] === 2 && W.ipmaCodes[4] === 3
      && W.ipmaCodes[8] === 82 && W.ipmaCodes[10] === 61 && W.ipmaCodes[17] === 45
      && W.ipmaCodes[18] === 73 && W.ipmaCodes[19] === 95 && W.ipmaCodes[28] === 85;

    // Met-Eireann-XML wie openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast?lat=53.35;long=-6.26
    const ieXml = '<weatherdata><product class="pointData">' +
      '<time datatype="forecast" from="2026-12-19T10:00:00Z" to="2026-12-19T10:00:00Z"><location altitude="39" latitude="53.3500" longitude="-6.2600">' +
      '<temperature id="TTT" unit="celsius" value="8.1"/><windDirection id="dd" deg="91.8" name="E"/>' +
      '<windSpeed id="ff" mps="5.0" beaufort="3" name="Gentle breeze"/><windGust id="ff_gust" mps="9.0"/>' +
      '<humidity value="74.5" unit="percent"/><cloudiness id="NN" percent="59.4"/>' +
      '<precipitation unit="mm" value="0.5" probability="20.0"/><symbol id="PartlyCloud" number="3"/></location></time>' +
      '<time datatype="forecast" from="2026-12-19T11:00:00Z" to="2026-12-19T11:00:00Z"><location>' +
      '<temperature id="TTT" unit="celsius" value="9.0"/><windSpeed id="ff" mps="1.0"/>' +
      '<humidity value="70.0" unit="percent"/><precipitation unit="mm" value="0.0"/><symbol id="Rain" number="12"/></location></time>' +
      '</product></weatherdata>';
    const ie = W.metieAusXml(ieXml);
    const ieOk = ie.length === 2
      && ie[0].temp === 8.1 && ie[0].wind === 18 && ie[0].feuchte === 74.5
      && ie[0].mm === 0.5 && ie[0].p === 20 && ie[0].code === 2 && ie[0].wolken === 59.4
      && ie[0].t === Date.parse('2026-12-19T10:00:00Z')
      && ie[1].code === 63 && ie[1].wind === 4;
    if (!ieOk) { console.log('    Met-Eireann-Parser falsch: ' + JSON.stringify(ie)); }

    // Wochentagsnamen der kanadischen Textprognose («Saturday night») -> Datum.
    const samstag = W.kanadaDatum('Saturday night', -75.7);
    const heute = W.kanadaDatum('Tonight', -75.7);
    const kanada = /^\d{4}-\d{2}-\d{2}$/.test(samstag)
      && new Date(samstag + 'T12:00:00Z').getUTCDay() === 6
      && /^\d{4}-\d{2}-\d{2}$/.test(heute)
      && W.kanadaDatum('Irgendwas', -75.7) === null;

    return anbieterOk && vorrang && namen && brightsky && geosphere && gebiete && jmaOk && ipmaOk && ieOk && kanada
      && src.indexOf("var BRIGHTSKY = 'https://api.brightsky.dev';") >= 0
      && src.indexOf("var GEOSPHERE = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast';") >= 0
      && src.indexOf("var GEOMET = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items';") >= 0
      && src.indexOf("var JMA = 'https://www.jma.go.jp/bosai/forecast/data/forecast';") >= 0
      && src.indexOf("var IPMA = 'https://api.ipma.pt/open-data';") >= 0
      && src.indexOf("var METIE = 'https://openaccess.pf.api.met.ie/metno-wdb2ts/locationforecast';") >= 0
      && src.indexOf('/nwp-v2-1h-1km?parameters=2t,2r,10u,10v,tp,tcc&lat_lon=') >= 0
      && src.indexOf("'&date=' + von + '&last_date=' + bis") >= 0
      && src.indexOf("'/distrits-islands.json'") >= 0
      && src.indexOf("'/forecast/meteorology/cities/daily/'") >= 0
      && src.indexOf("'?lat=' + (+lat).toFixed(4) + ';long='") >= 0
      && src.indexOf("?f=json&limit=20&bbox=") >= 0
      && (src.match(/mitRueckfall\(/g) || []).length >= 17
      && (src.match(/if \(id === '(brightsky|geosphere|geomet|jma|ipma|meteireann|meteofrance|knmi|arpae|aemet)'\)/g) || []).length === 30;
  })());
  ok('js/wetter.js (ausgefuehrt): Frankreich, Niederlande und Italien ueber die amtlichen Open-Meteo-Modelle (Meteo-France AROME France fuer jetzt und ARPEGE Europe fuer die Tage, KNMI HARMONIE AROME Europe, ICON-2I von ItaliaMeteo/ARPAE) – kein Key, kein Proxy, derselbe Weg wie bei der Schweiz; Spanien ueber den eigenen Proxy (AEMET, Vorhersage pro Gemeinde, Key bleibt serverseitig). Dazu die Regression, dass Wetter.tage() IMMER { tage: [...] } liefert und Tage ohne Hoechst- UND Tiefstwert (KNMI reicht nur zwei Tage, JMA liefert fuer heute oft keine Temperatur) wegfallen statt als «- / -» in der Tabelle zu stehen: vorher gaben Open-Meteo, die Schweiz und NWS eine blosse Liste zurueck, js/app.js prueft aber Array.isArray(tage.tage) und haette die Tagesliste im Notfallblatt als «ungueltige Daten» verworfen', (function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'wetter.js'), 'utf8');
    const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
    const w = {};
    new Function('window', src)(w);
    const W = w.Wetter;
    if (!W) { console.log('    Wetter-Objekt fehlt'); return false; }

    const faelle = [
      [48.86, 2.35, 'meteofrance', 'FR'], [45.76, 4.84, 'meteofrance', 'FR'],
      [52.37, 4.90, 'knmi', 'NL'], [51.92, 4.48, 'knmi', 'NL'],
      [41.90, 12.50, 'arpae', 'IT'], [45.46, 9.19, 'arpae', 'IT'],
      [40.42, -3.70, 'aemet', 'ES'], [39.57, 2.65, 'aemet', 'ES'],
      [28.12, -15.43, 'aemet', 'ES'],
      [48.86, 2.35, 'meteofrance', ''], [52.37, 4.90, 'knmi', ''],
      [41.90, 12.50, 'arpae', ''], [40.42, -3.70, 'aemet', ''],
      [40.42, -3.70, 'aemet', undefined]
    ];
    const anbieterOk = faelle.every(f => W.anbieter(f[0], f[1], f[3]) === f[2]);
    if (!anbieterOk) { console.log('    Anbieterwahl falsch'); }

    // Die Nachbarlaender duerfen sich nicht gegenseitig wegschnappen.
    const grenzen = W.anbieter(46.52, 6.63, '') === 'meteoschweiz'
      && W.anbieter(47.14, 9.52, '') === 'meteoschweiz'
      && W.anbieter(52.52, 13.40, '') === 'brightsky'
      && W.anbieter(48.21, 16.37, '') === 'geosphere'
      && W.anbieter(51.51, -0.13, '') === 'openmeteo';

    const namen = W.beschriftung('meteofrance') === 'Météo-France · AROME'
      && W.beschriftung('knmi') === 'KNMI · HARMONIE'
      && W.beschriftung('arpae') === 'ICON-2I · ItaliaMeteo'
      && W.beschriftung('aemet') === 'AEMET';

    return anbieterOk && grenzen && namen
      && src.indexOf("var MF_AROME = 'meteofrance_arome_france';") >= 0
      && src.indexOf("var MF_ARPEGE = 'meteofrance_arpege_europe';") >= 0
      && src.indexOf("var KNMI_MODELL = 'knmi_harmonie_arome_europe';") >= 0
      && src.indexOf("var ARPAE_MODELL = 'italia_meteo_arpae_icon_2i';") >= 0
      && src.indexOf('omJetzt(lat, lon, MF_AROME)') >= 0
      && src.indexOf('omTage(lat, lon, MF_ARPEGE, n)') >= 0
      && src.indexOf("proxyLaden(lat, lon, 'aemet', 1)") >= 0
      && src.indexOf("proxyLaden(lat, lon, 'aemet', n)") >= 0
      && src.indexOf("function istES(lat, lon)") >= 0
      && src.indexOf('if (land === \'ES\') { return \'aemet\'; }') >= 0
      // Regression Tagesliste: kein Zweig darf eine blosse Liste zurueckgeben.
      && src.indexOf('function alsTagliste') >= 0
      && src.indexOf('mitRueckfall(id, omTage(') < 0
      && src.indexOf('mitRueckfall(id, nwsTage(') < 0
      && (src.match(/alsTagliste\(/g) || []).length >= 8
      && (src.match(/taglisteSaeubern\(/g) || []).length >= 9
      && W.taglisteSaeubern([{ tag: 'a', max: null, min: null }, { tag: 'b', max: 5, min: 1 }]).length === 1
      && W.taglisteSaeubern([{ tag: 'a', max: null, min: 1 }]).length === 1
      && (function () { try { W.taglisteSaeubern([{ tag: 'a', max: null, min: null }]); return false; } catch (e) { return true; } })()
      && app.indexOf('Array.isArray(tage.tage)') >= 0;
  })());
  ok('wetter-proxy.php (neu): kein offener Proxy – Anbieter-Whitelist (smhi, fmi), Upstream-URL nur aus festen Hosts + number_format-Zahlen, lat/lon numerisch und auf ±90/±180 geprueft, tage 1..5, nur GET (405 sonst), curl/file_get_contents mit 8 s Zeitlimit und 2 MB Grenze, API-Keys nur aus geschuetzt/wetter-zugang.local.php (fehlt der Key -> 503 nicht-konfiguriert), CORS nur fuer die eigenen Hosts (kein Sternchen), no-store/nosniff, Version + Selbsttest --selbsttest fuer die CI, SMHI auf die neue snow1g-API umgestellt (die alte pmp3g-API hat SMHI am 31.03.2026 abgeschaltet) und ohne den veralteten Aufruf curl_close (PHP 8.5 schreibt sonst eine Deprecated-Warnung ins JSON), Datei in der Soll-Liste von pruef-dateien.php und in .gitignore steht der Key', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const php = rdS('wetter-proxy.php');
    const pf = rdS('tools/pruef-dateien.php');
    const ci = rdS('.github/workflows/ci.yml');
    const gi = rdS('.gitignore');
    const feste = [
      "const PROXY_VERSION = '2026-12-19.5';",
      'function proxyAnbieter(): array',
      "'smhi' => [",
      "'fmi' => [",
      'https://opendata-download-metfcst.smhi.se',
      'https://opendata.fmi.fi/wfs',
      'https://opendata.aemet.es/opendata/api/prediccion/especifica/municipio/diaria/',
      'https://opendata.aemet.es/opendata/api/maestro/municipios',
      'function proxyNormalisiereAemet',
      'function proxyAemetGemeinde',
      'function proxyUrlErlaubt',
      "'keyImQuery' => true",
      'function proxyZugang(): array',
      'geschuetzt/wetter-zugang.local.php',
      '../private/wetter-zugang.local.php',
      "'nicht-konfiguriert'",
      'ctype_digit($_GET[\'tage\'])',
      'number_format($lat, 4, \'.\', \'\')',
      'number_format($lon, 4, \'.\', \'\')',
      '$lat < -90.0 || $lat > 90.0 || $lon < -180.0 || $lon > 180.0',
      "'methode'",
      'PROXY_TIMEOUT',
      'CURLOPT_TIMEOUT => PROXY_TIMEOUT',
      'CURLOPT_FOLLOWLOCATION => false',
      'PROXY_MAX_BYTES',
      'PROXY_ORIGINS',
      "'https://fotoweb.li'",
      'Access-Control-Allow-Origin: \' . $erlaubt',
      'X-Content-Type-Options: nosniff',
      'function proxySelbsttest(): int',
      "--selbsttest",
      'proxyNormalisiereSmhi',
      'proxyNormalisiereFmi',
      'proxyWmoAusSmhi',
      'proxyWmoAusFmi',
      'proxyTageAusStunden',
      // SMHI hat die alte pmp3g-API am 31.03.2026 abgeschaltet, aktuell ist snow1g
      "'https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1'",
      "'/geotype/point/lon/'",
      "'format'",
      'air_temperature',
      'probability_of_precipitation'
    ];
    const fehlt = feste.filter(x => php.indexOf(x) < 0);
    if (fehlt.length) { console.log('    wetter-proxy.php fehlt: ' + fehlt.join(' | ')); }
    // Kommentare ausblenden: sie erklaeren die Umstellung und nennen die alte API
    const smhiBlock = ((php.match(/'smhi' => \[[\s\S]*?\],/) || [''])[0])
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const keinPmp3g = smhiBlock.indexOf('pmp3g/version/2') < 0
      && smhiBlock.indexOf('snow1g/version/1') >= 0;
    const keinCurlClose = !/^\s*curl_close\s*\(/m.test(php);
    const keinOffenerProxy = !/\$_GET\[\s*['"]url['"]\s*\]/.test(php)
      && !/Access-Control-Allow-Origin:\s*\*/.test(php)
      && php.indexOf('CURLOPT_FOLLOWLOCATION => true') < 0
      && php.indexOf("($anbieter['url'])($latText, $lonText, $tage, $key)") >= 0
      && php.indexOf('proxyFehler(400, \'anbieter\'') >= 0;
    return fehlt.length === 0 && keinOffenerProxy && keinPmp3g && keinCurlClose
      && pf.indexOf("['wetter-proxy.php', 'PROXY_VERSION', '2026-12-19.5']") >= 0
      && ci.indexOf('php -l wetter-proxy.php') >= 0
      && ci.indexOf('php wetter-proxy.php --selbsttest') >= 0
      && ci.indexOf('wetter-proxy.php?anbieter=boese') >= 0
      && gi.indexOf('wetter-zugang.local.php') >= 0
      && !/db-lesen\.local\.php\s*\n\s*# API-Keys/.test(gi);
  })());
  ok('tools/wetter-proxy-pflege.php (neu): Wartungsskript fuer wetter-proxy.php – Modi ohne Arg (Status), --pruefen, --live, --url=https://…, --reparieren, --cache-leeren, --selbsttest, --help; prueft Pfade und realpath, Format der Key-Datei (Key wird NIE ausgegeben, nur «gesetzt (n Zeichen)»), Rechte 0600, .htaccess, Cache-Alter, PROXY_VERSION gegen die Soll-Liste von pruef-dateien.php, schliessendes ?> am Dateiende, PHP >= 8.0, curl/allow_url_fopen/mbstring, veraltete Funktionsaufrufe (curl_close ab PHP 8.5, utf8_encode/decode, strftime, each, create_function, money_format), SMHI live ueber snow1g/version/1; Selbsttest ohne Netz fuer die CI, Version in der Soll-Liste und in der CI (php -l + --selbsttest)', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const f = rdS('tools/wetter-proxy-pflege.php');
    const pf = rdS('tools/pruef-dateien.php');
    const ci = rdS('.github/workflows/ci.yml');
    const feste = [
      'wetter-proxy-pflege.php – Version 2026-12-19.2',
      "const SKRIPT_VERSION = '2026-12-19.2';",
      "'--pruefen'",
      "'--live'",
      "'--reparieren'",
      "'--cache-leeren'",
      "'--selbsttest'",
      "'--help'",
      '--url=',
      'function sollVersion',
      'function proxyVersion',
      'function keyKandidaten',
      "const KEY_DATEI = 'wetter-zugang.local.php';",
      "wurzel() . '/geschuetzt/'",
      "dirname(wurzel()) . '/private/'",
      '0600',
      'realpath',
      'gesetzt (',
      'Veraltete Funktionen',
      'curl_close',
      'utf8_encode',
      'strftime',
      'create_function',
      'money_format',
      "version_compare(PHP_VERSION, '8.0.0', '>=')",
      'allow_url_fopen',
      'mbstring',
      'snow1g/version/1',
      'Selbsttest'
    ];
    const fehlt = feste.filter(x => f.indexOf(x) < 0);
    if (fehlt.length) { console.log('    wetter-proxy-pflege.php fehlt: ' + fehlt.join(' | ')); }
    const keyNieAusgegeben = f.indexOf('var_dump($zugang') < 0
      && f.indexOf('print_r($zugang') < 0
      && f.indexOf('echo $key') < 0
      && /gesetzt \(/.test(f);
    return fehlt.length === 0
      && keyNieAusgegeben
      && pf.indexOf("['tools/wetter-proxy-pflege.php', 'SKRIPT_VERSION', '2026-12-19.2']") >= 0
      && ci.indexOf('php -l tools/wetter-proxy-pflege.php') >= 0
      && ci.indexOf('php tools/wetter-proxy-pflege.php --selbsttest') >= 0;
  })());
  ok('Wetter-Anbieter verdrahtet: js/wetter.js laedt vor dem Seitenskript in ort-suche.html, ort-suche-desktop.html und notfallblatt.html, alle drei erlauben api.weather.gov in der CSP (connect-src) und erlauben api.open-meteo.com, api.weather.gov und xmlweather.vedur.is, die Quelle steht in .os-wetter-src bzw. .ov-w-src, das Notfallblatt holt Tagesliste + aktuellen Wert ueber Wetter.tage/Wetter.jetzt und schreibt «–» statt einer erfundenen Regenmenge, js/wetter.js steht im sw.js-Precache (v55)', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const seiten = { 'ort-suche.html': 'js/ort-suche-page.js', 'ort-suche-desktop.html': 'js/ort-suche-desktop.js', 'notfallblatt.html': 'js/app.js' };
    const seitenOk = Object.keys(seiten).every(f => {
      const c = rdS(f);
      const iW = c.indexOf('<script src="js/wetter.js" defer></script>');
      return iW >= 0 && c.indexOf(seiten[f]) > iW
        && c.indexOf("connect-src 'self'") >= 0
        && c.indexOf('https://api.weather.gov') >= 0
        && c.indexOf('https://xmlweather.vedur.is') >= 0
        && c.indexOf('https://api.open-meteo.com') >= 0;
    });
    const app = rdS('js/app.js');
    const osMobil = rdS('js/ort-suche-page.js');
    const osDesk = rdS('js/ort-suche-desktop.js');
    const sw = rdS('sw.js');
    return seitenOk
      && app.indexOf('window.Wetter.tage(w.lat, w.lon, null, 3)') >= 0
      && app.indexOf('window.Wetter.jetzt(w.lat, w.lon, null)') >= 0
      && app.indexOf("istZahl(t.mm) ? Math.round(t.mm * 10) / 10 + ' mm' : '–'") >= 0
      && osMobil.indexOf('os-wetter-src') >= 0 && osDesk.indexOf('ov-w-src') >= 0
      && sw.indexOf("'js/wetter.js'") >= 0
      && sw.indexOf("var CACHE = 'notfallblatt-v57';") >= 0;
  })());
ok('Ort-Suche: der Lade-Spinner hoert wieder auf zu drehen - .spinner[hidden] { display: none; } in css/spinner.css (ohne die Regel gewinnt display:inline-block gegen das hidden-Attribut), und Loeschen bzw. leere Eingabe schalten setLoading(false) samt Such-Button wieder frei', (function () { const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'spinner.css'), 'utf8'); const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); return c.indexOf('.spinner[hidden] { display: none; }') >= 0 && c.indexOf('display: inline-block') >= 0 && os.indexOf('if (!q) { setLoading(false); return; }') >= 0 && os.indexOf('resZeigen(true);\n      setLoading(false);\n      detEl.style.display') >= 0 && (os.match(/setLoading\(false\)/g) || []).length >= 4; })());
ok('Ort-Suche: nach der Auswahl klappt die Trefferliste zu - resZeigen() setzt resEl.hidden, #osResToggle (aria-controls/aria-expanded, Label mit Trefferzahl) holt sie zurueck, neue Suche und Loeschen zeigen sie wieder, Button-Regel [hidden] gewinnt gegen button{display:inline-block}', (function () { const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche.css'), 'utf8'); return os.indexOf('function resZeigen(offen)') >= 0 && os.indexOf('resEl.hidden = !offen;') >= 0 && os.indexOf("resToggle.setAttribute('aria-expanded'") >= 0 && os.indexOf("tx('osAufklappen', { n: resAnzahl })") >= 0 && os.indexOf('resZeigen(false);') >= 0 && (os.match(/resZeigen\(true\);/g) || []).length >= 2 && os.indexOf("resToggle.addEventListener('click', function () { resZeigen(true); })") >= 0 && h.indexOf('id="osResToggle"') >= 0 && h.indexOf('aria-controls="osRes"') >= 0 && h.indexOf('aria-expanded="true"') >= 0 && c.indexOf('#osResToggle[hidden] { display: none; }') >= 0; })());
ok('ort-suche-desktop.html (Desktop-Ansicht der Ort-Suche, frueher die Testseite ort-suche-vorschau.html): eigenes CSS/JS, indexierbar (kein noindex mehr), eigene CSP mit Open-Meteo + Kachel-Hosts, Counter/Theme/Framebust wie alle Seiten, dazu Navi + Fuss (navi.css/fuss.css/texte-de/polylingo/navi.js), sw-register + share.js und manifest; Layout-Bausteine Trefferkarten, Karte volle Breite, Ortsprofil + Zeit & Licht, Aktionsleiste; verlinkt aus index.html (Navi + Hub-Karte) und aus der Smartphone-Ansicht, beide Richtungen; im sw.js-Precache; Sonnenzeiten lokal (NOAA-Hoehe + Bisektion), Zone/Differenz ueber Intl, Wetter ueber js/wetter.js (Anbieterwahl nach Land)', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche-desktop.html'), 'utf8'); const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche-desktop.css'), 'utf8'); const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-desktop.js'), 'utf8'); const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'); const idx = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); const mob = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); return h.indexOf('<meta name="robots" content="noindex">') < 0 && h.indexOf('<link rel="stylesheet" href="css/ort-suche-desktop.css">') >= 0 && h.indexOf('<script src="js/ort-suche-desktop.js" defer></script>') >= 0 && ['css/navi.css', 'css/fuss.css', 'js/navi.js', 'js/texte-de.js', 'js/polylingo.js', 'js/counter.js', 'js/sw-register.js', 'js/share.js', 'js/theme.js', 'js/framebust.js', 'manifest.webmanifest'].every(x => h.indexOf(x) >= 0) && h.indexOf('<navi></navi>') >= 0 && h.indexOf('<fuss></fuss>') >= 0 && h.indexOf('<title>Ort-Suche – Desktop-Ansicht') >= 0 && h.indexOf('>Desktop</span>') >= 0 && h.indexOf('Vorschau') < 0 && h.indexOf('href="ort-suche.html"') >= 0 && mob.indexOf('href="ort-suche-desktop.html"') >= 0 && idx.indexOf('href="ort-suche-desktop.html"') >= 0 && idx.indexOf('Ort-Suche (Desktop)') >= 0 && idx.indexOf('Ort-Suche (Smartphone)') >= 0 && h.indexOf("connect-src 'self' https://api.open-meteo.com https://api.weather.gov https://xmlweather.vedur.is https://api.brightsky.dev https://dataset.api.hub.geosphere.at https://api.weather.gc.ca https://www.jma.go.jp https://api.ipma.pt https://openaccess.pf.api.met.ie;") >= 0 && h.indexOf('js/wetter.js') >= 0 && ['id="ovKarte"', 'id="ovProfil"', 'id="ovSonne"', 'id="ovWetter"', 'id="ovAuf"'].every(x => h.indexOf(x) >= 0) && sw.indexOf("'ort-suche-desktop.html', 'js/ort-suche-desktop.js', 'css/ort-suche-desktop.css'") >= 0 && fs.existsSync(path.join(__dirname, '..', 'ort-suche-vorschau.html')) === false && c.indexOf('--ov-radius:') >= 0 && c.indexOf('@media print {') >= 0 && c.indexOf('.leaflet-tile-pane { filter: brightness(') >= 0 && j.indexOf('function sonnenHoehe(lat, lon, ms)') >= 0 && j.indexOf('function uebergaenge(lat, lon, von, bis, ziel, steigend)') >= 0 && j.indexOf('window.Wetter.jetzt(r.lat, r.lon, r.cc)') >= 0 && j.indexOf('esc(j.quelle') >= 0 && j.indexOf('function offsetMin(tz, ms)') >= 0 && j.indexOf('function zoneName(tz, ms)') >= 0 && j.indexOf("ort-db.php?q=' + encodeURIComponent(q)") >= 0; })());
  ok('ort-suche-desktop.html: ein Klick auf eine Trefferkarte beendet die Auswahl – detailZeigen() ruft listeZeigen(false), die ganze Liste verschwindet (nicht nur das Detail daneben), und der Pfeil #ovAuf (ausserhalb der Liste, damit er im zugeklappten Zustand sichtbar bleibt) holt sie mit «▸ Trefferliste einblenden (n)» zurueck; Loeschen und neue Suche setzen state.treffer zurueck und verstecken den Pfeil, sw.js CACHE v57', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche-desktop.html'), 'utf8'); const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-desktop.js'), 'utf8'); const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche-desktop.css'), 'utf8'); const det = j.indexOf('function detailZeigen(r) {'); const detBody = det >= 0 ? j.slice(det, det + 200) : ''; return det > 0 && h.indexOf('id="ovAuf"') >= 0 && h.indexOf('aria-controls="ovListe"') >= 0 && h.indexOf('id="ovAuf"') > h.indexOf('id="ovListe"') && j.indexOf('function listeZeigen(offen)') >= 0 && j.indexOf('listeEl.hidden = !offen;') >= 0 && detBody.indexOf('listeZeigen(false);') >= 0 && j.indexOf('aufEl.hidden = offen || n < 1;') >= 0 && j.indexOf("tx('osAufklappen', { n: n })") >= 0 && j.indexOf('state.listeOffen = offen;') >= 0 && j.indexOf('if (aufEl) { aufEl.addEventListener(') >= 0 && (j.match(/listeEl\.hidden/g) || []).length === 1 && (j.match(/listZeigen/g) || []).length === 0 && c.indexOf('.ov-auf {') >= 0 && fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').indexOf("var CACHE = 'notfallblatt-v57';") >= 0; })());
  ok('sw.js: jeder Precache-Pfad zeigt auf eine echte Datei – frueher standen js/i18n.js und js/texte-en.js in CORE, die es beide nicht gab (zwei 404 pro Installation); js/texte-en.js existiert inzwischen (Uebersetzung der Ort-Suche), js/i18n.js bleibt draussen, sw.js CACHE v57', (function () { const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'); const liste = sw.match(/var CORE = \[([\s\S]*?)\]\.map/)[1]; const pfade = Array.from(liste.matchAll(/'([^']*)'/g)).map(m => m[1]).filter(p => p && p.slice(-1) !== '/'); const fehlt = pfade.filter(p => { try { return !fs.statSync(path.join(__dirname, '..', p)).isFile(); } catch (e) { return true; } }); return pfade.length >= 100 && fehlt.length === 0 && sw.indexOf("'js/i18n.js'") < 0 && sw.indexOf("'js/texte-en.js'") >= 0 && sw.indexOf("'js/texte-de.js'") >= 0 && sw.indexOf("var CACHE = 'notfallblatt-v57';") >= 0 && sw.indexOf("'js/konv-texte-en.js'") >= 0; })());
  ok('Freundliche Adressen ohne .html: .htaccess leitet /ort-suche und /ort-suche-desktop per RedirectMatch 301 auf die echte Datei um (nur die exakte Adresse, /ort-suche.html bleibt unberuehrt) und schickt den alten Namen /ort-suche-vorschau(.html) auf die Desktop-Seite; nginx-url-regeln.md enthaelt dieselben location-Direktiven fuer Plesk – noetig, weil nginx fehlende Dateien selbst mit seiner 404 beantwortet und Apache dann gar nicht fragt', (function () { const h = fs.readFileSync(path.join(__dirname, '..', '.htaccess'), 'utf8'); const d = fs.readFileSync(path.join(__dirname, '..', 'nginx-url-regeln.md'), 'utf8'); return h.indexOf('RedirectMatch 301 ^/ort-suche/?$ /ort-suche.html') >= 0 && h.indexOf('RedirectMatch 301 ^/ort-suche-desktop/?$ /ort-suche-desktop.html') >= 0 && h.indexOf('RedirectMatch 301 ^/ort-suche-vorschau(\\.html)?/?$ /ort-suche-desktop.html') >= 0 && d.indexOf('location = /ort-suche ') >= 0 && d.indexOf('location = /ort-suche-desktop ') >= 0 && d.indexOf('return 301 https://$host/ort-suche.html;') >= 0 && d.indexOf('return 301 https://$host/ort-suche-desktop.html;') >= 0 && d.indexOf('location = /ort-suche-vorschau.html { return 301 https://$host/ort-suche-desktop.html; }') >= 0 && d.indexOf('Zusätzliche nginx-Direktiven') >= 0 && d.indexOf('gibtsnicht-xyz') >= 0; })());
  ok('Ort-Suche-Desktop: Ortsprofil mit Textlabels statt Emoji – «Koordinaten», «Land», «Höhe», «Einwohner», «PLZ», «Typ», «IATA» als <b class="ov-lbl"> wie die Label-Spalte der echten Seite (showDetail), damit man nichts deuten muss und die Darstellung nicht je nach Betriebssystem wechselt; die Sonnenzeilen behalten ihre Symbole, weil dort der Text selbst schon alles sagt', (function () { const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-desktop.js'), 'utf8'); const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche-desktop.css'), 'utf8'); const anfang = j.indexOf('function profilZeichnen(r) {'); const block = anfang >= 0 ? j.slice(anfang, j.indexOf('function featText(', anfang)) : ''; const symbole = ['📍', '⛰', '👥', '🗺', '✉', '🏷', '✈']; return anfang > 0 && j.indexOf('function wertZeile(label, wert)') >= 0 && j.indexOf('<b class="ov-lbl">') >= 0 && symbole.every(sym => block.indexOf(sym) < 0) && ['osKoordinaten', 'osLand', 'osHoehe', 'osEinwohner', 'osPlz', 'osTyp', 'osIata'].every(k => block.indexOf("wertZeile(esc(tx('" + k + "'))") >= 0) && block.indexOf("wertZeile(esc(tx('osIata')), esc(tx('osNaechsterFlughafen', { code: r.iataNear,") >= 0 && c.indexOf('#ovProfil li { grid-template-columns: 6.4em 1fr; }') >= 0 && c.indexOf('.ov-daten .ov-lbl {') >= 0 && j.indexOf("zeile('🌅'") >= 0; })());
  ok('js/sonnenstand.js (ausgefuehrt, nicht nurgetippt): Sonnenhoehe und Ortsstunde ohne Intl-Formatierung - Leadville (39.25082,-106.29252) ist am 18.12. um 12:00 MST TAG (Hoehe ueber -0.833 Grad) und um 18:00 sowie 20:00 MST NACHT; die Ortsstunde kommt als Zahl (12.0 / 18.0 / 20.0) und ist auch bei unbekannter Zeitzone keine NaN - genau daran hing die Illustration auf ort-suche.html: Intl liefert fuer de-CH mit hour:"numeric" den String "06 Uhr", +"06 Uhr" ist NaN und NaN >= 6 ist false, also IMMER Nacht; drawIllu fragt jetzt Sonnenstand.tag/stunde, und die 6..19-Uhr-Regel ist weg', (function () { const js = fs.readFileSync(path.join(__dirname, '..', 'js', 'sonnenstand.js'), 'utf8'); const S = new Function('var window = {}; var self = window;\n' + js + '\nreturn window.Sonnenstand;')(); const lat = 39.25082, lon = -106.29252; const mittag = Date.UTC(2026, 11, 18, 19, 0), abend = Date.UTC(2026, 11, 18, 1, 0), nacht = Date.UTC(2026, 11, 18, 3, 0); const page = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const html = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'); return S && typeof S.hoehe === 'function' && typeof S.stunde === 'function' && typeof S.tag === 'function' && S.SCHWELLE === -0.833 && S.hoehe(lat, lon, mittag) > 0 && S.tag(lat, lon, mittag) === true && S.hoehe(lat, lon, abend) < 0 && S.tag(lat, lon, abend) === false && S.hoehe(lat, lon, nacht) < 0 && S.tag(lat, lon, nacht) === false && Math.abs(S.stunde('America/Denver', mittag) - 12) < 1e-9 && Math.abs(S.stunde('America/Denver', nacht) - 20) < 1e-9 && Math.abs(S.stunde('Europe/Zurich', mittag) - 20) < 1e-9 && isFinite(S.stunde('Gibt/EsNicht', mittag)) && !isNaN(S.stunde('Gibt/EsNicht', mittag)) && page.indexOf('Sonnenstand.tag(lat, lon, jetzt)') >= 0 && page.indexOf('Sonnenstand.stunde(tz, jetzt)') >= 0 && page.indexOf("hour: 'numeric'") < 0 && html.indexOf('<script src="js/sonnenstand.js" defer></script>') >= 0 && html.indexOf('js/sonnenstand.js') < html.indexOf('js/ort-suche-page.js') && sw.indexOf("'js/sonnenstand.js'") >= 0; })());
ok('spinner als eigenes Modul: css/spinner.css (.spinner + @keyframes spinner-dreh + prefers-reduced-motion + .visually-hidden) und js/spinner.js (Spinner.show/hide, role=status); ort-suche nutzt es (setLoading -> Spinner.show/hide, Button disabled), beide Dateien im sw.js-Precache', (function () { const c = fs.readFileSync(path.join(__dirname, '..', 'css', 'spinner.css'), 'utf8'); const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'spinner.js'), 'utf8'); const p = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'); return c.indexOf('.spinner') >= 0 && c.indexOf('@keyframes spinner-dreh') >= 0 && c.indexOf('prefers-reduced-motion') >= 0 && j.indexOf('root.Spinner = Spinner') >= 0 && j.indexOf('Spinner.show') >= 0 && p.indexOf('Spinner.show(b.parentNode') >= 0 && p.indexOf('Spinner.hide(b.parentNode)') >= 0 && h.indexOf('css/spinner.css') >= 0 && h.indexOf('js/spinner.js') >= 0 && h.indexOf('id="osSpin"') < 0 && sw.indexOf("'css/spinner.css', 'js/spinner.js'") >= 0; })());
ok('tools/import-plz.php + import-plz.lib.php: einheitlicher PLZ-Import pro Land (gb/ch/at/fr/es/be/nl, Config-Tabelle $LAENDER erweiterbar, --holen/--file, ZIP multi-CSV + Resume, CSV/JSON, Header-Mapping, Bulk-Upsert mit COALESCE, DISABLE KEYS, Selbst-Umzug), Lib + Entry in CI lintet', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-plz.php'), 'utf8'); const l = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-plz.lib.php'), 'utf8'); const pf = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8'); const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return f.indexOf("const SKRIPT_VERSION = '2026-12-17.17'") >= 0 && f.indexOf("'gb' => [") >= 0 && f.indexOf("'nl' => [") >= 0 && f.indexOf('--land gb|ch|at|fr|es|be|nl|ie|all') >= 0 && l.indexOf('function plz_zugang') >= 0 && l.indexOf('function plz_insert_batch') >= 0 && l.indexOf('function plz_self_move') >= 0 && l.indexOf('function plz_unzip_csvs') >= 0 && pf.indexOf("['tools/import-plz.php', 'SKRIPT_VERSION', '2026-12-17.17']") >= 0 && pf.indexOf("['tools/import-plz.lib.php', '', '2026-12-17.14']") >= 0 && ci.indexOf('php -l tools/import-plz.php') >= 0 && ci.indexOf('php -l tools/import-plz.lib.php') >= 0; })());
ok('tools/plz-aufraeumen.php: PLZ-Cleanup (Trockenlauf default, --schreiben loescht, Regeln pro Land: AE komplett, FR/GF/GP/MQ/RE nur 5-stellig, CLI-only, Schreib-User via plz_zugang, Versionsstempel + Soll-Eintrag + CI lintet)', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'plz-aufraeumen.php'), 'utf8'); const pf = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8'); const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return ["if (PHP_SAPI !== 'cli')", '--schreiben', "const SKRIPT_VERSION = '2026-12-18.1'", 'DELETE FROM plz WHERE', 'plz_zugang'].every(x => f.indexOf(x) >= 0) && pf.indexOf("['tools/plz-aufraeumen.php', 'SKRIPT_VERSION', '2026-12-18.1']") >= 0 && ci.indexOf('php -l tools/plz-aufraeumen.php') >= 0; })());
ok('tools/pruef-plz-coords.php: PLZ-Koordinaten gegen bessere Quelle pruefen (naechste PPL-Siedlung aus orte per Bounding-Box, --live Nominatim-Reverse mit 1 req/s), ab --schwelle km Abweichung melden, --schreiben korrigiert auf Siedlungs-Koords; Soll-Eintrag + CI lintet', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-plz-coords.php'), 'utf8'); const pf = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8'); const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return ["if (PHP_SAPI !== 'cli')", '--schwelle', '--schreiben', '--live', 'nominatim.openstreetmap.org/reverse', 'usleep(1100000)', 'UPDATE plz SET lat = ?, lon = ? WHERE plz = ? AND cc = ?', "const SKRIPT_VERSION = '2026-12-17.1'"].every(x => f.indexOf(x) >= 0) && pf.indexOf("['tools/pruef-plz-coords.php', 'SKRIPT_VERSION', '2026-12-17.1']") >= 0 && ci.indexOf('php -l tools/pruef-plz-coords.php') >= 0; })());
ok('tools/import-postal-eu.php: FR/ES/BE/NL-PLZ-Nachzug (--land fr|es|be|nl, FR per --holen von La Poste Hexasmal, sonst --file CSV/JSON, Semikolon-Kopfzeilen, Spalten code_postal/commune/departement..., Upsert mit COALESCE, Selbst-Umzug, Soll-Eintrag + CI lintet)', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-postal-eu.php'), 'utf8'); const pf = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8'); const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return ["--land fr|es|be|nl", 'FR_URL', 'code_postal', 'commune', 'departement', 'ON DUPLICATE KEY UPDATE', "const SKRIPT_VERSION = '2026-12-17.1'", "substr_count($tmp, ';') > substr_count($tmp, ',')"].every(x => f.indexOf(x) >= 0) && pf.indexOf("['tools/import-postal-eu.php', 'SKRIPT_VERSION', '2026-12-17.1']") >= 0 && ci.indexOf('php -l tools/import-postal-eu.php') >= 0; })());
ok('tools/import-postal-ch.php: CH/AT-PLZ-Nachzug (CLI-only, --land ch|at, CH per --holen von post.ch-Mirror mit #-Kommentarzeilen + country_code-Filter, AT per --file, Spalten per Kopfzeile, DELETE nur cc, INSERT IGNORE paketweise, Selbst-Umzug nach private/, Versionsstempel + Soll-Eintrag, CI lintet)', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-postal-ch.php'), 'utf8'); const pf = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8'); const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return ["if (PHP_SAPI !== 'cli')", "--land ch|at", "substr(ltrim($line), 0, 1) === '#'", "$rowCc !== $cc", "ON DUPLICATE KEY UPDATE name=VALUES(name)", "lat=COALESCE(plz.lat, VALUES(lat))", 'ON DUPLICATE KEY UPDATE', 'KEY idx_cc_latlon (cc, lat, lon)', "const SKRIPT_VERSION = '2026-12-17.5'", 'CH_URL', "preg_match('/\\.json$/i', $file)", "isset($j['features'])", "kein Array von Objekten", "basename(__DIR__) === 'private' ? __DIR__ : __DIR__ . '/../../private'"].every(x => f.indexOf(x) >= 0) && pf.indexOf("['tools/import-postal-ch.php', 'SKRIPT_VERSION', '2026-12-17.5']") >= 0 && ci.indexOf('php -l tools/import-postal-ch.php') >= 0; })());
ok('ort-db.php: ortDbPlzNear mit Bounding-Box-Praefpog (Index idx_cc_latlon auf (cc,lat,lon)) statt Vollscann der plz-Tabelle; Import-Tools legen den Index an bzw. ziehen ihn per ALTER nach', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); const ip = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-postal.php'), 'utf8'); const ig = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-postal-gb.php'), 'utf8'); return f.indexOf('AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?') >= 0 && f.indexOf('$dLon = 0.6 / max(0.01, cos(deg2rad($lat)));') >= 0 && ip.indexOf('KEY idx_cc_latlon (cc, lat, lon)') >= 0 && ip.indexOf('ALTER TABLE plz ADD KEY idx_cc_latlon') >= 0 && ig.indexOf('KEY idx_cc_latlon (cc, lat, lon)') >= 0; })());
ok('ort-db.php: Namenssuche (q=) und Reverse (lat/lon) liefern die naechste PLZ aus der Tabelle plz nach (ortDbPlzNear, nur wenn die Tabelle existiert, max 60 km), iata landet nur im JSON wenn die Zelle einen Code enthaelt', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); return ['function ortDbPlzNear(PDO $pdo, float $lat, float $lon, string $cc): ?string', "TABLE_NAME = 'plz'", 'ORDER BY distKm ASC LIMIT 1', "$plz = ortDbPlzNear($pdo, (float) $r['lat'], (float) $r['lon'], (string) $r['cc']);", "if ($plz !== null) { $e['plz'] = $plz; }", "$e['iata'] = (string) $r['iata'];", "if ($plz !== null) { $out['plz'] = $plz; }"].every(x => f.indexOf(x) >= 0); })());
  ok('ort-suche-page.js + ort-suche.html: Standard-Fallback OpenTopoMap (tile.opentopomap.org in CSP), OSM als Alternativ-Layer im Layer-Control; regionale Layer CH/US/AT/JP haben Vorrang', (function () { const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); return j.indexOf("https://tile.opentopomap.org/{z}/{x}/{y}.png") >= 0 && j.indexOf("bases['OpenTopoMap']") >= 0 && j.indexOf('L.control.layers(bases') >= 0 && h.indexOf('https://tile.opentopomap.org') >= 0; })());
  ok('ort-suche-page.js + ort-suche.html: AT -> basemap.at, JP -> GSI, US -> USGS (alles keyfrei), CH -> swisstopo, sonst OSM; alle Tile-Hosts in CSP img-src', (function () { const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); return j.indexOf('function usImBbox(lat, lon)') >= 0 && j.indexOf('function atImBbox(lat, lon)') >= 0 && j.indexOf('https://maps.wien.gv.at/basemap/bmapgrau/normal/google3857/{z}/{y}/{x}.png') >= 0 && j.indexOf('function jpImBbox(lat, lon)') >= 0 && j.indexOf('https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png') >= 0 && h.indexOf('https://maps.wien.gv.at') >= 0 && h.indexOf('https://cyberjapandata.gsi.go.jp') >= 0 && h.indexOf('https://basemap.nationalmap.gov') >= 0; })());
  ok('ort-suche-page.js + ort-suche.html: Swisstopo-WMTS-Layer fuer Ziele in der Schweiz (BBOX 45.8-47.9 / 5.9-10.5), sonst OSM; wmts.geo.admin.ch in CSP img-src', (function () { const j = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); const h = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8'); return j.indexOf('function chImBbox(lat, lon)') >= 0 && j.indexOf('https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg') >= 0 && j.indexOf('if (baseLayer) { map.removeLayer(baseLayer); }') >= 0 && h.indexOf('img-src \'self\' data: https://tile.openstreetmap.org https://wmts.geo.admin.ch https://basemap.nationalmap.gov https://maps.wien.gv.at https://cyberjapandata.gsi.go.jp https://tile.opentopomap.org;') >= 0; })());
  ok('ort-suche-page.js: Alternativnamen werden auf der Seite nicht mehr angezeigt (kein altKurz, kein "auch:", keine Alternativnamen-Zeile im Detail); plz/iata werden bedingt angezeigt', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8'); return f.indexOf('altKurz') < 0 && f.indexOf('Alternativnamen') < 0 && f.indexOf('auch:') < 0 && f.indexOf("(r.plz ? esc(r.plz)") >= 0 && f.indexOf("(r.iata ? ' · ' + esc(tx('osIata'))") >= 0; })());

  // --- Ort-Suche in sechs Sprachen (de/fr/it/es/pt/en) ---
  ok('Ort-Suche-Uebersetzung: derselbe os*-Schluesselsatz in de/en/fr/it/es/pt (111 Keys mit Wettercodes osWmo<code>, Sonnenzeilen, Feat-Typen) und je Key dieselben {platzhalter} – sonst bliebe ein Text in einer Sprache deutsch oder ein eingesetzter Wert (km, Grad, Zahl) fiele weg', (function () {
    const rdL = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const lade = lang => { const w = {}; new Function('window', rdL('js/texte-' + lang + '.js'))(w); return w.NOTFALL_TEXTE[lang].texte; };
    const ph = s => (String(s).match(/\{[a-zA-Z]+\}/g) || []).sort().join(',');
    const de = lade('de');
    const osKeys = Object.keys(de).filter(k => k.indexOf('os') === 0).sort();
    if (osKeys.length < 110) { console.log('    nur ' + osKeys.length + ' os-Keys in de'); return false; }
    const sprachen = ['en', 'fr', 'it', 'es', 'pt'];
    let gut = true;
    for (const lang of sprachen) {
      const d = lade(lang);
      const fehlt = osKeys.filter(k => d[k] === undefined);
      if (fehlt.length) { console.log('    ' + lang + ' fehlt: ' + fehlt.join(', ')); gut = false; }
      const anders = osKeys.filter(k => d[k] !== undefined && ph(de[k]) !== ph(d[k]));
      if (anders.length) { console.log('    ' + lang + ' andere Platzhalter: ' + anders.join(', ')); gut = false; }
    }
    return gut
      && ['osAufklappen', 'osTreffer', 'osNaechsterFlughafen', 'osVonHierErg', 'osMeterUeberMeer', 'osJetztTag', 'osZeitVoraus', 'osLinkKopiert', 'osGoldeneStunde'].every(k => ph(de[k]).length > 0)
      && osKeys.filter(k => k.indexOf('osWmo') === 0).length >= 27
      && lade('en').osWmo0 === 'clear' && lade('fr').osTag.indexOf('Jour') >= 0
      && lade('en').osAufklappen.indexOf('{n}') >= 0;
  })());
  ok('Ort-Suche-Seiten mehrsprachig: <html data-lang-en data-i18n-title="osTitel…"> in beiden Fassungen, h1/Tipp/Platzhalter/Suchen/Loeschen/Hinweis/Von-hier/Favorit/Ortsprofil/Zeit-und-Licht/zentrieren/Drucken/Fusszeile haengen an data-i18n, -html, -ph, -aria oder -title; jede Seite laedt js/texte-de.js, js/polylingo.js und js/navi.js, und jeder verwendete Key steht in js/texte-de.js (sonst zeigt die Seite den Schluessel)', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const w = {}; new Function('window', rdS('js/texte-de.js'))(w);
    const de = w.NOTFALL_TEXTE.de.texte;
    return ['ort-suche.html', 'ort-suche-desktop.html'].every(f => {
      const h = rdS(f);
      const keys = [];
      for (const attr of ['data-i18n', 'data-i18n-html', 'data-i18n-ph', 'data-i18n-aria', 'data-i18n-title']) {
        const re = new RegExp(attr + '="([A-Za-z0-9_]+)"', 'g');
        let m;
        while ((m = re.exec(h)) !== null) { keys.push(m[1]); }
      }
      const ohneKey = keys.filter(k => de[k] === undefined);
      if (ohneKey.length) { console.log('    ' + f + ' ohne de-Key: ' + ohneKey.join(', ')); }
      return keys.length >= 10 && ohneKey.length === 0
        && h.indexOf('data-lang-en') >= 0 && h.indexOf('data-i18n-title="osTitel') >= 0
        && h.indexOf('js/texte-de.js') >= 0 && h.indexOf('js/polylingo.js') >= 0 && h.indexOf('js/navi.js') >= 0
        && h.indexOf('<navi></navi>') >= 0;
    });
  })());
  ok('Ort-Suche-JS uebersetzt: tx(k, vars) in beiden Dateien (Muster von js/sonne-mond.js, faellt ohne Polylingo auf Deutsch zurueck), deutlich mehr als 20 tx-Aufrufe, keine festen deutschen Texte mehr in den Meldungen (Suche laeuft, naechster Flughafen, Treffer, Zeitzone unbekannt, Karte laedt), WETTER_CODES/WMO halten nur noch die Symbole und holen den Text ueber osWmo<code>, Uhrzeit/Datum ueber sprachLocale(), und ein spracheGeaendert-Listener beschriftet Chips, Zaehler, Profil und Sonne fuer den offenen Ort neu', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const fest = ['Suche läuft …', 'nächster Flughafen', 'keine Treffer', 'Zeitzone unbekannt', 'Karte lädt', 'Verlauf löschen', 'Favorit entfernen', "'▸ Trefferliste einblenden (' +"];
    return ['js/ort-suche-page.js', 'js/ort-suche-desktop.js'].every(f => {
      const j = rdS(f);
      const alt = fest.filter(x => j.indexOf(x) >= 0);
      if (alt.length) { console.log('    ' + f + ' noch fest: ' + alt.join(', ')); }
      return j.indexOf('function tx(k, vars)') >= 0 && j.indexOf('Polylingo.t(k)') >= 0
        && j.indexOf('function sprachLocale()') >= 0
        && (j.match(/tx\('/g) || []).length >= 20
        && j.indexOf("document.addEventListener('spracheGeaendert'") >= 0
        && alt.length === 0;
    })
      && rdS('js/ort-suche-page.js').indexOf("tx('osWmo' + code)") >= 0
      && rdS('js/ort-suche-desktop.js').indexOf("tx('osWmo' + j.code)") >= 0
      && rdS('js/ort-suche-desktop.js').indexOf("tx('osTreffer', { n: list.length })") >= 0
      && rdS('js/ort-suche-page.js').indexOf("tx('osMeterUeberMeer', { m: dem })") >= 0;
  })());
  ok('Sprachschalter auf Seiten ohne eigenes Menue: js/navi.js baut .navi-sprache mit <select id="spracheSelect"> (Deutsch, Francais, Italiano, Espanol, Portugues, English nur wenn <html data-lang-en>) vor die Schriftgroessen-Knoepfe und ruft Polylingo.setzeSprache; js/polylingo.js fuehrt en in SPRACHEN und laedt js/texte-<lang>.js bei Bedarf nach (nur texte-de.js steht statisch im HTML)', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const navi = rdS('js/navi.js');
    const poly = rdS('js/polylingo.js');
    return navi.indexOf("var NAVI_LANGS = ['de', 'fr', 'it', 'es', 'pt', 'en'];") >= 0
      && navi.indexOf("spracheAuswahl.id = 'spracheSelect';") >= 0
      && navi.indexOf("if (document.documentElement.hasAttribute('data-lang-en')) { sprachNamen.push(['en', 'English']); }") >= 0
      && navi.indexOf('Polylingo.setzeSprache(neu)') >= 0
      && navi.indexOf('inner.appendChild(spracheGruppe);') >= 0
      && navi.indexOf('inner.appendChild(schrift);') > navi.indexOf('inner.appendChild(spracheGruppe);')
      && poly.indexOf("const SPRACHEN = ['de', 'fr', 'it', 'es', 'pt', 'en'];") >= 0
      && poly.indexOf("sc.src = 'js/texte-' + lang + '.js';") >= 0
      && poly.indexOf("data-i18n-aria") >= 0 && poly.indexOf("data-i18n-ph") >= 0
      && rdS('js/texte-en.js').indexOf('window.NOTFALL_TEXTE.en') >= 0;
  })());

  // --- Sprachen: alle Seiten in allen sechs Sprachen, Sprachschalter ueberall ---
  const SPR6 = ['de', 'fr', 'it', 'es', 'pt', 'en'];
  const lies6 = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const dict6 = {};
  SPR6.forEach(l => { const w = {}; new Function('window', lies6('js/texte-' + l + '.js'))(w); dict6[l] = w.NOTFALL_TEXTE[l].texte; });
  const konv6 = {};
  SPR6.filter(l => l !== 'de').forEach(l => { const w = {}; new Function('window', lies6('js/konv-texte-' + l + '.js'))(w); konv6[l] = w.TEXTE[l]; });
  const koordTexteDe = (function () {
    const z = lies6('js/koordinaten.js').split('\n');
    let ende = 1;
    for (let i = 1; i < z.length; i++) { if (/^\};$/.test(z[i])) { ende = i; break; } }
    return new Function('return ' + z.slice(1, ende).join('\n').replace(/^var TEXTE = /, '') + '\n}')();
  })();
  konv6.de = koordTexteDe.de;
  const ds6 = (function () {
    const z = lies6('js/datenschutz.js').split('\n');
    let ende = 1;
    for (let i = 1; i < z.length; i++) { if (/^\};$/.test(z[i])) { ende = i; break; } }
    return new Function('return ' + z.slice(1, ende).join('\n').replace(/^var TEXTE = /, '') + '\n}')();
  })();
  const seitenDict = { 'koordinaten/index.html': konv6, 'koordinaten/datenschutz.html': ds6 };
  const naviSchluessel = (function () {
    const j = lies6('js/navi.js'); const k = new Set();
    for (const m of j.matchAll(/key:\s*'([a-zA-Z0-9_]+)'/g)) k.add(m[1]);
    for (const m of j.matchAll(/desc:\s*'([a-zA-Z0-9_]+)'/g)) k.add(m[1]);
    for (const m of j.matchAll(/\bt\('(navi[A-Za-z0-9_]+)'\)/g)) k.add(m[1]);
    return k;
  })();
  function seitenSchluessel(datei) {
    const c = lies6(datei); const k = new Set();
    for (const a of ['data-i18n', 'data-i18n-html', 'data-i18n-ph', 'data-i18n-aria', 'data-i18n-title', 'data-i18n-alt'])
      for (const m of c.matchAll(new RegExp(a + '="([A-Za-z0-9_]+)"', 'g'))) k.add(m[1]);
    for (const m of c.matchAll(/src="([^"]*\.js)"/g)) {
      const dateiJs = m[1].replace(/^\.\.\//, '');
      if (!fs.existsSync(path.join(__dirname, '..', dateiJs))) continue;
      if (/leaflet|navi\.js|polylingo|theme\.js|counter\.js|sw-register|share\.js|print-css|framebust/.test(dateiJs)) continue;
      for (const mm of lies6(dateiJs).matchAll(/\b(?:tx|t)\(\s*'([A-Za-z][A-Za-z0-9_]{2,})'/g)) k.add(mm[1]);
    }
    if (/navi\.js/.test(c)) for (const nk of naviSchluessel) k.add(nk);
    k.delete('osWmo');
    return k;
  }
  const alleSeiten = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html')).sort()
    .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html')).map(f => 'koordinaten/' + f));
  ok('Sprachabdeckung: alle 33 Seiten haben in allen sechs Sprachen (de/fr/it/es/pt/en) jeden benoetigten Text – 31 Seiten ueber js/texte-<lang>.js, die zwei koordinaten-Seiten ueber js/konv-texte-<lang>.js (de inline in js/koordinaten.js); geprueft werden data-i18n/data-i18n-html/-ph/-aria/-title/-alt, die tx()/t()-Aufrufe der eingebundenen Seiten-Skripte und die navi-Schluessel', (function () {
    return alleSeiten.length === 33 && alleSeiten.every(f => {
      const k = [...seitenSchluessel(f)];
      if (seitenDict[f]) {
        const d = seitenDict[f];
        const eigene = k.filter(x => dict6.de[x] === undefined);
        const fehlt = SPR6.filter(l => eigene.some(x => d[l][x] === undefined));
        if (fehlt.length) {
          const beispiele = eigene.filter(x => d[fehlt[0]][x] === undefined).slice(0, 8);
          console.log('    ' + f + ' fehlt in ' + fehlt.join(',') + ': ' + beispiele.join(', '));
        }
        return fehlt.length === 0;
      }
      const fehlt = SPR6.filter(l => k.some(x => dict6[l][x] === undefined));
      if (fehlt.length) {
        const beispiele = k.filter(x => dict6[fehlt[0]][x] === undefined).slice(0, 8);
        console.log('    ' + f + ' fehlt in ' + fehlt.join(',') + ': ' + beispiele.join(', '));
      }
      return fehlt.length === 0;
    });
  })());
  ok('Sprachschalter ueberall: die 20 Seiten mit eigenem Menue und das Impressum bieten im <select id="spracheSelect"> alle sechs Sprachen an (auch English), die zwei Ort-Suche-Seiten bauen das Menue ueber js/navi.js aus <html data-lang-en> (zusaetzlich data-i18n-title auf <html>), die acht Fehlerseiten haben einen eigenen Schalter inkl. js/texte-de.js + js/polylingo.js und die zwei koordinaten-Seiten sechs <option> im <select id="sprache">', (function () {
    const mitSelect = alleSeiten.filter(f => lies6(f).indexOf('id="spracheSelect"') >= 0);
    const selectOk = mitSelect.every(f => SPR6.every(l => lies6(f).indexOf('<option value="' + l + '"') >= 0));
    const naviSeiten = ['ort-suche.html', 'ort-suche-desktop.html'];
    const naviOk = naviSeiten.every(f => { const c = lies6(f); return c.indexOf('data-lang-en') >= 0 && c.indexOf('js/navi.js') >= 0 && c.indexOf('js/polylingo.js') >= 0; });
    const konvOk = ['koordinaten/index.html', 'koordinaten/datenschutz.html'].every(f => {
      const c = lies6(f); const m = c.match(/<select id="sprache"[\s\S]*?<\/select>/);
      return !!m && SPR6.every(l => m[0].indexOf('<option value="' + l + '"') >= 0);
    });
    return mitSelect.length === 29 && selectOk && naviOk && konvOk;
  })());
  ok('Fehlerseiten uebersetzen: alle acht 400/401/402/403/404/408/500/503.html haben <html data-i18n-title="fehler<code>Doc">, data-i18n auf Titel/Text/Rueckweg, data-i18n-alt fuer Pepe/Reiterin, den Sprachschalter mit English sowie js/texte-de.js + js/polylingo.js (defer); die 27 Schluessel (fehler<code>Doc/Titel/Text fuer acht Codes, fehlerZurueck/-Pepe/-Reiterin) stehen in allen sechs Dicts', (function () {
    const codes = ['400', '401', '402', '403', '404', '408', '500', '503'];
    const schluessel = [];
    codes.forEach(c => { ['Doc', 'Titel', 'Text'].forEach(t => schluessel.push('fehler' + c + t)); });
    schluessel.push('fehlerZurueck', 'fehlerPepe', 'fehlerReiterin');
    const seitenOk = codes.every(c => {
      const x = lies6(c + '.html');
      return x.indexOf('data-i18n-title="fehler' + c + 'Doc"') >= 0
        && x.indexOf('data-i18n="fehler' + c + 'Titel"') >= 0
        && x.indexOf('data-i18n="fehler' + c + 'Text"') >= 0
        && x.indexOf('data-i18n="fehlerZurueck"') >= 0
        && x.indexOf('data-i18n-alt="fehlerPepe"') >= 0
        && x.indexOf('<option value="en">English</option>') >= 0
        && x.indexOf('<script src="js/texte-de.js" defer></script>') >= 0
        && x.indexOf('<script src="js/polylingo.js" defer></script>') >= 0;
    });
    const dictOk = SPR6.every(l => schluessel.every(k => dict6[l][k] !== undefined));
    return seitenOk && dictOk && schluessel.length === 27;
  })());
  ok('impressum.html uebersetzt: <html data-i18n-title="impTitel">, Sprachschalter mit English im Kopf (neben dem Uebersicht-Knopf), data-i18n/-html auf allen fuenf Abschnitten (Anbieter, Hosting, Haftung, Urheberrecht, Datenschutz) und im Footer, js/texte-de.js + js/polylingo.js (defer); die 13 imp*-Schluessel stehen in allen sechs Dicts', (function () {
    const c = lies6('impressum.html');
    const schluessel = ['impTitel', 'impH1', 'impAnbieterH', 'impAnbieterP', 'impRepoP', 'impHostingH', 'impHostingP', 'impHaftungH', 'impHaftungP', 'impUrheberH', 'impUrheberP', 'impDsH', 'impDsP'];
    const htmlOk = c.indexOf('data-i18n-title="impTitel"') >= 0
      && c.indexOf('<option value="en">English</option>') >= 0
      && c.indexOf('<option value="de">Deutsch</option>') >= 0
      && c.indexOf('<script src="js/texte-de.js" defer></script>') >= 0
      && c.indexOf('<script src="js/polylingo.js" defer></script>') >= 0
      && schluessel.every(k => c.indexOf('"' + k + '"') >= 0)
      && c.indexOf('data-i18n="btnUebersicht"') >= 0 && c.indexOf('data-i18n="datenschutzLink"') >= 0;
    return htmlOk && SPR6.every(l => schluessel.every(k => dict6[l][k] !== undefined));
  })());
  ok('Sprachwahl bleibt seitenuebergreifend: js/polylingo.js liest und schreibt localStorage["notfallblatt.sprache"] (SPRACHE_KEY), setzt die Auswahl im <select id="spracheSelect">, folgt dem storage-Event anderer Tabs; js/navi.js nutzt denselben Schluessel, js/koordinaten.js schreibt ihn selbst und meldet spracheGeaendert – ueberall derselbe Key, damit die Wahl auf jeder Seite gilt', (function () {
    const poly = lies6('js/polylingo.js'); const navi = lies6('js/navi.js'); const koord = lies6('js/koordinaten.js');
    return poly.indexOf("const SPRACHE_KEY = 'notfallblatt.sprache';") >= 0
      && poly.indexOf("localStorage.getItem(SPRACHE_KEY)") >= 0
      && poly.indexOf("localStorage.setItem(SPRACHE_KEY, sprache)") >= 0
      && poly.indexOf("if (select) select.value = sprache;") >= 0
      && poly.indexOf("window.addEventListener('storage'") >= 0
      && navi.indexOf("'notfallblatt.sprache'") >= 0
      && koord.indexOf("localStorage.setItem('notfallblatt.sprache', neu)") >= 0
      && koord.indexOf("localStorage.getItem('notfallblatt.sprache')") >= 0;
  })());
  ok('tools/import-postal-gb.php: ONSPD-Nachzug fuer GB (CLI-only, Zugangsdatei an sechs Stellen, DELETE nur cc=GB vor INSERT IGNORE paketweise, Spalten per Kopfzeile pcds/lat/long, ctry E92000001-4 -> England/Wales/Scotland/Northern Ireland, Versionsstempel + Soll-Eintrag in pruef-dateien.php, CI lintet)', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-postal-gb.php'), 'utf8'); const pf = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8'); const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return ["if (PHP_SAPI !== 'cli')", "DELETE FROM plz WHERE cc = 'GB'", 'INSERT IGNORE INTO plz (plz, cc, name, admin1, lat, lon)', 'import-postal-gb.progress.json', 'ALTER TABLE plz DISABLE KEYS', 'ALTER TABLE plz ENABLE KEYS', "/(^|\\/)ONSPD_.*\\.csv$/i", 'uebersprungen (kein ONSPD-CSV)', 'isset($fortschritt[$kurz])', "'E92000001' => 'England'", "'E92000004' => 'Northern Ireland'", 'fgetcsv', "const SKRIPT_VERSION = '2026-12-16.9'", 'ONSPD_URL', 'foreach ($dateien as $file)', 'function insertBatch(PDO $pdo, array $rows): int', 'count($buf) >= 10000', 'set_time_limit(0)', '$csvNamen[] = $name', "extractTo($zielDir, $csvNamen)", "if (!isset($opts['bleiben']))", "__DIR__ . '/../../private'", "@rename(__FILE__, $ziel)", 'aus dem Webroot entfernt'].every(x => f.indexOf(x) >= 0) && pf.indexOf("['tools/import-postal-gb.php', 'SKRIPT_VERSION', '2026-12-16.9']") >= 0 && ci.indexOf('php -l tools/import-postal-gb.php') >= 0; })());

  ok('ci.yml: php -l prueft auch ort-db.php', fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8').indexOf('php -l ort-db.php') >= 0);
  ok('ort-db.php: dem-Spalte optional (INFORMATION_SCHEMA-Pruef, CAST(NULL AS SIGNED) Fallback fuer alte ort-db.sql) + dem in JSON-Ausgabe', (function () { const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8'); return f.indexOf("COLUMN_NAME = 'dem'") >= 0 && f.indexOf('CAST(NULL AS SIGNED)') >= 0 && f.indexOf("'dem' =>") >= 0; })());
  ok('ort-db.php: der naechste Treffer ist bevorzugt eine Siedlung (feat PPL/PPLX ...) statt Gipfel/Wald/Bach, und die Antwort enthaelt feat/admin1/admin2/pop/tz – schema-tolerant (aeltere ort-db.sql ohne diese Spalten)', (function () {
    const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8');
    return f.indexOf("(COALESCE(feat, '') LIKE 'PPL%') DESC, distKm ASC") >= 0
      && f.indexOf('LIMIT 25') >= 0
      && f.indexOf("$featSel = isset($cols['feat']) ? 'feat' : \"CAST('' AS CHAR(7))\";") >= 0
      && f.indexOf("$admin1Sel = isset($cols['admin1']) ? 'admin1'") >= 0
      && f.indexOf("$popSel = isset($cols['pop']) ? 'pop'") >= 0
      && f.indexOf("$tzSel = isset($cols['tz']) ? 'tz'") >= 0
      && f.indexOf('$stmt->fetchAll(PDO::FETCH_ASSOC)') >= 0
      && f.indexOf("strpos((string) $r['feat'], 'PPL') === 0") >= 0
      && f.indexOf("'feat' => (string) ($row['feat'] ?? '')") >= 0
      && f.indexOf("'admin1' => (string) ($row['admin1'] ?? '')") >= 0
      && f.indexOf("'admin2' => (string) ($row['admin2'] ?? '')") >= 0
      && f.indexOf("'pop' => $row['pop'] === null ? null : (int) $row['pop']") >= 0
      && f.indexOf("'tz' => (string) ($row['tz'] ?? '')") >= 0;
  })());
  ok('sonne-mond.js: Ortsname aus der DB zeigt die Verwaltungseinheit mit («\u2248 Xabier (Bizkaia)», ab 1 km «\u2248 Xabier (Bizkaia, ca. 3 km)»); admin1 wird aus der ort-db.php-Antwort durchgereicht', (function () {
    return sm.indexOf("var reg = String(hit.admin1 || '').trim();") >= 0
      && sm.indexOf("if (reg) { teile.push(reg); }") >= 0
      && sm.indexOf("teile.push('ca. ' + Math.round(hit.distKm) + ' km');") >= 0
      && sm.indexOf("state.name = '\u2248 ' + hit.name + (teile.length ? ' (' + teile.join(', ') + ')' : '');") >= 0
      && sm.indexOf('admin1: j.admin1') >= 0;
  })());
  ok('sonne-mond.js: dem aus ort-db.php-JSON (applyDem) + ETOPO1-Horizontprofil (8 Richtungen x 8 Distanzen) in coordInfo', sm.indexOf('function applyDem(') >= 0 && sm.indexOf('dem: demWert(j.dem)') >= 0 && sm.indexOf('function horizonProfile()') >= 0 && sm.indexOf('Horizont: max') >= 0 && sm.indexOf('horizonProfile();') >= 0);
  ok('sonne-mond.js: ETOPO1 lazy (js/etopo1.js + bin-Gitter erst bei Bedarf via loadEtopo1, Hoehenanzeige in ortDbApply/applyElevation; graceful bei fehlendem bin)', sm.indexOf('function loadEtopo1(cb)') >= 0 && sm.indexOf('function etopo1Loaded()') >= 0 && sm.indexOf("sc.src = 'js/etopo1.js'") >= 0 && sm.indexOf("etopo1Load('etopo1_ice_g_i2.bin'") >= 0 && sm.indexOf('function applyElevation()') >= 0 && sm.indexOf('applyElevation();') >= 0);
  ok('Hoehe im Ort & Tag: hatHoehe erkennt die angehaengte Hoehe, demWert verwirft -9999/leer/Unsinn, ortDbParse liest dem aus dem 5. Feld', (function () {
    const db = 'A|47.0|8.0|CH|457\nB|47.1|8.1|CH|-9999\nC|47.2|8.2|CH\nD|47.3|8.3|CH|';
    const l = S.ortDbParse(db);
    return S.hatHoehe('\u2248 Sopela \u00b7 40 m \u00fc. M.') === true
      && S.hatHoehe('Zuerich \u00b7 -5 m \u00fc. M.') === true
      && S.hatHoehe('Xabier') === false
      && S.hatHoehe('Xabier \u00b7 40 m') === false
      && S.hatHoehe('') === false && S.hatHoehe(null) === false
      && S.demWert(457) === 457 && S.demWert(0) === 0 && S.demWert(-430) === -430
      && S.demWert('457') === 457
      && S.demWert(-9999) === null && S.demWert(null) === null && S.demWert('') === null
      && S.demWert('abc') === null && S.demWert(20000) === null && S.demWert(-8000) === null
      && l.length === 4 && l[0].dem === 457 && l[1].dem === null && l[2].dem === null && l[3].dem === null;
  })());
  ok('sonne-mond.js: Hoehe kommt aus der Ort-DB auf dem Host - applyElevation -> hoeheAusDb (zuerst ort-db.php, dann js/ort-db.js), erst zuletzt ETOPO1; nach erfolgreicher Nominatim-Antwort wird die Hoehe nachgeladen; applyDem haengt sie nur einmal an; kein Open-Meteo-Hoehenendpunkt', (function () {
    const iAe = sm.indexOf('function applyElevation()');
    const iDb = sm.indexOf('function hoeheAusDb(cb)');
    const iHz = sm.indexOf('function horizonProfile()');
    const iNom = sm.indexOf('function nameAusNominatim(cb)');
    const ae = sm.slice(iAe, iDb);
    const db = sm.slice(iDb, iHz);
    const nom = sm.slice(iNom, sm.indexOf('function reverseGeocode(force)', iNom));
    return iAe >= 0 && iDb > iAe && iHz > iDb && iNom > iHz
      && ae.indexOf('hatHoehe(state.name)') >= 0
      && ae.indexOf('hoeheAusDb(function (gefunden)') >= 0
      && ae.indexOf('loadEtopo1(') > ae.indexOf('hoeheAusDb(')
      && db.indexOf("fetch('ort-db.php?lat=' + la + '&lon=' + lo + '&maxkm=60', ctl ? { signal: ctl.signal } : {})") >= 0
      && db.indexOf('loadOrtDb(function (ok)') >= 0
      && db.indexOf('ortDbLookup(ORT_DB, la, lo, 60)') >= 0
      && db.indexOf('}).then(weiter)') >= 0
      && db.indexOf("['catch'](function () { weiter(null); })") >= 0
      && db.indexOf('lokal();', db.indexOf('var weiter')) >= 0
      && (db.match(/demWert\(/g) || []).length >= 2
      && db.indexOf("ct.indexOf('json') < 0") >= 0
      && nom.indexOf('applyElevation();') >= 0
      && sm.indexOf('if (state.name) { applyElevation(); }') >= 0
      && sm.indexOf('var ORT_DB_TIMEOUT_MS = 10000;') >= 0
      && db.indexOf('}, ORT_DB_TIMEOUT_MS);') >= 0
      && db.indexOf('new AbortController()') >= 0
      && db.indexOf("ctl ? { signal: ctl.signal } : {}") >= 0
      && db.indexOf('erledigt = true;') >= 0
      && sm.indexOf('api.open-meteo.com/v1/elevation') < 0
      && (sm.match(/function applyDem\(m\)/g) || []).length === 1
      && sm.indexOf('function setHoeheLaedt(an)') >= 0
      && sm.indexOf('setHoeheLaedt(true);') >= 0
      && sm.indexOf('_hoeheLaedt = false;') >= 0
      && sm.indexOf('class="hoehe-laedt"') >= 0
      && sm.indexOf("tx('smjHoeheLaedt')") >= 0
      && smCss.indexOf('.coordinfo .hoehe-laedt { color:var(--muted); font-style:italic;') >= 0
      && ['de', 'fr', 'it', 'es', 'pt'].every(l => fs.readFileSync(path.join(__dirname, '..', 'js', 'texte-' + l + '.js'), 'utf8').indexOf('smjHoeheLaedt:') >= 0);
  })());
  ok('sw.js: Antworten mit Cache-Control no-store (z. B. ort-db.php, haengt an lat/lon) werden NICHT gecacht - sonst liefert caches.match(..., {ignoreSearch:true}) die erste Antwort auch fuer andere Koordinaten', swjs.indexOf("res.headers.get('cache-control')") >= 0 && swjs.indexOf("cc.indexOf('no-store') < 0") >= 0 && swjs.indexOf("caches.match(req, { ignoreSearch: true })") >= 0);
  ok('Dark Mode Himmelsbahn (#sky): Farben aus CSS-Klassen (sk-plot/sk-below/sk-grid/sk-grid2/sk-hor/sk-stick/sk-shad/sk-lab/sk-night) statt fester fill/stroke-Attribute; heller Satz + Dark-Satz in css/sonne-mond.css, dunkelgraues #6b6b64 (und #fbfbf8/#e9edf4/#ecece6/#9aa0a6/#33362f/#8a6f4d) nicht mehr in drawSky, Legende zieht mit', (function () {
    const iSky = sm.indexOf('function drawSky()');
    const iBar = sm.indexOf('function drawBar()');
    const sky = sm.slice(iSky, iBar);
    const klassen = ['sk-plot', 'sk-below', 'sk-grid', 'sk-grid2', 'sk-hor', 'sk-stick', 'sk-shad', 'sk-lab'];
    const iDark = smCss.indexOf('Dark Mode: greift nur mit');
    const dunkel = smCss.slice(iDark, smCss.indexOf('@media (max-width: 640px)'));
    return iSky > 0 && iBar > iSky && iDark > 0
      && klassen.every(c => sky.indexOf(c) >= 0 && smCss.indexOf('svg#sky .' + c) >= 0 && dunkel.indexOf('svg#sky .' + c) >= 0)
      && sky.indexOf('sk-night') >= 0 && dunkel.indexOf('svg#sky .sk-night { fill:#8aa6cc; }') >= 0
      && ['#6b6b64', '#fbfbf8', '#e9edf4', '#ecece6', '#9aa0a6', '#33362f', '#8a6f4d'].every(c => sky.indexOf(c) < 0)
      && smCss.indexOf('svg#sky .sk-lab { fill:#6b6b64; }') >= 0
      && dunkel.indexOf('svg#sky .sk-lab { fill:#b9bfc9; }') >= 0
      && dunkel.indexOf('.legend .ln.sh { background:#c9a183; }') >= 0;
  })());
  ok('sonne-mond.js: Ort-Kette SQL (ort-db.php, gross + dem) -> Nominatim -> lokale JS-DB: nameAusDb fragt ort-db.php zuerst, Nicht-JSON/Fehler/kein Treffer/Timeout geben an nameAusNominatim weiter, zuletzt ortDbLocal (js/ort-db.js), veraltete Antworten werden verworfen; Anzeige weiterhin \u00ab\u2248 Name (ca. x km)\u00bb', (function () {
    const need = [
      'function nameAusDb(cb)',
      'function nameAusNominatim(cb)',
      'function ortDbLocal()',
      'var hit = ortDbLookup(ORT_DB, state.lat, state.lon, 60);',
      'if (hit) { ortDbApply(hit); }',
      'if (ok) { ortDbLocal(); }',
      'var fertig = function (ok)',
      'var lokal = function ()',
      "ct.indexOf('json') < 0",
      'state.lat === la && state.lon === lo',
      "fetch('ort-db.php?lat=' + la + '&lon=' + lo + '&maxkm=60'",
      'AbortController',
      '}, ORT_DB_TIMEOUT_MS);',
      'function ortDbApply(hit)',
      "'\u2248 ' + hit.name"
    ];
    return need.every(x => sm.indexOf(x) >= 0)
      && sm.indexOf('function ortDbSql') < 0
      && sm.indexOf('function ortDbFallback') < 0;
  })());
  ok('ort-db-editor.html: eigene Seite, nur externe Skripte (framebust + ort-db.js + ort-db-editor.js), kein Inline-Script, CSP script-src self ohne unsafe-inline + Permissions-Policy + Referrer-Policy', (function () { const e = fs.readFileSync(path.join(__dirname, '..', 'ort-db-editor.html'), 'utf8'); const csp = (e.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || ''; return e.indexOf('src="js/framebust.js"') >= 0 && !/src="js\/ort-db\.js"/.test(e) && e.indexOf('src="js/ort-db-editor.js"') >= 0 && e.indexOf('<script>\n') < 0 && csp.indexOf("script-src 'self'") >= 0 && csp.indexOf('unsafe-inline') < 0 || (csp.indexOf("script-src 'self'") >= 0 && csp.split(';').every(p => !/^\s*script-src/.test(p) || p.indexOf('unsafe-inline') < 0)) && e.indexOf('Permissions-Policy') >= 0 && e.indexOf('strict-origin-when-cross-origin') >= 0 && e.indexOf('href="css/ort-db-editor.css"') >= 0; })());
  ok('ort-db-editor pure: parse (kaputte Zeilen raus) + serialize roundtrip + Sanitize (| und Zeilenumbruch im Namen)', (function () { const p = S.parseOrtDb('Zuerich|47.377|8.542|CH\nkaputt\nA|b'); return p.length === 1 && p[0].name === 'Zuerich' && p[0].cc === 'CH' && S.serializeOrtDb(p) === 'Zuerich|47.377|8.542|CH' && S.serializeOrtDb([{ name: 'A|b\nc', lat: 1, lon: 2, cc: 'ES' }]) === 'A b c|1|2|ES'; })());
  ok('ort-db-editor: ortDbValidate (Name/Pipe, Lat/Lon-Bereich, CC 2 Buchstaben)', S.ortDbValidate('', 1, 2, 'CH') !== null && S.ortDbValidate('a|b', 1, 2, 'CH') !== null && S.ortDbValidate('Test', 91, 0, 'CH') !== null && S.ortDbValidate('Test', 0, 181, 'CH') !== null && S.ortDbValidate('Test', 47, 8, 'CHE') !== null && S.ortDbValidate('Test', 47.1, 8.2, 'ch') === null);
  ok('ort-db-editor: addOrtEntry (dedupe nach norm(name)+CC, Rundung auf 3 Dez.) + applyOrtDbEdits (added/removed)', (function () { let r = S.addOrtEntry([{ name: 'Zuerich', lat: 47.377, lon: 8.542, cc: 'CH' }], 'Z\u00fcrich', 47.3769, 8.5417, 'ch'); if (r.error) { return false; } const l1 = r.entries; if (l1.length !== 1 || l1[0].name !== 'Zürich' || l1[0].lat !== 47.377) { return false; } const eff = S.applyOrtDbEdits([{ name: 'Alt', lat: 1, lon: 2, cc: 'DE' }, { name: 'Neu', lat: 3, lon: 4, cc: 'FR' }], { added: [{ name: 'Extra', lat: 5, lon: 6, cc: 'IT' }], removed: ['alt|DE'] }); return eff.length === 2 && eff.some(e => e.name === 'Neu') && eff.some(e => e.name === 'Extra') && !eff.some(e => e.name === 'Alt'); })());
  ok('ort-db-editor: findOrtEntries (akzent-/case-tolerant, CC-Treffer)', (function () { const l = [{ name: 'Santa Cruz de Tenerife', lat: 28.47, lon: -16.25, cc: 'ES' }, { name: 'Zuerich', lat: 47.377, lon: 8.542, cc: 'CH' }]; return S.findOrtEntries(l, 'santa cruz').length === 1 && S.findOrtEntries(l, 'ZUERICH').length === 1 && S.findOrtEntries(l, 'es').length === 1 && S.findOrtEntries(l, '').length === 2; })());
  ok('ort-db-editor: Export-Dateien (ortDbFileContent mit var ORT_DB + roundtrip, ortDbSqlContent CREATE TABLE + INSERT + Datensatz-Zahl, ortDbCsvContent, parseOrtDbImport fuer js/sql/csv)', (function () { const l = [{ name: "O'Brien", lat: 1.5, lon: -2.25, cc: 'IE' }, { name: 'Test', lat: 47, lon: 8, cc: 'CH' }]; const js = S.ortDbFileContent(l); const back = S.parseOrtDbImport(js); const sql = S.ortDbSqlContent(l); const csv = S.ortDbCsvContent(l); const back2 = S.parseOrtDbImport(sql); const back3 = S.parseOrtDbImport(csv); return js.indexOf('var ORT_DB = ') >= 0 && back.length === 2 && back[0].name === "O'Brien" && sql.indexOf('CREATE TABLE orte') >= 0 && sql.indexOf('INSERT INTO orte') >= 0 && sql.indexOf('-- 2 Datensaetze') >= 0 && sql.indexOf("O\\'Brien") >= 0 && csv.indexOf('name|lat|lon|cc') === 0 && back2.length === 2 && back3.length === 2; })());
  ok('etopo1.js: ETOPO1-Gitter (21601x10801, 1/60 Grad, int16 little-endian, NODATA -32768) - row/col mit Clamp, Byte-Offset (row*21601+col)*2, Hoehe aus ArrayBuffer/Uint8Array/DataView', (function () { const rc0 = S.etopo1RowCol(90, -180); const rc1 = S.etopo1RowCol(-90, 180); const rcC = S.etopo1RowCol(95, 200); const buf = new ArrayBuffer(8); const dv = new DataView(buf); dv.setInt16(0, 1234, true); dv.setInt16(2, -32768, true); dv.setInt16(4, -415, true); const u8 = new Uint8Array(buf); return S.ETOPO1_NCOL === 21601 && S.ETOPO1_NROW === 10801 && S.ETOPO1_NODATA === -32768 && rc0.row === 0 && rc0.col === 0 && rc1.row === 10800 && rc1.col === 21600 && rcC.row === 0 && rcC.col === 21600 && S.etopo1ByteOffset(90, -180) === 0 && S.etopo1ByteOffset(90, -180 + 1 / 60) === 2 && S.etopo1Elev(90, -180, buf) === 1234 && S.etopo1Elev(90, -180 + 1 / 60, u8) === null && S.etopo1Elev(90, -180 + 2 / 60, dv) === -415 && S.etopo1Elev(0, 0, new ArrayBuffer(2)) === null; })());
  ok('sonne-mond.html: Tipp verlinkt ort-db-editor.html (Maske)', sm.indexOf('href="ort-db-editor.html"') >= 0);
  ok('ortDbParse: Cache (gleiche Referenz beim 2. Aufruf) + 172540 Eintraege aus ORT_DB; ortDbLookup nutzt Cache und bleibt korrekt', (function () { const a = S.ortDbParse(S.ORT_DB); const b = S.ortDbParse(S.ORT_DB); const h = S.ortDbLookup(S.ORT_DB, 47.3779, 8.5403, 60); return a === b && a.length >= 280000 && h && /zuerich/i.test(h.name) && h.distKm < 1; })());
  ok('findOrtEntries mit vorberechneten Normen (norms-Param) liefert gleiches Ergebnis wie ohne', (function () { const l = [{ name: 'Santa Cruz de Tenerife', lat: 28.47, lon: -16.25, cc: 'ES' }, { name: 'Zuerich', lat: 47.377, lon: 8.542, cc: 'CH' }]; const norms = l.map(e => S.ortNorm(e.name)); return S.findOrtEntries(l, 'santa cruz', norms).length === 1 && S.findOrtEntries(l, 'ZUERICH', norms).length === 1 && S.findOrtEntries(l, 'ch', norms).length === 1 && S.ortNorm('Zürich') === S.ortNorm('Zuerich'); })());
  ok('sonne-mond.html: neues Ausklappmen\u00fc #yearLenDet "Tagesl\u00e4nge \u00fcbers ganze Jahr" mit #yearLenChart-Container + Erkl\u00e4rung (Koordinate Ort & Tag, Jahr des Datums)', sm.indexOf('id="yearLenDet"') >= 0 && sm.indexOf('id="yearLenChart"') >= 0 && sm.indexOf('ganze Jahr') >= 0 && sm.indexOf('Ort &amp; Tag') >= 0);
  ok('Jahresgrafik: dayLengthSeries \u00fcber ein Jahr = 365 Tage; Z\u00fcrich 2026: Maximum im Juni, Minimum im Dezember; Sydney: vertauscht (Max Dez, Min Jun)', (function () { const r = S.dayLengthSeries(47.3779, 8.5403, '2026-01-01', '2026-12-31', 370); if (r.error || r.days.length !== 365) { return false; } let mx = null, mn = null; r.days.forEach(d => { if (d.len != null) { if (!mx || d.len > mx.len) { mx = d; } if (!mn || d.len < mn.len) { mn = d; } } }); const r2 = S.dayLengthSeries(-33.9, 151.2, '2026-01-01', '2026-12-31', 370); let mx2 = null, mn2 = null; r2.days.forEach(d => { if (d.len != null) { if (!mx2 || d.len > mx2.len) { mx2 = d; } if (!mn2 || d.len < mn2.len) { mn2 = d; } } }); return mx.date.slice(5, 7) === '06' && mn.date.slice(5, 7) === '12' && mx2.date.slice(5, 7) === '12' && mn2.date.slice(5, 7) === '06'; })());
  ok('yearLenChartSvg: SVG mit polyline+polygon, 12 Monatslabels (Jan..Dez), l\u00e4ngster/k\u00fcrzester Tag, Heute-Marker data-today, leer bei keine Daten', (function () { const r = S.dayLengthSeries(47.3779, 8.5403, '2026-01-01', '2026-12-31', 370); const svg = S.yearLenChartSvg(r.days, '2026-06-21'); return svg.indexOf('<svg') === 0 && svg.indexOf('<polyline') >= 0 && svg.indexOf('<polygon') >= 0 && svg.indexOf('>Jan<') >= 0 && svg.indexOf('>Dez<') >= 0 && svg.indexOf('l\u00e4ngster') >= 0 && svg.indexOf('k\u00fcrzester') >= 0 && svg.indexOf('data-today="1"') >= 0 && svg.indexOf('2026') >= 0 && S.yearLenChartSvg([], '2026-01-01') === '' && S.yearLenChartSvg([{ date: '2026-01-01', len: null }], null) === ''; })());
  ok('sonne-mond.js: renderYearLenChart (Jahr aus state.datum, dayLengthSeries 01-01..12-31, yearLenChartSvg ins #yearLenChart) + renderAll-Hook + toggle-Listener', sm.indexOf('function renderYearLenChart()') >= 0 && sm.indexOf("year + '-01-01', year + '-12-31', 370") >= 0 && sm.indexOf('yearLenChartSvg(r.days, state.datum)') >= 0 && sm.indexOf("var yd0 = $('yearLenDet');") >= 0 && sm.indexOf('if (yd0 && yd0.open) { renderYearLenChart(); }') >= 0 && sm.indexOf("det.addEventListener('toggle', function () { if (det.open) { renderYearLenChart(); } });") >= 0);
  const pages = { index: fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), sm, gpx: fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8'), notfallblatt: fs.readFileSync(path.join(__dirname, '..', 'notfallblatt.html'), 'utf8'), bokeh: fs.readFileSync(path.join(__dirname, '..', 'bokeh.html'), 'utf8'), editor: fs.readFileSync(path.join(__dirname, '..', 'ort-db-editor.html'), 'utf8'), konv: fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8'), ds: fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8') };
  ok('impressum.html: CSP script-src self (kein unsafe-inline), framebust, Abschnitte Anbieter/Hosting/Haftung/Urheberrecht/Datenschutz, Platzhalter-TODO, Links zu datenschutz.html + index.html', (function () { const csp = (impr.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || ''; return csp.indexOf("script-src 'self'") >= 0 && !/script-src[^;]*unsafe-inline/.test(csp) && impr.indexOf('src="js/framebust.js"') >= 0 && ['Anbieter', 'Hosting', 'Haftung', 'Urheberrecht', 'Datenschutz', 'TODO'].every(x => impr.indexOf(x) >= 0) && impr.indexOf('koordinaten/datenschutz.html') >= 0 && impr.indexOf('href="index.html"') >= 0; })());
  ok('alle 8 Seiten verlinken impressum.html + manifest + sw-register.js (root: lokal, koordinaten/: ../)', Object.keys(pages).every(function (k) { const c = pages[k]; const rel = k === 'konv' || k === 'ds'; return c.indexOf(rel ? '../impressum.html' : 'impressum.html') >= 0 && c.indexOf(rel ? '../manifest.webmanifest' : 'manifest.webmanifest') >= 0 && c.indexOf(rel ? '../js/sw-register.js' : 'js/sw-register.js') >= 0; }) && impr.indexOf('manifest.webmanifest') >= 0 && p404.indexOf('js/sw-register.js') >= 0);
  ok('manifest.webmanifest: valides JSON (name, short_name, start_url, scope, display standalone, >=3 icons, theme/background)', (function () { const m = JSON.parse(manif); return !!(m.name && m.short_name && m.start_url && m.scope && m.display === 'standalone' && Array.isArray(m.icons) && m.icons.length >= 3 && m.theme_color && m.background_color); })());
  ok('sw.js: install(Precache CORE)/activate(Caches aufraeumen+claim)/fetch(same-origin GET cache-first, ignoreSearch, cross-origin passthrough, offline-Navigation -> index/404)', swjs.indexOf("caches.open(CACHE)") >= 0 && swjs.indexOf('addAll(CORE)') >= 0 && swjs.indexOf('skipWaiting()') >= 0 && swjs.indexOf('clients.claim()') >= 0 && swjs.indexOf('caches.match(req, { ignoreSearch: true })') >= 0 && swjs.indexOf("u.origin !== self.location.origin") >= 0 && swjs.indexOf("new URL('404.html', ROOT)") >= 0 && !swjs.includes('ort-db.js"') || swjs.indexOf("'js/ort-db.js'") < 0);
  ok('js/sw-register.js: nur http/https, serviceWorker-Check, Root aus erstem Pfadsegment, register(root+sw.js)', swreg.indexOf("location.protocol !== 'http:'") >= 0 && swreg.indexOf("'serviceWorker' in navigator") >= 0 && swreg.indexOf("register(root + 'sw.js')") >= 0);
  ok('404.html: CSP script-src self + framebust + Link zu index.html + noindex', (function () { const csp = (p404.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || ''; return csp.indexOf("script-src 'self'") >= 0 && p404.indexOf('src="js/framebust.js"') >= 0 && p404.indexOf('href="index.html"') >= 0 && p404.indexOf('noindex') >= 0 && p404.indexOf('404') >= 0; })());
  ok('Print-CSS lazy: KEIN statischer print.css-Link mehr in den Seiten; alle 11 Seiten laden js/print-css.js (koordinaten: ../js/), das print.css erst bei beforeprint/matchMedia(print) als <link media="print"> einfuegt; print.css + print-css.js im sw.js-Precache; print.css enthaelt @media print + .sky-bg + .druck-tabelle + @page', printCss.indexOf('@media print') >= 0 && printCss.indexOf('.sky-bg') >= 0 && printCss.indexOf('.druck-tabelle') >= 0 && printCss.indexOf('@page') >= 0 && ['index.html','sonne-mond.html','gpx-reduce.html','notfallblatt.html','bokeh.html','ort-db-editor.html','impressum.html','404.html'].every(f => { const c = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return c.indexOf('print.css') < 0 && c.indexOf('src="js/print-css.js"') >= 0; }) && ['koordinaten/index.html','koordinaten/datenschutz.html','koordinaten/index.php'].every(f => { const c = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); return c.indexOf('print.css') < 0 && c.indexOf('src="../js/print-css.js"') >= 0; }) && (function () { const pc = fs.readFileSync(path.join(__dirname, '..', 'js', 'print-css.js'), 'utf8'); return pc.indexOf("addEventListener('beforeprint'") >= 0 && pc.indexOf("matchMedia('print')") >= 0 && pc.indexOf("createElement('link')") >= 0 && pc.indexOf("l.media = 'print'") >= 0 && pc.indexOf('css/print.css') >= 0 && pc.indexOf('manifest') >= 0; })() && swjs.indexOf("'js/print-css.js'") >= 0 && swjs.indexOf("'css/print.css'") >= 0);
  ok('koordinaten/index.php: CSP-Meta (script-src self + unsafe-inline, Main-Ansatz mit PHP-Security-Headern) + framebust + buttons.css + meine Links (manifest/print-css.js/sw-register/../impressum.html)', (function () { const csp = (kphp.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || ''; return csp.indexOf("script-src 'self'") >= 0 && kphp.indexOf('src="../js/framebust.js"') >= 0 && kphp.indexOf('../css/buttons.css') >= 0 && kphp.indexOf('../manifest.webmanifest') >= 0 && kphp.indexOf('../js/print-css.js') >= 0 && kphp.indexOf('../js/sw-register.js') >= 0 && kphp.indexOf('../impressum.html') >= 0 && kphp.indexOf('X-Frame-Options') >= 0 && kphp.indexOf('nosniff') >= 0; })());
  ok('notfallblatt.html: sec-notfall mit EU/DE/AT-Hinweis (112 EU-weit, +41 144 / +41 1414 aus dem Ausland, DE 110, AT 122/133/140/144) + CH-Nummern (1414/144/118/145/117)', (function(){ const s = pages.notfallblatt; const sec = s.slice(s.indexOf('id="sec-notfall"'), s.indexOf('id="sec-skizze"')); return sec.indexOf('tel:1414') >= 0 && sec.indexOf('tel:145') >= 0 && sec.indexOf('EU-weit') >= 0 && sec.indexOf('+41 144') >= 0 && sec.indexOf('+41 1414') >= 0 && sec.indexOf('<strong>110</strong>') >= 0 && sec.indexOf('<strong>122</strong>') >= 0 && sec.indexOf('<strong>133</strong>') >= 0 && sec.indexOf('LV95') >= 0; })());
  ok('ci.yml: PHP-Lint + PHP-Smoke (ort-db.php lat/lon + count -> JSON error; counter.php view=1 -> name="key")', (function () { const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'); return c.indexOf('PHP-Smoke') >= 0 && c.indexOf('php -S 127.0.0.1:8099') >= 0 && c.indexOf('ort-db.php?lat=47.37') >= 0 && c.indexOf('ort-db.php?count=1') >= 0 && c.indexOf('ort-db.php?lat=abc') >= 0 && c.indexOf('counter.php?view=1') >= 0 && c.indexOf("name=\"key\"") >= 0 && c.indexOf('php -l ort-db.php') >= 0; })());
  ok('app.js Offline-Backup: BACKUP_KEY/BACKUP_TS_KEY, Doppelwrite in speichern() (Haupt + Backup + Timestamp + speicherStatus), laden() mit Backup-Fallback + nfSanitizeEinsaetze, init() Toast bei ausBackup + btnBackupWdh einblenden', ['notfallblatt.einsaetze.v1.backup', 'notfallblatt.einsaetze.v1.backupTs', 'localStorage.setItem(BACKUP_KEY, json)', 'localStorage.getItem(BACKUP_KEY)', 'nfSanitizeEinsaetze(raw ? JSON.parse(raw) : [])', "toast(T('msgAusBackup'))", "bk.classList.remove('hidden')", 'function speicherStatus(ok)'].every(x => appJs.indexOf(x) >= 0));
  ok('app.js: Auto-Export vor dem Loeschen (exportEinsatz(e, \'geloescht-\') vor filter), btnExportAlle (notfallblatt-alle-<stamp>.json, alle einsaetze), btnBackupWdh (Restore aus BACKUP_KEY)', ["exportEinsatz(e, 'geloescht-')", 'function exportEinsatz(e, prefix)', "$('btnExportAlle').addEventListener", 'notfallblatt-alle-', "$('btnBackupWdh').addEventListener", 'msgGeloeschtExport'].every(x => appJs.indexOf(x) >= 0));
  ok('nfSanitizeEinsaetze (pure, aus app.js extrahiert): ungueltig -> [], valide Einsaetze gefiltert (id Pflicht, name 120, skizze max 2000)', (function () { const m = appJs.match(/function nfSanitizeEinsaetze\(arr\) \{[\s\S]*?\n\}/); if (!m) { return false; } const f = new Function('return ' + m[0])(); return f(null).length === 0 && f('x').length === 0 && f([1, {}, { id: 'a' }, { id: 'b', name: 'x'.repeat(200), daten: {}, skizze: new Array(3000).fill(0) }]).length === 1 && f([{ id: 'b', name: 'x'.repeat(200), daten: {}, skizze: new Array(3000).fill(0) }])[0].name.length === 120 && f([{ id: 'b', name: 'n', daten: {}, skizze: new Array(3000).fill(0) }])[0].skizze.length === 2000; })());
  ok('notfallblatt.html: Buttons #btnExportAlle + #btnBackupWdh (hidden) im Header + #speicherStatus im Footer', (function () { const c = pages.notfallblatt; return c.indexOf('id="btnExportAlle"') >= 0 && c.indexOf('id="btnBackupWdh"') >= 0 && c.indexOf('class="btn hidden"') >= 0 && c.indexOf('id="speicherStatus"') >= 0; })());
  ok('texte-de.js: neue Backup/Export-Keys vorhanden (t() faellt sonst auf de zurueck)', (function () { const c = fs.readFileSync(path.join(__dirname, '..', 'js', 'texte-de.js'), 'utf8'); return ['msgGeloeschtExport:', 'msgAlleExportiert:', 'msgAusBackup:', 'msgKeinBackup:', 'msgSpeicherVoll:', 'btnExportAlle:', 'btnBackupWdh:', 'speicherLokal:', 'backupOk:', 'backupFehler:'].every(x => c.indexOf(x) >= 0); })());
  ok('sonne-mond.html: Tipp erklaert Offline-Fallback auf lokale Ortsdatenbank (≈ Name, Umkreis 60 km, js/ort-db.js lazy, ~4400 Orte)', sm.indexOf('js/ort-db.js') >= 0 && sm.indexOf('60 km') >= 0 && sm.indexOf('GeoNames') >= 0 && sm.indexOf('290 000 Orte') >= 0);
  ok('sonne-mond.html: Suche nutzt queryVariants + rankOrtResults + dedupe mit normalizeQuery', ['queryVariants(q)', 'rankOrtResults(all, q)', 'normalizeQuery(it.name', 'all.length >= 5'].every(x => sm.indexOf(x) >= 0));
  ok('sonne-mond.html: Hinweistext erklaert Gross/Klein + Akzente + Tippfehler', sm.indexOf('Gross-/Kleinschreibung und Akzente sind egal') >= 0 && sm.indexOf('«san andres» findet «San Andrés»') >= 0);
  ok('usStateToken: Code + Vollnamen + Komma, case-insensitive', S.usStateToken('Springfield MA') === 'ma' && S.usStateToken('Springfield, Illinois') === 'il' && S.usStateToken('portland or') === 'or' && S.usStateToken('Bern') === null && S.usStateToken('San Andrés Teneriffa') === null);
  ok('buildSearchUrls: US-Bundesstaat -> countrycodes=us bei Nominatim, nicht bei Photon', (function () { const u = S.buildSearchUrls('Springfield IL', 40.0, -89.5); return u[0].indexOf('countrycodes=us') >= 0 && u[1].indexOf('countrycodes') < 0 && u[1].indexOf('lat=40&lon=-89.5') >= 0; })());
  ok('buildSearchUrls: ohne US-Bundesstaat kein countrycodes', (function () { const u = S.buildSearchUrls('San Andrés', 28.1, -16.7); return u[0].indexOf('countrycodes') < 0; })());
  ok('sonne-mond.html: Hinweistext nennt USA/Bundesstaat', sm.indexOf('Bundesstaat anhängen') >= 0 && sm.indexOf('Springfield MA') >= 0 && sm.indexOf('countrycodes=us') >= 0);
  ok('detectCountryToken: Europa – Land-Vollnamen (DE/EN), ISO-Code gross, Komma', S.detectCountryToken('Zermatt Schweiz') === 'ch' && S.detectCountryToken('zermatt schweiz') === 'ch' && S.detectCountryToken('Zermatt CH') === 'ch' && S.detectCountryToken('Zermatt, Schweiz') === 'ch' && S.detectCountryToken('Paris Frankreich') === 'fr' && S.detectCountryToken('Paris France') === 'fr' && S.detectCountryToken('Lissabon Portugal') === 'pt' && S.detectCountryToken('Wien Österreich') === 'at' && S.detectCountryToken('Berlin Deutschland') === 'de' && S.detectCountryToken('London England') === 'gb' && S.detectCountryToken('London United Kingdom') === 'gb');
  ok('detectCountryToken: Mehrwort-Länder, ß, US-Bundesstaat-Code, 2-Buchstaben klein = kein Land, Negativfälle', S.detectCountryToken('Sarajevo Bosnien und Herzegowina') === 'ba' && S.detectCountryToken('Minsk Weißrussland') === 'by' && S.detectCountryToken('Springfield IL') === 'us' && S.detectCountryToken('Springfield MA') === 'us' && S.detectCountryToken('zermatt ch') === null && S.detectCountryToken('Teneriffa') === null && S.detectCountryToken('San Andrés Teneriffa') === null && S.detectCountryToken('') === null);
  ok('buildSearchUrls: Europa-Land -> countrycodes=<iso2> nur bei Nominatim, q unverändert', (function () { const u = S.buildSearchUrls('Zermatt Schweiz', 46.0, 7.7); return u[0].indexOf('countrycodes=ch') >= 0 && u[1].indexOf('countrycodes') < 0 && u[0].indexOf('q=Zermatt%20Schweiz') >= 0; })());
  ok('buildSearchUrls: Teneriffa ohne Landangabe -> weiterhin kein countrycodes', (function () { const u = S.buildSearchUrls('San Andrés Teneriffa', 28.1, -16.7); return u[0].indexOf('countrycodes') < 0; })());
  ok('sonne-mond.html: Hinweistext nennt Europa-Beispiele + Grossbuchstaben-/Landesnamen-Hinweis', sm.indexOf('Zermatt Schweiz') >= 0 && sm.indexOf('Paris Frankreich') >= 0 && sm.indexOf('Berlin Deutschland') >= 0 && sm.indexOf('Land ans Ende anh') >= 0);
  ok('detectCountryToken: Schweizer Kantone -> ch (Code gross + Vollnamen, Mehrwort)', S.detectCountryToken('Küsnacht ZH') === 'ch' && S.detectCountryToken('Zürich ZH') === 'ch' && S.detectCountryToken('Lausanne VD') === 'ch' && S.detectCountryToken('Genf GE') === 'ch' && S.detectCountryToken('Basel BS') === 'ch' && S.detectCountryToken('Rorschach St. Gallen') === 'ch' && S.detectCountryToken('Bern') === 'ch' && S.detectCountryToken('Küsnacht am Rigi') === null && S.detectCountryToken('Bern BE') === 'be');
  ok('buildSearchUrls: Kanton ZH -> countrycodes=ch nur bei Nominatim; Küsnacht am Rigi ohne Filter', (function () { const u = S.buildSearchUrls('Küsnacht ZH', 47.0, 8.7); const u2 = S.buildSearchUrls('Küsnacht am Rigi', 47.0, 8.7); return u[0].indexOf('countrycodes=ch') >= 0 && u[1].indexOf('countrycodes') < 0 && u2[0].indexOf('countrycodes') < 0; })());
  ok('sonne-mond.html: Hinweistext nennt Kantone (Küsnacht ZH, Lausanne VD)', sm.indexOf('Küsnacht ZH') >= 0 && sm.indexOf('Lausanne VD') >= 0 && sm.indexOf('Kanton anh') >= 0);
  ok('sonne-mond.html: langer Tipp als Ausklappmenu (<details class="hint"> + <summary>, zugeklappt) mit CSS', ['<details class="hint">', 'Tipp: Ort + Region/Land angeben', '</div></details>', '.hint summary { cursor:pointer;'].every(x => sm.indexOf(x) >= 0) && (sm.match(/<details class="hint">/g) || []).length === 1);
  ok('sonne-mond.html: reverseGeocode(force) nur bei bekannter Koordinate bzw. force (kein falscher Ortsname bei Default)', sm.indexOf('function reverseGeocode(force)') >= 0 && sm.indexOf('if (!state.locKnown) { return; }') >= 0 && sm.indexOf('if (state.name && !force) { return; }') >= 0);
  ok('sonne-mond.html: Suche auch per Enter im Ortsfeld', sm.indexOf("$('ort').addEventListener('keydown'") >= 0 && sm.indexOf('searchOrt(q)') >= 0);
  ok('Datum-Funktionen: Leerzeichen vorne/hinten tolerant (localDayStart/shiftDateStr/fmtDateDE)', S.localDayStart(' 2025-03-14 ') === S.localDayStart('2025-03-14') && S.localDayStart('2025-03-14') != null && S.localDayStart('x') === null && S.shiftDateStr(' 2025-03-14 ', 1) === '2025-03-15' && S.fmtDateDE(' 2025-03-14 ') === '14.03.2025');
  ok('parseCoordInput: Leerzeichen vorne/hinten egal', (function () { const r = S.parseCoordInput('  46.5225, 6.6325  '); return !!r && Math.abs(r.lat - 46.5225) < 1e-9 && Math.abs(r.lon - 6.6325) < 1e-9; })());
  ok('sonne-mond.html: #q/#ort/#datum trimmen per blur (trimField); Submit/Enter/searchOrt nutzen trimField bzw. trim()', sm.indexOf('function trimField(el)') >= 0 && sm.indexOf("['q', 'ort', 'datum']") >= 0 && (sm.match(/addEventListener\('blur'/g) || []).length >= 1 && sm.indexOf('parseCoordInput(trimField($(') >= 0 && sm.indexOf('applyDatum(trimField($(') >= 0 && (sm.match(/var q = trimField\(\$\('ort'\)\);/g) || []).length === 2 && sm.indexOf("q = String(q || '').trim();") >= 0);
  ok('stripLeadingWs: nur fuehrende Leerzeichen sofort weg, Rest bleibt fuer blur/trim', S.stripLeadingWs('  San Andrés') === 'San Andrés' && S.stripLeadingWs('\t\n Bern ') === 'Bern ' && S.stripLeadingWs('Bern') === 'Bern' && S.stripLeadingWs('') === '');
  ok('sonne-mond.html: #q/#ort – fuehrende Leerzeichen werden sofort beim Tippen/Pasten entfernt (input-Event)', sm.indexOf("['q', 'ort']") >= 0 && sm.indexOf("addEventListener('input'") >= 0 && sm.indexOf('stripLeadingWs(el.value)') >= 0);
  ok('sonne-mond.html: Hinweistext erklaert Bias + Geraetestandort + weltweit ohne Bias', sm.indexOf('um deinen Gerätestandort (Geolokalisierung)') >= 0 && sm.indexOf('weltweit gesucht') >= 0);
  ok('escHtml: escapet & < > " \' vollstaendig', S.escHtml('<>&"\'') === '&lt;&gt;&amp;&quot;&#39;' && S.escHtml(null) === '' && S.escHtml(5) === '5');
  ok('tzOffsetMs: Atlantic/Canary Jan UTC+0 / Jul UTC+1, Europe/Zurich Jan +1 / Jul +2, New_York -5; null/kaputt -> lokal, viewTz ohne state = null', S.tzOffsetMs(Date.UTC(2026,0,15,12), 'Atlantic/Canary') === 0 && S.tzOffsetMs(Date.UTC(2026,6,15,12), 'Atlantic/Canary') === 3600000 && S.tzOffsetMs(Date.UTC(2026,0,15,12), 'Europe/Zurich') === 3600000 && S.tzOffsetMs(Date.UTC(2026,6,15,12), 'Europe/Zurich') === 7200000 && S.tzOffsetMs(Date.UTC(2026,0,15,12), 'America/New_York') === -18000000 && S.tzOffsetMs(Date.UTC(2026,0,15,12), null) === -new Date(Date.UTC(2026,0,15,12)).getTimezoneOffset() * 60000 && S.tzOffsetMs(Date.UTC(2026,0,15,12), 'Kaputt/Zone') === S.tzOffsetMs(Date.UTC(2026,0,15,12), null) && S.viewTz() === null);
  ok('dayStartUtc: Z\u00fcrich 21.06.2026 = 20.06. 22:00 UTC, Kanaren 15.01.2026 = 00:00 UTC, ohne tz = localDayStart, kaputt = null', S.dayStartUtc('2026-06-21', 'Europe/Zurich') === Date.UTC(2026,5,20,22,0,0) && S.dayStartUtc('2026-01-15', 'Atlantic/Canary') === Date.UTC(2026,0,15,0,0,0) && S.dayStartUtc('2026-06-21', null) === S.localDayStart('2026-06-21') && S.dayStartUtc('xx', 'Europe/Zurich') === null);
  ok('fmtUtcOffset: UTC+0 / UTC+1 / UTC-5 / UTC+5:30', S.fmtUtcOffset(0) === 'UTC+0' && S.fmtUtcOffset(3600000) === 'UTC+1' && S.fmtUtcOffset(-18000000) === 'UTC-5' && S.fmtUtcOffset(19800000) === 'UTC+5:30');
  ok('sonne-mond.html: Orts-Zeitzone via Open-Meteo (timezone=auto) -> state.tz; Tag & Zeiten in Orts-Zeitzone; Anzeige in coordInfo; Fallback Geräte-Zeitzone', ['timezone=auto', 'function fetchOrtsZeitzone()', 'dayStartView(state.datum)', 'tz: null', 'fmtUtcOffset(tzOffsetMs(nowMs(), tz))', 'fetchOrtsZeitzone();', 'function viewTz()', 'function tzOffsetMs(ms, tz)', 'function dayStartUtc(dateStr, tz)'].every(x => sm.indexOf(x) >= 0));
  ok('viewOffsetMs/dayStartView ohne state = lokal (bisheriges Verhalten)', S.viewOffsetMs(Date.UTC(2026,0,15,12)) === -new Date(Date.UTC(2026,0,15,12)).getTimezoneOffset() * 60000 && S.dayStartView('2026-06-21') === S.localDayStart('2026-06-21') && S.dayStartView('xx') === null);
  ok('sonne-mond.html: manuelles UTC-Offset-Feld #tzManWrap/#tzMan (nur sichtbar ohne automatische Zeitzone), Optionen UTC-12 bis UTC+14 in 30-min-Schritten + :45-Zonen, Anzeige UTC+x (manuell), auto-tz schaltet manuell aus', ['id="tzManWrap"', 'id="tzMan"', 'function viewOffsetMs(ms)', 'function dayStartView(dateStr)', 'dayStartView(state.datum)', 'tzMin: null', 'for (var m = -720; m <= 840; m += 30)', 'offs.push(345, 525, 765)', "tx('smjManual')", "function parseTzInput(v)", "id=\"tzCityList\"", "list=\"tzCityList\"", "TZ_CITY_LIST", "tzAuto", 'state.tzMin = null;', 'Math.abs(saved.tzMin) <= 840'].every(x => sm.indexOf(x) >= 0));
  ok('parseTzInput: UTC±x (inkl. :30/:45, Limit ±14h), leer=clear, Städte per Normalisierung/Alias/IANA-Name, Unbekannt=error', (function () { var r1 = S.parseTzInput('UTC+2'), r2 = S.parseTzInput('utc -3:30'), r3 = S.parseTzInput('UTC+5:45'), r4 = S.parseTzInput('UTC+15'), r5 = S.parseTzInput('  '), r6 = S.parseTzInput('Paris'), r7 = S.parseTzInput('new york'), r8 = S.parseTzInput('NYC'), r9 = S.parseTzInput('Teneriffa'), r10 = S.parseTzInput('Kanarische Inseln'), r11 = S.parseTzInput('São Paulo'), r12 = S.parseTzInput('San Francisco'), r13 = S.parseTzInput('Europe/Zurich'), r14 = S.parseTzInput('gibberish xyz'); return r1.tzMin === 120 && r2.tzMin === -210 && r3.tzMin === 345 && !!r4.error && r5.clear === true && r6.tz === 'Europe/Paris' && r7.tz === 'America/New_York' && r8.tz === 'America/New_York' && r9.tz === 'Atlantic/Canary' && r10.tz === 'Atlantic/Canary' && r11.tz === 'America/Sao_Paulo' && r12.tz === 'America/Los_Angeles' && r13.tz === 'Europe/Zurich' && !!r14.error; })());
  ok('normalizeTzKey: Akzente/Grossschreibung/Sonderzeichen raus', S.normalizeTzKey('São Paulo') === 'saopaulo' && S.normalizeTzKey('New York, USA!') === 'newyorkusa' && S.normalizeTzKey('München') === 'munchen' && S.normalizeTzKey('Europe/Zurich') === 'europezurich');
  ok('TZ_CITY_MAP: Label + Alias + IANA-Name zeigen auf gleiche Zone', S.TZ_CITY_MAP['paris'] === 'Europe/Paris' && S.TZ_CITY_MAP['rom'] === 'Europe/Rome' && S.TZ_CITY_MAP['roma'] === 'Europe/Rome' && S.TZ_CITY_MAP['nyc'] === 'America/New_York' && S.TZ_CITY_MAP['sf'] === 'America/Los_Angeles' && S.TZ_CITY_MAP['teneriffa'] === 'Atlantic/Canary' && S.TZ_CITY_MAP['europezurich'] === 'Europe/Zurich' && S.TZ_CITY_LIST.length >= 50);
  ok('TZ_CITY_MAP stark erweitert: alle IANA-Zonen via Intl.supportedValuesOf (Ho Chi Minh, Ulan Bator …) + kuratierte Labels gewinnen bei Kollision', S.TZ_CITY_MAP['hochiminh'] === 'Asia/Ho_Chi_Minh' && S.TZ_CITY_MAP['ulanbator'] === 'Asia/Ulan_Bator' && ['Asia/Ulan_Bator', 'Asia/Ulaanbaatar'].indexOf(S.TZ_CITY_MAP['ulaanbaatar']) >= 0 && S.TZ_CITY_MAP['saigon'] === 'Asia/Ho_Chi_Minh' && S.TZ_CITY_MAP['buenosaires'] === 'America/Argentina/Buenos_Aires' && S.TZ_CITY_MAP['zurich'] === 'Europe/Zurich' && Object.keys(S.TZ_CITY_MAP).length > 400 && S.tzZoneList().length > 400);
  ok('parseTzInput mit Zonen-Städten: «Ho Chi Minh», «ulan bator», «Asia/Kolkata»', S.parseTzInput('Ho Chi Minh').tz === 'Asia/Ho_Chi_Minh' && S.parseTzInput('ulan bator').tz === 'Asia/Ulan_Bator' && S.parseTzInput('saigon').tz === 'Asia/Ho_Chi_Minh' && S.parseTzInput('Asia/Kolkata').tz === 'Asia/Kolkata' && S.parseTzInput('Yangon').tz === 'Asia/Yangon');
  ok('TZ_CITY_ALIASES mehrsprachig (de/en/fr/it/es): Venedig/Venice/Venise/Venezia, Genève/Ginevra, Copenhague, Pékin/Pechino, San Paolo, Islas Canarias/Îles Canaries/Isole Canarie, Le Cap, La Habana, Ciudad de México – Akzente/Gross egal', S.parseTzInput('Venedig').tz === 'Europe/Rome' && S.parseTzInput('Venise').tz === 'Europe/Rome' && S.parseTzInput('Venezia').tz === 'Europe/Rome' && S.parseTzInput('Genève').tz === 'Europe/Zurich' && S.parseTzInput('ginevra').tz === 'Europe/Zurich' && S.parseTzInput('Copenhague').tz === 'Europe/Copenhagen' && S.parseTzInput('Pékin').tz === 'Asia/Shanghai' && S.parseTzInput('Pechino').tz === 'Asia/Shanghai' && S.parseTzInput('San Paolo').tz === 'America/Sao_Paulo' && S.parseTzInput('Islas Canarias').tz === 'Atlantic/Canary' && S.parseTzInput('Îles Canaries').tz === 'Atlantic/Canary' && S.parseTzInput('isole canarie').tz === 'Atlantic/Canary' && S.parseTzInput('Le Cap').tz === 'Africa/Johannesburg' && S.parseTzInput('La Habana').tz === 'America/Havana' && S.parseTzInput('Ciudad de México').tz === 'America/Mexico_City' && S.parseTzInput('LISBOA').tz === 'Europe/Lisbon' && S.TZ_CITY_ALIASES.length >= 40);
  ok('US-Städte mit gemeinsamer Zone: Salt Lake City/SLC -> America/Denver, Portland/Las Vegas -> America/Los_Angeles, Minneapolis -> America/Chicago, Atlanta/Philadelphia -> America/New_York, Detroit -> America/Detroit, Tucson -> America/Phoenix, Ottawa -> America/Toronto, Calgary -> America/Edmonton', S.parseTzInput('Salt Lake City').tz === 'America/Denver' && S.parseTzInput('slc').tz === 'America/Denver' && S.parseTzInput('Portland').tz === 'America/Los_Angeles' && S.parseTzInput('Las Vegas').tz === 'America/Los_Angeles' && S.parseTzInput('Minneapolis').tz === 'America/Chicago' && S.parseTzInput('Atlanta').tz === 'America/New_York' && S.parseTzInput('Philadelphia').tz === 'America/New_York' && S.parseTzInput('Detroit').tz === 'America/Detroit' && S.parseTzInput('Tucson').tz === 'America/Phoenix' && S.parseTzInput('Ottawa').tz === 'America/Toronto' && S.parseTzInput('Calgary').tz === 'America/Edmonton' && S.parseTzInput('Denver').tz === 'America/Denver' && S.parseTzInput('Houston').tz === 'America/Chicago' && S.parseTzInput('Chicago').tz === 'America/Chicago');
  ok('sonne-mond.html: datalist enthält kuratierte Städte + alle IANA-Zonen (tzZoneList/supportedValuesOf, Etc/ und UTC ausgesondert)', ['function tzZoneList()', 'Intl.supportedValuesOf', "z.indexOf('Etc/') === 0", 'seen[normalizeTzKey(row[0])] = 1'].every(x => sm.indexOf(x) >= 0));
  ok('Lazy Loading: js/tz-cities.js enth\u00e4lt TZ_CITY_LIST + TZ_CITY_ALIASES (inkl. Salt Lake City), Hauptdatei l\u00e4dt sie NICHT inline, sondern per loadTzCities() -> createElement script js/tz-cities.js; buildTzMan on-demand (Fokus/Feld sichtbar), change-Handler l\u00e4dt zuerst nach', (function () { const tzf = path.join(__dirname, '..', 'js', 'tz-cities.js'); if (!fs.existsSync(tzf)) { return false; } const tz = fs.readFileSync(tzf, 'utf8'); return tz.indexOf('var TZ_CITY_LIST = [') >= 0 && tz.indexOf('var TZ_CITY_ALIASES = [') >= 0 && tz.indexOf("'Salt Lake City'") >= 0 && tz.indexOf('Kanarische Inseln') >= 0 && sm.indexOf('function loadTzCities(cb)') >= 0 && sm.indexOf("sc.src = 'js/tz-cities.js'") >= 0 && sm.indexOf('function tzCitiesLoaded()') >= 0 && sm.indexOf('function tzBuildCityMap()') >= 0 && sm.indexOf('var TZ_CITY_LIST = [') < 0 && sm.indexOf('var TZ_CITY_ALIASES = [') < 0 && sm.indexOf('function buildTzMan()') >= 0 && sm.indexOf("addEventListener('focus', function () { buildTzMan(); })") >= 0 && sm.indexOf('loadTzCities(function () {') >= 2; })());
  ok('Suche funktioniert weiterhin mit ausgelagerten Daten (ortSrc im Test-Eval): US-Staat, Land, Kanton', S.usStateToken('Springfield MA') === 'ma' && S.detectCountryToken('Zermatt Schweiz') === 'ch' && S.detectCountryToken('Küsnacht ZH') === 'ch' && S.buildSearchUrls('Zermatt Schweiz', 46.0, 7.7)[0].indexOf('countrycodes=ch') >= 0);
}

// --- 9. Sicherheits-Haertung (XSS-Escaping, Clickjacking, CSP, Counter) ---
{
  const pages = {
    'index.html': fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'),
    'notfallblatt.html': fs.readFileSync(path.join(__dirname, '..', 'notfallblatt.html'), 'utf8'),
    'gpx-reduce.html': fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8'),
    'sonne-mond.html': fs.readFileSync(path.join(__dirname, '..', 'sonne-mond.html'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8'),
    'koordinaten/index.html': fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8'),
    'koordinaten/datenschutz.html': fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8'),
  };
  const fb = fs.readFileSync(path.join(__dirname, '..', 'js', 'framebust.js'), 'utf8');
  ok('js/framebust.js: Clickjacking-Schutz (window.top !== window.self)', fb.indexOf('if (window.top !== window.self) { window.top.location.replace(window.self.location.href); }') >= 0);
  for (const name of Object.keys(pages)) {
    ok(name + ': Framebusting extern (js/framebust.js) + Referrer-Policy + Permissions-Policy + CSP-Meta', pages[name].indexOf('js/framebust.js') >= 0 && pages[name].indexOf('strict-origin-when-cross-origin') >= 0 && pages[name].indexOf('Permissions-Policy') >= 0 && pages[name].indexOf('geolocation=(self)') >= 0 && pages[name].indexOf('camera=()') >= 0 && pages[name].indexOf('Content-Security-Policy') >= 0);
  }
  ok('gpx-reduce.html: CSP self-only (Leaflet lokal) + tile.openstreetmap.org, kein frame-src, object-src none', (function () { const m = pages['gpx-reduce.html'].match(/Content-Security-Policy" content="([^"]*)"/); if (!m) { return false; } const c = m[1]; const hosts = (c.match(/https:\/\/[^\s;]+/g) || []).sort(); return c.indexOf("default-src 'self'") >= 0 && c.indexOf("script-src 'self'") >= 0 && !/script-src[^;]*unsafe-inline/.test(c) && c.indexOf("style-src 'self' 'unsafe-inline'") >= 0 && c.indexOf("img-src 'self' data: https://tile.openstreetmap.org") >= 0 && c.indexOf('frame-src') < 0 && c.indexOf('unpkg') < 0 && hosts.length === 1 && hosts[0] === 'https://tile.openstreetmap.org' && c.indexOf("object-src 'none'") >= 0 && c.indexOf("base-uri 'self'") >= 0; })());
  const sm2 = pages['sonne-mond.html'];
  ok('sonne-mond.html: escHtml in renderCoordInfo genutzt (kein partielles replace mehr)', sm2.indexOf('function escHtml(s)') >= 0 && sm2.indexOf('escHtml(state.name)') >= 0 && sm2.indexOf('state.name.replace(') < 0);
  const c1 = fs.readFileSync(path.join(__dirname, '..', 'counter.php'), 'utf8');
  const c2 = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'counter.php'), 'utf8');
  ok('counter.php: Key nur noch per POST (kein $_GET key, kein key= in URLs) + Login-Formular', c1.indexOf("isset($_POST['key'])") >= 0 && c1.indexOf("isset($_GET['key'])") < 0 && c1.indexOf('&amp;key=') < 0 && c1.indexOf('function counterViewForm') >= 0 && c1.indexOf("isset($_REQUEST['view'])") >= 0);
  ok('Datenschutz-Texte (datenschutz.js alle sechs Sprachen + datenschutz.html): Beispiel-URL ohne key=, stattdessen site=foto-theorie + Hinweis POST-Formular + site=Dateiname', (function () { const dj = fs.readFileSync(path.join(__dirname, '..', 'js', 'datenschutz.js'), 'utf8'); const dh = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8'); return dj.indexOf('key=...') < 0 && dh.indexOf('key=...') < 0 && (dj.match(/site=foto-theorie/g) || []).length === 6 && dh.indexOf('site=foto-theorie') >= 0 && dj.indexOf('POST-Formular') >= 0 && dh.indexOf('POST-Formular') >= 0; })());
  ok('Datenschutz: Geolokalisierung (s4li6) + vollstaendige localStorage-Liste (s5li6 hub.zuletzt, s5li7 sonneMond, s5li8 schrift) in allen 6 Sprachen + HTML-Fallback; alle data-i18n-Keys der Seite in allen 5 Sprachen vorhanden', (function () { const dj = fs.readFileSync(path.join(__dirname, '..', 'js', 'datenschutz.js'), 'utf8'); const dh = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8'); function cnt(hay, needle) { return hay.split(needle).length - 1; } var keys = ['s4li6', 's5li6', 's5li7', 's5li8']; if (!keys.every(function (k) { return cnt(dj, k + ':') === 6 && dh.indexOf('data-i18n="' + k + '"') >= 0; })) { return false; } if (dj.indexOf('Geolokalisierung') < 0 || dh.indexOf('Geolokalisierung') < 0) { return false; } if (cnt(dj, '<code>hub.zuletzt</code>') !== 6) { return false; } if (cnt(dj, '<code>sonneMond</code>') !== 6) { return false; } if (cnt(dj, '<code>schrift</code>') !== 6) { return false; } var uniq = {}; dh.split('data-i18n="').slice(1).forEach(function (part) { uniq[part.split('"')[0]] = true; }); return Object.keys(uniq).every(function (k) { return cnt(dj, k + ':') >= 6; }); })());
  ok('counter.php: COUNTER_DATA_DIR-Override (Daten optional ausserhalb Webroot)', c1.indexOf('const COUNTER_DATA_DIR') >= 0 && c1.indexOf("COUNTER_DATA_DIR !== '' ? COUNTER_DATA_DIR") >= 0);
  ok('counter.php: CSV-Formel-Injection-Schutz (trim + fuehrende = + - @ bekommen ein fuehrendes \')', c1.indexOf("in_array($v[0], array('=', '+', '-', '@'), true)") >= 0 && c1.indexOf('$v = "\'" . $v;') >= 0 && c1.indexOf('$v = trim($v);') >= 0 && c1.indexOf('/[\\x00-\\x1F\\x7F|]/') >= 0);
  ok('counter.php Kopien weiterhin byte-identisch', c1 === c2);
  ok('koordinaten/index.php: Security-Header (nosniff + Referrer-Policy + X-Frame-Options) + CSP-Meta (script-src self+unsafe-inline wegen Inline-Skripten, frame-src OSM, object-src none, base-uri, form-action) + referrer-Meta + Permissions-Policy + framebust.js im Head + OSM-Iframe sandbox=allow-scripts', (function () { const p = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.php'), 'utf8'); return p.indexOf("header('X-Content-Type-Options: nosniff')") >= 0 && p.indexOf("header('Referrer-Policy: strict-origin-when-cross-origin')") >= 0 && p.indexOf("header('X-Frame-Options: SAMEORIGIN')") >= 0 && p.indexOf('meta http-equiv="Content-Security-Policy"') >= 0 && p.indexOf("script-src 'self' 'unsafe-inline'") >= 0 && p.indexOf('frame-src https://www.openstreetmap.org') >= 0 && p.indexOf("object-src 'none'") >= 0 && p.indexOf('base-uri') >= 0 && p.indexOf('form-action') >= 0 && p.indexOf('meta name="referrer" content="strict-origin-when-cross-origin"') >= 0 && p.indexOf('Permissions-Policy') >= 0 && p.indexOf('src="../js/framebust.js"') >= 0 && p.indexOf('sandbox="allow-scripts"') >= 0; })());
  ok('js/hub.js: hub.zuletzt-Hrefs aus localStorage validiert (istErlaubterHref: kein Schema wie javascript:, kein .., keine Quotes; filter in ladeZuletzt + Guard in merke)', (function () { const h = fs.readFileSync(path.join(__dirname, '..', 'js', 'hub.js'), 'utf8'); return h.indexOf('function istErlaubterHref') >= 0 && h.indexOf('a.filter(istErlaubterHref)') >= 0 && h.indexOf('if (!istErlaubterHref(href)) { return; }') >= 0 && h.indexOf("h.indexOf('..') < 0") >= 0 && h.indexOf('/^[a-z0-9]') >= 0; })());
  ok('counter-data/index.html + koordinaten/counter-data/index.html als Guard vorhanden', fs.existsSync(path.join(__dirname, '..', 'counter-data', 'index.html')) && fs.existsSync(path.join(__dirname, '..', 'koordinaten', 'counter-data', 'index.html')));
  const root = pages['notfallblatt.html'];
  ok('notfallblatt.html: Leaflet lokal aus vendor/leaflet (js + css), kein CDN mehr', root.indexOf('<script src="vendor/leaflet/leaflet.js"') >= 0 && root.indexOf('<link rel="stylesheet" href="vendor/leaflet/leaflet.css">') >= 0 && root.indexOf('unpkg') < 0);
  {
    const smHtml = fs.readFileSync(path.join(__dirname, '..', 'sonne-mond.html'), 'utf8');
    const ixHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const nfHtml = fs.readFileSync(path.join(__dirname, '..', 'notfallblatt.html'), 'utf8');
    const cspSm = (smHtml.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
    const cspIx = (nfHtml.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
    ok('CSP hart: sonne-mond.html + notfallblatt.html script-src nur self, ohne unsafe-inline', cspSm.indexOf("script-src 'self'") >= 0 && !/script-src[^;]*unsafe-inline/.test(cspSm) && cspIx.indexOf("script-src 'self'") >= 0 && !/script-src[^;]*unsafe-inline/.test(cspIx) && cspIx.indexOf('unpkg') < 0 && cspSm.indexOf("style-src 'self' 'unsafe-inline'") >= 0);
    {
      const allPages = { 'sonne-mond.html': smHtml, 'index.html': ixHtml, 'notfallblatt.html': nfHtml, 'gpx-reduce.html': fs.readFileSync(path.join(__dirname, '..', 'gpx-reduce.html'), 'utf8'), 'koordinaten/index.html': fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8'), 'koordinaten/datenschutz.html': fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8') };
      const jsFiles = { 'sonne-mond.html': 'js/sonne-mond.js', 'index.html': 'js/hub.js', 'notfallblatt.html': 'js/app.js', 'gpx-reduce.html': 'js/gpx-reduce.js', 'koordinaten/index.html': 'js/koordinaten.js', 'koordinaten/datenschutz.html': 'js/datenschutz.js' };
      ok('ALLE 5 Seiten: CSP script-src ohne unsafe-inline + kein Inline-Script mehr + externes JS eingebunden', Object.keys(allPages).every(n => { const c = (allPages[n].match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || ''; return !/script-src[^;]*unsafe-inline/.test(c) && !/<script>\n/.test(allPages[n]) && (jsFiles[n] === null || allPages[n].indexOf('src="' + jsFiles[n] + '"') >= 0 || allPages[n].indexOf('src="../' + jsFiles[n] + '"') >= 0); }));
    }
    ok('keine Inline-Event-Handler (on*=) in sonne-mond.html und index.html', !/\son[a-z]{2,15}=/i.test(smHtml) && !/\son[a-z]{2,15}=/i.test(ixHtml) && !/\son[a-z]{2,15}=/i.test(nfHtml));
    const konvHtml = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8');
    ok('koordinaten: OSM-Iframe mit sandbox="allow-scripts"', konvHtml.indexOf('<iframe id="osmmap" class="map hidden" loading="lazy" sandbox="allow-scripts"') >= 0);
// --- 5c. Footer-Haftung "Verwendung auf eigene Gefahr" auf allen Seiten + Uebersetzungen ---
{
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const dePages = ['index.html', 'notfallblatt.html', 'koordinaten/index.html', 'sonne-mond.html', 'gpx-reduce.html', 'bokeh.html', 'foto-konv.html', 'js/koordinaten.js', 'js/texte-de.js'];
  ok('Haftung "eigene Gefahr" in allen de-Footern (index, koordinaten, sonne-mond, gpx-reduce + de-i18n)', dePages.every(f => rd(f).indexOf('eigene Gefahr') >= 0));
  ok('Haftung uebersetzt: fr/it/es/pt (index) + en/fr/it/es (konverter)', rd('js/texte-fr.js').indexOf('propres risques') >= 0 && rd('js/texte-it.js').indexOf('proprio rischio') >= 0 && rd('js/texte-es.js').indexOf('propia responsabilidad') >= 0 && rd('js/texte-pt.js').indexOf('conta e risco') >= 0 && rd('js/konv-texte-en.js').indexOf('own risk') >= 0 && rd('js/konv-texte-fr.js').indexOf('propres risques') >= 0 && rd('js/konv-texte-it.js').indexOf('proprio rischio') >= 0 && rd('js/konv-texte-es.js').indexOf('propia responsabilidad') >= 0);
  ok('gpx-reduce: Footer mit Haftung + Datenschutz-Link', rd('gpx-reduce.html').indexOf('eigene Gefahr') >= 0 && rd('gpx-reduce.html').indexOf('href="koordinaten/datenschutz.html"') >= 0);
  ok('Haftung neu formuliert: "Alle Angaben ohne Gewaehr – Verwendung auf eigene Gefahr" (de, alle Seiten)', ['index.html', 'notfallblatt.html', 'koordinaten/index.html', 'sonne-mond.html', 'gpx-reduce.html', 'bokeh.html', 'foto-konv.html', 'js/koordinaten.js', 'js/texte-de.js'].every(f => rd(f).indexOf('Alle Angaben ohne Gewähr – Verwendung auf eigene Gefahr') >= 0));
  ok('Suva-Hinweis NUR auf dem Notfallblatt (index.html + texte-de/fr/it/es/pt), nicht auf konverter/sonne-mond/gpx-reduce', rd('notfallblatt.html').indexOf('Suva-Vorgaben') >= 0 && rd('js/texte-de.js').indexOf('Suva-Vorgaben') >= 0 && rd('js/texte-fr.js').indexOf('(Suva)') >= 0 && rd('js/texte-it.js').indexOf('(Suva)') >= 0 && rd('js/texte-es.js').indexOf('(Suva)') >= 0 && rd('js/texte-pt.js').indexOf('(Suva)') >= 0 && rd('koordinaten/index.html').indexOf('Suva') < 0 && rd('sonne-mond.html').indexOf('Suva') < 0 && rd('gpx-reduce.html').indexOf('Suva') < 0);
}
      ok('Ordner js/ + css/: alle JS/CSS liegen in js/ bzw. css/; koordinaten/* referenzieren ../js/ (kein src="js/ mehr); koordinaten.js lädt ../js/konv-texte-*; root-Seiten js/ bzw. css/', (function () { const konvHtml2 = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8'); const dsHtml = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'datenschutz.html'), 'utf8'); const kj = fs.readFileSync(path.join(__dirname, '..', 'js', 'koordinaten.js'), 'utf8'); return konvHtml2.indexOf('src="js/') < 0 && konvHtml2.indexOf('src="../js/koordinaten.js"') >= 0 && konvHtml2.indexOf('src="../js/framebust.js"') >= 0 && dsHtml.indexOf('src="js/') < 0 && dsHtml.indexOf('src="../js/datenschutz.js"') >= 0 && kj.indexOf("'../js/konv-texte-'") >= 0 && fs.readdirSync(path.join(__dirname, '..', 'js')).every(f => f.endsWith('.js')) && fs.readdirSync(path.join(__dirname, '..', 'css')).every(f => f.endsWith('.css')); })());
ok('counter.php: Security-Header (nosniff, CSP default-src none, Referrer-Policy) in beiden Kopien', c1.indexOf("header('X-Content-Type-Options: nosniff')") >= 0 && c1.indexOf('Content-Security-Policy: default-src') >= 0 && c1.indexOf('counterSecurityHeaders();') >= 0 && c1 === c2);
  }
}

// --- 10. Lazy Loading (nur laden wenn gebraucht) ---
{
  const root = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const i18n = fs.readFileSync(path.join(__dirname, '..', 'js', 'polylingo.js'), 'utf8');
  ok('index.html: nur texte-de.js statisch, fr/it/es/pt NICHT mehr als <script src>', root.indexOf('js/texte-de.js') >= 0 && ['fr','it','es','pt'].every(l => root.indexOf('js/texte-' + l + '.js') < 0));
  ok('js/polylingo.js: ladeTexte() l\u00e4dt js/texte-<lang>.js on-demand (setzeSprache + Init bei gespeicherter Sprache)', i18n.indexOf('function ladeTexte(lang, cb)') >= 0 && i18n.indexOf("sc.src = 'js/texte-' + lang + '.js'") >= 0 && i18n.indexOf('ladeTexte(neu, function ()') >= 0 && i18n.indexOf("ladeTexte(sprache, function () { i18nAnwenden(); document.dispatchEvent(") >= 0);
  const konv2 = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'index.html'), 'utf8') + '\n/*JS*/\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'koordinaten.js'), 'utf8');
  ok('koordinaten/index.html: TEXTE inline nur noch de; en/fr/it/es/pt in js/konv-texte-*.js (lazy via ladeKonvTexte)', konv2.indexOf('  en: {') < 0 && konv2.indexOf('  fr: {') < 0 && konv2.indexOf('  es: {') < 0 && konv2.indexOf('  de: {') >= 0 && konv2.indexOf('function ladeKonvTexte(lang, cb)') >= 0 && konv2.indexOf("sc.src = '../js/konv-texte-' + lang + '.js'") >= 0 && konv2.indexOf("KONV_LANGS = ['de', 'en', 'fr', 'it', 'es', 'pt']") >= 0 && konv2.indexOf('ladeKonvTexte(lang, function () { applyLang(lang); })') >= 0 && ['en','fr','it','es','pt'].every(l => { const f = path.join(__dirname, '..', 'js', 'konv-texte-' + l + '.js'); return fs.existsSync(f) && fs.readFileSync(f, 'utf8').indexOf('window.TEXTE.' + l + ' = {') >= 0; }));
  const sm2 = fs.readFileSync(path.join(__dirname, '..', 'sonne-mond.html'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8');
  ok('sonne-mond.html: Ortssuche-Daten (US_STATES/EU_COUNTRIES/CH_CANTONS) nicht mehr inline, sondern js/ort-suche-data.js lazy (loadOrtData, Fokus auf #ort, searchOrt l\u00e4dt nach, Guards)', (function () { const f = path.join(__dirname, '..', 'js', 'ort-suche-data.js'); if (!fs.existsSync(f)) { return false; } const d = fs.readFileSync(f, 'utf8'); return d.indexOf('var US_STATES = {') >= 0 && d.indexOf('var EU_COUNTRIES = {') >= 0 && d.indexOf('var CH_CANTONS = {') >= 0 && sm2.indexOf('var US_STATES = {') < 0 && sm2.indexOf('var EU_COUNTRIES = {') < 0 && sm2.indexOf('var CH_CANTONS = {') < 0 && sm2.indexOf('function loadOrtData(cb)') >= 0 && sm2.indexOf("sc.src = 'js/ort-suche-data.js'") >= 0 && sm2.indexOf('function ortDataLoaded()') >= 0 && sm2.indexOf('loadOrtData(function () { searchOrt(q); })') >= 0 && sm2.indexOf("addEventListener('focus', function () { loadOrtData(") >= 0 && sm2.indexOf("typeof US_STATE_NAMES === 'undefined'") >= 0 && sm2.indexOf("typeof COUNTRY_ALIASES === 'undefined'") >= 0; })());
}


// --- 9. bokeh.html: Schärfentiefe & Bokeh ---
{
  const rdB = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const bkHtml = rdB('bokeh.html');
  const B = new Function(rdB('js/bokeh-linsen.js') + '\n' + rdB('js/bokeh.js') + '\nreturn { BOKEH_SENSORS, BOKEH_LINSEN, BOKEH_STOPS, cocMm, hyperfocalMm, dofNearMm, dofFarMm, blurMm, blurPx, fmtM, stopsFor };')();
  const FF = B.BOKEH_SENSORS[0];
  const cFF = B.cocMm(FF);
  ok('bokeh.html: CSP script-src self + framebust + externe JS/CSS, kein Inline-Script, kein externes connect-src', bkHtml.indexOf("script-src 'self'") >= 0 && bkHtml.indexOf('<script src="js/framebust.js">') >= 0 && bkHtml.indexOf('src="js/bokeh.js"') >= 0 && bkHtml.indexOf('src="js/bokeh-linsen.js"') >= 0 && bkHtml.indexOf('href="css/bokeh.css"') >= 0 && bkHtml.indexOf('<script>\n') < 0 && !/connect-src [^"]*http/.test(bkHtml));
  ok('bokeh.html: Markup (lens/sensor/ap/dist, scene, dofbar, dofOut) + Footer-Haftung + Links', ['id="lens"', 'id="sensor"', 'id="ap"', 'id="dist"', 'id="scene"', 'id="dofbar"', 'id="dofOut"', 'Alle Angaben ohne Gewähr – Verwendung auf eigene Gefahr', 'href="sonne-mond.html"', 'href="gpx-reduce.html"', 'href="koordinaten/datenschutz.html"'].every(x => bkHtml.indexOf(x) >= 0));
  ok('bokeh Physik: CoC FF ~0,0288 mm; H(50 mm, f/1.8, FF) ~48,2 m; DOF bei 2 m ~1,92–2,08 m; s>=H -> Infinity; blur 4 m @ 2 m ~0,356 mm; blurPx = blurMm * svgW/sensor.w; fmtM + stopsFor', Math.abs(cFF - 0.02884) < 0.0005 && Math.abs(B.hyperfocalMm(50, 1.8, cFF) - 48204) < 300 && Math.abs(B.dofNearMm(2000, 50, 1.8, cFF) - 1922) < 30 && Math.abs(B.dofFarMm(2000, 50, 1.8, cFF) - 2085) < 30 && B.dofFarMm(100000, 50, 1.8, cFF) === Infinity && Math.abs(B.blurMm(4000, 2000, 50, 1.8) - 0.356) < 0.01 && B.blurMm(2000, 2000, 50, 1.8) === 0 && Math.abs(B.blurPx(4000, 2000, 50, 1.8, FF, 800) - B.blurMm(4000, 2000, 50, 1.8) * 800 / 36) < 1e-9 && B.fmtM(48204) === '48,2 m' && B.fmtM(1922) === '1,92 m' && B.fmtM(Infinity) === '∞' && B.stopsFor({ n: 2.8 })[0] === 2.8 && B.stopsFor({ n: 2.8 }).indexOf(2) === -1);
  ok('bokeh DB: >=40 Optiken in Gruppen, eindeutige ids, f>0, 1<=n<=32, 5 Sensoren; bokeh.js mit DOM-Guard + pure Fns; sonne-mond verlinkt bokeh.html', B.BOKEH_LINSEN.length >= 40 && new Set(B.BOKEH_LINSEN.map(l => l.id)).size === B.BOKEH_LINSEN.length && B.BOKEH_LINSEN.every(l => typeof l.name === 'string' && typeof l.group === 'string' && l.f > 0 && l.n >= 1 && l.n <= 32) && B.BOKEH_SENSORS.length === 5 && B.BOKEH_SENSORS.every(s => s.w > 0 && s.h > 0 && s.id && s.name) && B.BOKEH_LINSEN.some(l => l.id === 'l2014' && l.f === 20 && l.n === 1.4) && B.BOKEH_LINSEN.some(l => l.id === 'l5018' && l.f === 50 && l.n === 1.8) && rdB('js/bokeh.js').indexOf("if (typeof document !== 'undefined')") >= 0 && rdB('sonne-mond.html').indexOf('href="bokeh.html"') >= 0);
}

// --- 9b. Mobil-Layout reitplatz.html + bokeh.html (Teil A: Touch-Ziele + Sticky-Foto, Teil B: Panel-Tabs) ---
{
  const rdm = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const rpH = rdm('reitplatz.html');
  const bkH = rdm('bokeh.html');
  const bkC = rdm('css/bokeh.css');
  const rpC = rdm('css/reitplatz.css');
  ok('Mobil Teil A: reitplatz.html + bokeh.html mit viewport-fit=cover; Foto-Karte .card.foto steht VOR den Regler-Karten (DOM-Reihenfolge)', [rpH, bkH].every(h => h.indexOf('width=device-width,initial-scale=1,viewport-fit=cover') >= 0 && h.indexOf('<div class="card foto">') >= 0 && h.indexOf('<div class="card foto">') < h.indexOf('<div class="card" data-mpanel=')));
  ok('Mobil Teil B: Panel-Tabs (0 JS) – 3 Radio-Inputs .mtab vor <header>, .mtabs-Leiste mit label[for], data-mpanel auf jeder Regler-Karte, mtab-lens vorselektiert', [rpH, bkH].every(h => (h.match(/<input class="mtab" type="radio" name="mpanel"/g) || []).length === 3 && h.indexOf('<input class="mtab" type="radio" name="mpanel" id="mtab-lens" checked>') >= 0 && h.indexOf('<div class="mtabs" role="group" aria-label="Bereich" data-i18n-aria="mTabAria">') >= 0 && (h.match(/data-mpanel="/g) || []).length === 3 && h.indexOf('<label for="mtab-blende" data-i18n="mTabBlende">') >= 0) && rpH.indexOf('id="mtab-fx"') >= 0 && rpH.indexOf('data-mpanel="fx"') >= 0 && bkH.indexOf('id="mtab-calc"') >= 0 && bkH.indexOf('data-mpanel="calc"') >= 0);
  ok('css/bokeh.css: Mobil-Breakpoints 600/480 px – 44-px-Touchziele (range/select/chk/label), Regler volle Breite + order:3, DoF-Balken 60 px + groessere Labels, .card.foto sticky unter der Navi, safe-area-Padding; Tabs per :checked ~ .card[data-mpanel] ein-/ausblenden, >600 px alles sichtbar', ['@media (max-width: 600px)', '@media (max-width: 480px)', '.ctl input[type=range] { height: 44px; margin: 0; }', '.ctl .chk { min-height: 44px;', '.ctl input[type=range] { flex: 1 1 100%; order: 3; }', '.dofbar { height: 60px; }', '.dofbar .mlab { top: 40px; font-size: .75rem; }', '.card.foto { position: sticky; top: calc(var(--navi-hoehe, 46px) + 2px); z-index: 3; }', '.card[data-mpanel] { display: none; }', '#mtab-lens:checked ~ .card[data-mpanel="lens"]', '.mtabs label { flex: 1 1 0; min-height: 44px;', '@media (min-width: 601px) {', '.mtab, .mtabs { display: none; }'].every(x => bkC.indexOf(x) >= 0));
  ok('css/reitplatz.css: Mobil – Brennweiten-Chips als Scroll-Streifen (nowrap + scroll-snap + 44 px), Foto-Auswahl 2 Spalten, Effekt-Kacheln 2 Spalten mit voll breiter Bewegungs-Zeile, 22-px-Checkboxen, Vergleichs-Griff 44 px, Titel-Illustration <=600 px weg; .ticks 0.75rem', ['.ticks { display:flex; justify-content:space-between; margin:3px 2px 0; padding:0 4px; font-size:.75rem;', '.chips { flex-wrap: nowrap; overflow-x: auto; scroll-snap-type: x proximity;', '.chip { flex: 0 0 auto; scroll-snap-align: start; min-height: 44px;', '.pchips { display: grid; grid-template-columns: 1fr 1fr;', '.pchip img { width: 100%; }', '.fxbox { display: grid; grid-template-columns: 1fr 1fr;', '.fxbox input[type="checkbox"] { width: 22px; height: 22px;', '.fxbox .ctl { grid-column: 1 / -1;', '.cmphandle { padding: 10px 14px; font-size: .9rem; min-width: 44px; min-height: 44px;', 'header.top .top-illu { display: none; }'].every(x => rpC.indexOf(x) >= 0));
  ok('i18n Mobil-Tabs: mTabLens/mTabBlende/mTabFx/mTabCalc/mTabAria in allen 5 Sprachdateien', ['js/texte-de.js', 'js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js'].every(f => ['mTabLens', 'mTabBlende', 'mTabFx', 'mTabCalc', 'mTabAria'].every(k => rdm(f).indexOf(k + ':') >= 0)));
}

// --- 9c. Mobil-Tauglichkeit aller Seiten (gemeinsame Basis + Seitenrand) ---
{
  const rdM = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const naviC = rdM('css/navi.css');
  const smC = rdM('css/sonne-mond.css');
  const stC = rdM('css/style.css');
  ok('Mobil-Basis css/navi.css: 44-px-Touchziele in der Navi-Leiste (A-/A/A+, Sprachwahl, Gruppen-Summary, Untermenue-Links, Suche); body-Padding wird NICHT mehr ueberschrieben (sonst 0 px Rand auf den Werkzeug-Seiten), safe-area liegt auf <navi>', ['@media (max-width: 640px)', '.navi-schrift button { min-width: 44px; min-height: 44px;', '.navi-sprache select { min-height: 44px;', '.navi-gruppe details > summary { min-height: 44px;', '.navi-untermenu a { min-height: 44px;', '.navi-brand { min-height: 44px;', 'navi { padding-top: env(safe-area-inset-top); padding-left: env(safe-area-inset-left);'].every(x => naviC.indexOf(x) >= 0) && naviC.indexOf('body { padding-left: env(safe-area-inset-left)') < 0);
  ok('Mobil-Basis: body-Padding der Werkzeug-Seiten mit max(16px, env(safe-area-inset-*)) + Bottom-Safe-Area (sonne-mond.css, ort-db-editor.css, gpx-reduce.html)', ['css/sonne-mond.css', 'css/ort-db-editor.css', 'gpx-reduce.html'].every(f => {
    const c = rdM(f);
    return c.indexOf('padding:0 max(16px, env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left))') >= 0;
  }));
  ok('Mobil css/sonne-mond.css + css/style.css: 640-px-Block mit 44-px-Zielen (button/select/range/chip), Tabellen-Scroll (.tabscroll, .ft-table, .wetter-box table); sonne-mond.html hat .tabscroll um #times, dltab-Wrapper scrollt auch waagerecht', ['@media (max-width: 640px)', ':where(button, .btn) { min-height: 44px; }', '.sliderrow input[type=range] { height: 44px;', '.tabscroll { overflow-x: auto;'].every(x => smC.indexOf(x) >= 0) && ['@media (max-width: 640px)', 'input[type=range] { height: 44px;', '.ft-table, .wetter-box table { display: block; overflow-x: auto; }'].every(x => stC.indexOf(x) >= 0) && rdM('sonne-mond.html').indexOf('<div class="tabscroll">') >= 0 && rdM('js/sonne-mond.js').indexOf('max-height:340px;overflow:auto') >= 0);
  ok('Mobil Seite fuer Seite: jede Seite hat in ihrem CSS-Bundle (eigene CSS + inline <style>) mindestens einen Breiten-Breakpoint', (function () {
    const pages = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html') || f === 'index.php').map(f => 'koordinaten/' + f));
    const ohne = pages.filter(f => {
      const c = rdM(f);
      let txt = (c.match(/<style[\s\S]*?<\/style>/g) || []).join('\n');
      (c.match(/href="([^"]*\.css[^"]*)"/g) || []).forEach(h => {
        const rel = h.slice(6, -1).split('?')[0];
        if (/^https?:/.test(rel)) { return; }
        const p = path.join(__dirname, '..', path.dirname(f), rel);
        if (fs.existsSync(p)) { txt += rdM(path.join(path.dirname(f), rel)); }
      });
      return !/@media\s*\(max-width/.test(txt);
    });
    if (ohne.length) { console.log('    ohne Breakpoint: ' + ohne.join(', ')); }
    return pages.length >= 30 && ohne.length === 0;
  })());
}

// --- 10. Hub index.html (Uebersicht aller Tools) ---
{
  const rdH = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const hub = rdH('index.html');
  const hubJs = rdH('js/hub.js');
  const hubCss = rdH('css/hub.css');
  const form = rdH('notfallblatt.html');
  const cspHub = (hub.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
  const cardHrefs = ['notfallblatt.html', 'koordinaten/', 'gpx-reduce.html', 'sonne-mond.html', 'bokeh.html', 'ort-db-editor.html', 'koordinaten/datenschutz.html'];
  ok('Hub index.html: 7 Kacheln mit allen Zielen + CTA auf notfallblatt.html + Suche #hubSuche/#hubLeer + Zuletzt #hubZuletztWrap/#hubZuletzt + CSP self-only (kein unpkg, kein unsafe-inline) + framebust + externe JS/CSS + kein Inline-Script/on*-Handler', cardHrefs.every(h => hub.indexOf('href="' + h + '"') >= 0) && hub.indexOf('class="btn btn-primary hub-cta" href="notfallblatt.html"') >= 0 && hub.indexOf('id="hubSuche"') >= 0 && hub.indexOf('id="hubLeer"') >= 0 && hub.indexOf('id="hubZuletztWrap"') >= 0 && hub.indexOf('id="hubZuletzt"') >= 0 && cspHub.indexOf("script-src 'self'") >= 0 && !/script-src[^;]*unsafe-inline/.test(cspHub) && hub.indexOf('unpkg.com') < 0 && hub.indexOf('src="js/framebust.js"') >= 0 && hub.indexOf('src="js/hub.js"') >= 0 && hub.indexOf('src="js/texte-de.js"') >= 0 && hub.indexOf('href="css/style.css"') >= 0 && hub.indexOf('href="css/hub.css"') >= 0 && hub.indexOf('<script>\n') < 0 && !/\son[a-z]{2,15}=/i.test(hub));
  ok('Hub: Haftung de inline + data-i18n hubKeys + datenschutzLink + GitHub aktiv, ZIP kommentiert im Footer', hub.indexOf('Alle Angaben ohne Gew\u00e4hr \u2013 Verwendung auf eigene Gefahr') >= 0 && ['hubTitel','hubCta','hubZuletzt','hubGrpEinsatz','hubGrpFoto','hubGrpSonst','hubC1t','hubC1d','hubC7t','hubC7d','hubFooter'].every(k => hub.indexOf('data-i18n="' + k + '"') >= 0) && hub.indexOf('data-i18n-ph="hubSuchePh"') >= 0 && hub.indexOf('data-i18n="datenschutzLink"') >= 0 && hub.indexOf('rel="noopener">GitHub</a>') >= 0 && hub.indexOf('<!-- ZIP-Download ausgeblendet: <a href="https://github.com/Salzundpfeffer34/notfallblatt-motorsaege/archive/refs/heads/main.zip"') >= 0);
  ok('Footer: ZIP-Download-Link auf allen 9 Seiten mit <fuss fuss> als HTML-Kommentar deaktiviert', ['index.html','notfallblatt.html','sonne-mond.html','bokeh.html','reitplatz.html','gpx-reduce.html','ort-db-editor.html','koordinaten/index.html','koordinaten/datenschutz.html'].every(f => rdH(f).indexOf('<!-- ZIP-Download ausgeblendet: <a href="https://github.com/Salzundpfeffer34/notfallblatt-motorsaege/archive/refs/heads/main.zip"') >= 0));
  ok('js/hub.js + css/hub.css: Suche filtert .hub-card + section.hub-sec + hubLeer, Zuletzt localStorage hub.zuletzt (max 5 via slice(0, MAX), Klick auf .hub-card/.hub-cta), Titel hubTitel + spracheGeaendert; CSS Grid/Karten/Chips', hubJs.indexOf("getElementById('hubSuche')") >= 0 && hubJs.indexOf('.hub-card') >= 0 && hubJs.indexOf('section.hub-sec') >= 0 && hubJs.indexOf('hub.zuletzt') >= 0 && hubJs.indexOf('slice(0, MAX)') >= 0 && hubJs.indexOf('.hub-card, .hub-cta') >= 0 && hubJs.indexOf("t('hubTitel')") >= 0 && hubJs.indexOf('spracheGeaendert') >= 0 && hubCss.indexOf('.hub-grid') >= 0 && hubCss.indexOf('.hub-card') >= 0 && hubCss.indexOf('.hub-chip') >= 0);
  ok('Hub i18n: 27 hub*/btnUebersicht-Keys in texte-de/fr/it/es/pt', ['js/texte-de.js','js/texte-fr.js','js/texte-it.js','js/texte-es.js','js/texte-pt.js'].every(f => { const t2 = rdH(f); return ['btnUebersicht','hubTitel','hubUntertitel','hubCta','hubHeroSub','hubSuchePh','hubLeer','hubZuletzt','hubGrpEinsatz','hubGrpFoto','hubGrpSonst','hubC1t','hubC1d','hubC2t','hubC2d','hubC3t','hubC3d','hubC4t','hubC4d','hubC5t','hubC5d','hubC6t','hubC6d','hubC7t','hubC7d','hubFooter'].every(k => t2.indexOf(k + ':') >= 0); }));
  ok('Hub: GPX-Karte data-kw deckt auch die Label-Begriffe der gpx-reduce-Seite ab (start ziel anfang ende benannte waypoints namen höhe ele zeit time rte exportieren navigation gaia toleranz 50 250)', (function () { const m = hub.match(/href="gpx-reduce\.html" data-kw="([^"]*)"/); return !!m && ['start','ziel','anfang','ende','benannte','waypoints','namen','höhe','ele','zeit','time','rte','exportieren','navigation','gaia','toleranz','50','250'].every(k => m[1].toLowerCase().indexOf(k) >= 0); })());
  ok('Notfallblatt notfallblatt.html intakt (einsatzSelect, Leaflet lokal) + Zurueck-Link btnUebersicht auf index.html; alle Tool-Seiten verlinken den Hub', form.indexOf('id="einsatzSelect"') >= 0 && form.indexOf('vendor/leaflet/leaflet.js') >= 0 && form.indexOf('data-i18n="btnUebersicht"') >= 0 && form.indexOf('href="index.html"') >= 0 && rdH('sonne-mond.html').indexOf('href="index.html"') >= 0 && rdH('gpx-reduce.html').indexOf('href="index.html"') >= 0 && rdH('bokeh.html').indexOf('href="index.html"') >= 0 && rdH('koordinaten/index.html').indexOf('href="../index.html"') >= 0 && rdH('koordinaten/datenschutz.html').indexOf('href="../index.html"') >= 0 && rdH('ort-db-editor.html').indexOf('href="index.html"') >= 0);
}

// --- 5b2. css/foto-theorie.css: Dark Mode fuer die 8 Theorie-/Foto-Seiten ---
{
  const ftCss = fs.readFileSync(path.join(__dirname, '..', 'css', 'foto-theorie.css'), 'utf8');
  const darkTeil = ohneGate(ftCss.slice(ftCss.indexOf(':root[data-theme="dark"]')));
  ok('css/foto-theorie.css: Dark-Block hellt keine Flaechen auf (hero, card, iris, rez, chips, tag, Tooltip, histo-Status)', darkTeil.length > 0
    && ftCss.indexOf(':root[data-theme="dark"]') >= 0
    && darkTeil.indexOf('.ft-hero { background: linear-gradient(135deg, #26282a 0%, #1f2124 100%); }') >= 0
    && darkTeil.indexOf('.ft-card, .ft-iris, .ft-rez-fig { background: #26282a; }') >= 0
    && darkTeil.indexOf('.ft-iris-werte > div, .ft-table tbody tr:hover { background: #2f3237; }') >= 0
    && darkTeil.indexOf('.ft-tip-box { background: #ececec; color: #141519; }') >= 0
    && darkTeil.indexOf('.ft-histo-status.warn { background: #3a2224;') >= 0);
  const ftSeiten = ['foto-theorie.html', 't-stop.html', 'weissabgleich.html', 'belichtungsmessung.html', 'fokus.html', 'blitz-verschluss.html', 'komposition.html', 'raw-jpeg.html'];
  ok('8 Foto-/Theorie-Seiten laden css/foto-theorie.css (Dark-Block greift auf allen) und haben keine Inline-Hintergruende', ftSeiten.every(f => {
    const h = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    return h.indexOf('css/foto-theorie.css') >= 0 && h.indexOf('<style') < 0 && h.indexOf('style="background') < 0;
  }));
}


// --- 5b3. Dark-Mode-Audit: keine harte helle Flaeche ohne Dark-Override ---
{
  const LIGHT = /#(fff|ffffff|fafaf8|fbfbf9|f7f7f5|f4f4f2|eef4f9|f2f6fa|e9e9e5|fffdf7|fdecea|e5f4e5|fbe3e0|fef2f2)\b/i;
  const erlaubt = ['.ft-histo > svg', '.hub-flash'];
  const dateien = ['foto-theorie.css', 'sonne-mond.css', 'bokeh.css', 'foto-konv.css', 'reitplatz.css', 'gefahrenermittlung.css', 'koordinaten-lernen.css', 'ort-db-editor.css', 'hub.css'];
  function blockBody(css, start) {
    const i = css.indexOf('{', start);
    let depth = 0;
    for (let j = i; j < css.length; j++) {
      if (css[j] === '{') { depth++; }
      else if (css[j] === '}') { depth--; if (depth === 0) { return css.slice(i + 1, j); } }
    }
    return '';
  }
  function regeln(txt) {
    const out = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(txt))) { out.push([m[1], m[2]]); }
    return out;
  }
  const offen = [];
  for (const name of dateien) {
    const css = fs.readFileSync(path.join(__dirname, '..', 'css', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const dark = new Set();
    regeln(css).forEach(r => {
      r[0].split(',').forEach(x => { if (x.indexOf(':root[data-theme="dark"]') >= 0) { dark.add(ohneGate(x).trim()); } });
    });
    regeln(css).forEach(r => {
      const sel = r[0].trim();
      if (sel.indexOf('data-theme="dark"') >= 0 || sel.startsWith('@')) { return; }
      const hell = r[1].split(';').some(d => {
        const dekl = d.trim().toLowerCase();
        return dekl.startsWith('background') && dekl.indexOf('var(') < 0 && LIGHT.test(dekl);
      });
      if (!hell) { return; }
      sel.split(',').map(x => x.trim()).filter(Boolean).forEach(x => {
        if (!dark.has(x) && erlaubt.indexOf(x) < 0) { offen.push(name + ': ' + x); }
      });
    });
  }
  ok('Dark-Mode-Audit: jede hart kodierte helle Flaeche in den Seiten-CSS hat einen Dark-Override (Ausnahme: Diagramm-Canvas) -> ' + (offen.length === 0 ? 'ok' : offen.join(' | ')), offen.length === 0);
}

// --- 11. foto-konv.html: Foto-Konverter (eigene Seite; Drag&Drop, EXIF-GPS, Format + Groesse) ---
{
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const fkHtml = rd('foto-konv.html');
  const smHtml = rd('sonne-mond.html');
  const exifSrc = rd('js/exif-gps.js');
  const bkSrc = rd('js/bild-konv.js');
  const fkCss = rd('css/foto-konv.css');
  const csp = (fkHtml.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
  ok('foto-konv.html: eigene Seite mit framebust + navi + externen Skripten/CSS, CSP script-src self (kein unsafe-inline) + img-src blob:, kein Inline-Script/on*-Handler, Haftung + Links', ['js/framebust.js', 'js/navi.js', 'src="js/exif-gps.js"', 'src="js/bild-konv.js"', 'href="css/sonne-mond.css"', 'href="css/foto-konv.css"', 'href="css/navi.css"', 'Permissions-Policy', 'strict-origin-when-cross-origin', 'eigene Gefahr', 'href="sonne-mond.html"', 'href="index.html"', 'href="koordinaten/datenschutz.html"'].every(x => fkHtml.indexOf(x) >= 0) && csp.indexOf("script-src 'self'") >= 0 && !/script-src[^;]*unsafe-inline/.test(csp) && csp.indexOf("img-src 'self' data: blob:") >= 0 && fkHtml.indexOf('<script>\n') < 0 && !/\son[a-z]{2,15}=/i.test(fkHtml));
  ok('foto-konv.html: Konverter-Karte mit allen IDs (inkl. Zuruecksetzen #bkReset + GPS-Feld #bkGpsVal) + accept RAW-Endungen + Modi/Formate im Markup', ['id="bkCard"', 'id="bkDrop"', 'id="bkFile"', 'id="bkFormat"', 'id="bkMode"', 'id="bkW"', 'id="bkH"', 'id="bkGo"', 'id="bkReset"', 'id="bkGpsBtn"', 'id="bkGpsVal"', 'id="bkGpsRow"', 'id="bkDl"', 'GPS (WGS84 Dezimal)', 'readonly', 'Zurücksetzen', 'value="original"', 'value="prop"', 'value="free"', 'value="image/jpeg"', 'value="image/png"', 'value="image/webp"', 'Proportional', 'Frei'].every(x => fkHtml.indexOf(x) >= 0) && (function () { const m = fkHtml.match(/id="bkFile" accept="([^"]*)"/); return !!m && m[1].indexOf('image/*') >= 0 && ['.arw', '.cr2', '.cr3', '.nef', '.rw2', '.raf', '.orf', '.dng', '.tif', '.heic'].every(e => m[1].indexOf(e) >= 0); })());
  ok('sonne-mond.html: Konverter ausgelagert (keine bk-IDs, kein bild-konv-Skript, CSP img-src ohne blob:), aber Verlinkung auf foto-konv.html', !/id="bk[A-Z]/.test(smHtml) && smHtml.indexOf('src="js/bild-konv.js"') < 0 && (smHtml.match(/Content-Security-Policy" content="([^"]*)"/) || [])[1].indexOf("img-src 'self' data:;") >= 0 && smHtml.indexOf('href="foto-konv.html"') >= 0);
  ok('js/exif-gps.js: standalone ladbar; exifGps RW2 + JPEG/EXIF + XMP; parseExifTimeStr', (function () {
    const G = new Function(exifSrc + '\nreturn { exifGps: exifGps, exifGpsXmp: exifGpsXmp, xmpGps: xmpGps, parseExifTimeStr: parseExifTimeStr };')();
    const r1 = G.exifGps(toAB(buildIfd(0x55, 0x00, 47, 22, 36.8, 'N', 8, 32, 30.1, 'E')));
    const r2 = G.exifGps(toAB(jpegWrap(Buffer.concat([Buffer.from('Exif\0\0', 'binary'), buildIfd(0x2A, 0x00, 47, 22, 36.8, 'N', 8, 32, 30.1, 'E')]))));
    const xmp = '<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="47.376895" exif:GPSLongitude="8.541694"/></rdf:RDF></x:xmpmeta>';
    const r3 = G.exifGps(toAB(jpegWrap(Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'binary'), Buffer.from(xmp, 'utf8')]))));
    return !!r1 && near(r1.lat, 47.3768889, 1e-4) && near(r1.lon, 8.5416944, 1e-4)
      && !!r2 && near(r2.lat, 47.3768889, 1e-4) && near(r2.lon, 8.5416944, 1e-4)
      && !!r3 && near(r3.lat, 47.376895, 1e-6) && near(r3.lon, 8.541694, 1e-6)
      && G.parseExifTimeStr('2026:11:20 14:03:05') === Date.UTC(2026, 10, 20, 14, 3, 5)
      && G.parseExifTimeStr('kaputt') === null;
  })());
  ok('js/bild-konv.js: DOM-Guard, Drop/Dragover/Change, exifGps erste 256 KB, createImageBitmap + eingebettetes JPEG (SOI/EOI), canvas.toBlob Format+Qualitaet, prop/free, Download, GPS-Link sonne-mond.html?lat&lon&datum, Reset (#bkReset: resetAll, revoke, hidden, Default-Werte)', ["getElementById('bkDrop')", "exifGps(buf.slice(0, 262144))", 'function findEmbeddedJpegs(', 'createImageBitmap', 'canvas.toBlob', 'function targetDims(', "'prop'", "'free'", 'URL.createObjectURL', 'URL.revokeObjectURL', "'sonne-mond.html?lat='", 'gpsBtn.href', 'function dateStrLocal(', 'function resetAll(', "$('bkReset')", "resetBtn.addEventListener('click', resetAll)", "addEventListener('drop'", "addEventListener('dragover'", 'function bereinigeName(', 'bereinigeName(cur.name', 'function tiffJpegSegments(', 'tiffJpegSegments(buf).concat(findEmbeddedJpegs(buf))', 'cands.slice(0, 60)', 'function exifDims(', 'function makePlaceholder(', 'placeholder: true', 'goBtn.disabled = !!cur.placeholder', 'tiffBitmap(file, buf).then', 'r || makePlaceholder(file, buf)', "$('bkGpsVal')", 'gpsValEl.value = g.lat.toFixed(6)', "gpsRow.classList.remove('hidden')", 'function curParams(', 'function renderToBlob(', 'function refreshHint(', 'function scheduleEstimate(', 'estCache', "ca. ' + fmtBytes(estCache.blob.size)", 'wird berechnet', 'finish(estCache.blob)'].every(x => bkSrc.indexOf(x) >= 0));
  ok('foto-konv.html: Live-Dateigroesse – Qualitaets-Label nennt live-Hinweis, #bkSizeHint vorhanden', fkHtml.indexOf('Dateigrösse live im Hinweis') >= 0 && fkHtml.indexOf('id="bkSizeHint"') >= 0);
  ok('foto-konv.html: Footer (fuss fuss) mit GitHub-Link im fuss-links wie auf den anderen Seiten', fkHtml.indexOf('<fuss fuss>') >= 0 && fkHtml.indexOf('<span><a href="https://github.com/Salzundpfeffer34/notfallblatt-motorsaege" target="_blank" rel="noopener">GitHub</a></span>') >= 0);
  ok('foto-konv.html: Drag&Drop-Label gekuerzt auf "Foto hierher ziehen oder klicken" (HTML + fkDrop in de/fr/it/es/pt, RAW-Langtext raus)', fkHtml.indexOf('Foto hierher ziehen oder klicken</span>') >= 0 && fkHtml.indexOf('Sony ARW') < 0 && ['js/texte-de.js','js/texte-fr.js','js/texte-it.js','js/texte-es.js','js/texte-pt.js'].every(f => { const m = rd(f).match(/fkDrop: "([^"]*)"/); return !!m && m[1].length < 60 && m[1].indexOf('ARW') < 0; }));
  ok('foto-konv.html: eigenes Favicon img/foto-konv.svg (SVG, viewBox 0 0 200 200, wie sonne-mond.svg)', (function () { const ic = rd('img/foto-konv.svg'); return fkHtml.indexOf('<link rel="icon" type="image/svg+xml" href="img/foto-konv.svg">') >= 0 && ic.indexOf('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">') === 0 && ic.indexOf('stroke="#33362f"') >= 0; })());
  const fotoSeiten = ['foto-theorie.html','t-stop.html','weissabgleich.html','belichtungsmessung.html','fokus.html','blitz-verschluss.html','komposition.html','raw-jpeg.html','bokeh.html'];
  ok('9 Fotoseiten verlinken eigenes SVG-Favicon img/foto-theorie.svg (Blende), Navi-Icons bleiben motorsaege.svg', fotoSeiten.every(p => { const h = rd(p); return h.indexOf('<link rel="icon" type="image/svg+xml" href="img/foto-theorie.svg">') >= 0 && h.indexOf('src="img/motorsaege.svg"') >= 0; }) && fs.existsSync(path.join(__dirname, '..', 'img', 'foto-theorie.svg')));
  ok('foto-konv.html: Zielfilegroesse-Feld #bkTargetKB im Markup', fkHtml.indexOf('id="bkTargetKB"') >= 0 && fkHtml.indexOf('Zielfilegrösse in KB') >= 0 && fkHtml.indexOf('Qualität wird errechnet') >= 0);
  ok('js/bild-konv.js: Zielfilegroesse – targetBytes/findQualityBlob (binaere Suche), Slider setzt Zielfeld zurueck, goBtn nutzt Suche, Reset leitet Feld', ["targetEl = $('bkTargetKB')", 'function targetBytes(', 'function findQualityBlob(', 'targetBytes() > 0', 'findQualityBlob(tb)', "targetEl.value = '';", 'tkb * 1024'].every(x => bkSrc.indexOf(x) >= 0));
  ok('js/bild-konv.js: tiffJpegSegments findet JPEG-Segmente via Strips 0x0111/0x0117, SubIFD 0x8769 (0x0201/0x0202) und IFD1 (0x002E); exifDims liest 0x0100/0x0101', (function () {
    const m1 = bkSrc.match(/function tiffJpegSegments[\s\S]*?\n    \}\n/);
    const m2 = bkSrc.match(/function exifDims[\s\S]*?\n    \}\n/);
    if (!m1 || !m2) { return false; }
    const F = new Function(m1[0] + '\n' + m2[0] + '\nreturn { tiffJpegSegments: tiffJpegSegments, exifDims: exifDims };')();
    function fakeJpeg(n) { const b = Buffer.alloc(n, 0x11); b.writeUInt16BE(0xFFD8, 0); b.writeUInt16BE(0xFFE0, 2); b.writeUInt16BE(16, 4); b.writeUInt16BE(0xFFDA, 20); b.writeUInt16BE(8, 22); b.writeUInt16BE(0xFFD9, n - 2); return b; }
    const buf = Buffer.alloc(3700, 0x22);
    buf.write('II', 0, 'ascii'); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(8, 4);
    buf.writeUInt16LE(5, 8);                                   // IFD0: 5 Eintraege
    buf.writeUInt16LE(0x0100, 10); buf.writeUInt16LE(4, 12); buf.writeUInt32LE(1, 14); buf.writeUInt32LE(6000, 18);
    buf.writeUInt16LE(0x0101, 22); buf.writeUInt16LE(4, 24); buf.writeUInt32LE(1, 26); buf.writeUInt32LE(4000, 30);
    buf.writeUInt16LE(0x8769, 34); buf.writeUInt16LE(4, 36); buf.writeUInt32LE(1, 38); buf.writeUInt32LE(200, 42);
    buf.writeUInt16LE(0x0111, 46); buf.writeUInt16LE(4, 48); buf.writeUInt32LE(1, 50); buf.writeUInt32LE(1000, 54);
    buf.writeUInt16LE(0x0117, 58); buf.writeUInt16LE(4, 60); buf.writeUInt32LE(1, 62); buf.writeUInt32LE(1000, 66);
    buf.writeUInt32LE(300, 70);                                 // next IFD -> 300
    buf.writeUInt16LE(2, 200);                                  // SubIFD @200: 2 Eintraege
    buf.writeUInt16LE(0x0201, 202); buf.writeUInt16LE(4, 204); buf.writeUInt32LE(1, 206); buf.writeUInt32LE(2000, 210);
    buf.writeUInt16LE(0x0202, 214); buf.writeUInt16LE(4, 216); buf.writeUInt32LE(1, 218); buf.writeUInt32LE(800, 222);
    buf.writeUInt32LE(0, 226);
    buf.writeUInt16LE(1, 300);                                  // IFD1 @300: 1 Eintrag
    buf.writeUInt16LE(0x002E, 302); buf.writeUInt16LE(7, 304); buf.writeUInt32LE(600, 306); buf.writeUInt32LE(3000, 310);
    buf.writeUInt32LE(0, 314);
    fakeJpeg(1000).copy(buf, 1000);
    fakeJpeg(800).copy(buf, 2000);
    fakeJpeg(600).copy(buf, 3000);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const segs = F.tiffJpegSegments(ab);
    const dims = F.exifDims(ab);
    return segs.some(s => s[0] === 1000 && s[1] === 1000)
      && segs.some(s => s[0] === 2000 && s[1] === 800)
      && segs.some(s => s[0] === 3000 && s[1] === 600)
      && segs.length === 3
      && dims && dims.w === 6000 && dims.h === 4000;
  })());
  ok('js/bild-konv.js: tiffJpegSegments findet eingebettetes JPEG in synthetischem RW2 (Tag 0x002E JpgFromRaw); generischer SOI/EOI-Scan ebenfalls', (function () {
    const m1 = bkSrc.match(/function tiffJpegSegments[\s\S]*?\n    \}\n/);
    const m2 = bkSrc.match(/function findEmbeddedJpegs[\s\S]*?\n    \}/);
    if (!m1 || !m2) { return false; }
    const F = new Function(m1[0] + '\n' + m2[0] + '\nreturn { tiffJpegSegments: tiffJpegSegments, findEmbeddedJpegs: findEmbeddedJpegs };')();
    function fakeJpeg(n) { const b = Buffer.alloc(n, 0x11); b.writeUInt16BE(0xFFD8, 0); b.writeUInt16BE(0xFFE0, 2); b.writeUInt16BE(16, 4); b.writeUInt16BE(0xFFDA, 20); b.writeUInt16BE(8, 22); b.writeUInt16BE(0xFFD9, n - 2); return b; }
    const jpg = fakeJpeg(5000);
    const rw2 = Buffer.alloc(64 + jpg.length + 16, 0x22);
    rw2.write('II', 0, 'ascii'); rw2.writeUInt8(0x55, 2); rw2.writeUInt8(0, 3); rw2.writeUInt32LE(8, 4);
    rw2.writeUInt16LE(1, 8);
    rw2.writeUInt16LE(0x002E, 10); rw2.writeUInt16LE(7, 12); rw2.writeUInt32LE(jpg.length, 14); rw2.writeUInt32LE(64, 18);
    rw2.writeUInt32LE(0, 22);
    jpg.copy(rw2, 64);
    const ab = rw2.buffer.slice(rw2.byteOffset, rw2.byteOffset + rw2.byteLength);
    const segs = F.tiffJpegSegments(ab);
    const scan = F.findEmbeddedJpegs(ab);
    const dv = new DataView(ab);
    return segs.length === 1 && segs[0][0] === 64 && segs[0][1] === jpg.length
      && dv.getUint16(64) === 0xFFD8
      && scan.some(s => s[0] === 64 && s[1] === 64 + jpg.length);
  })());
  ok('js/tiff-decode.js + Wiring: Datei vorhanden, foto-konv.html laedt js/tiff-decode.js vor js/bild-konv.js, sw.js-Precache enthaelt es, bild-konv.js nutzt decodeTiffUncompressed in tiffBitmap() vor makePlaceholder, i18n fkjTiffSrc/fkStrongTiff/fkLiTiff in allen 5 Sprachen + Hint im Markup', (function () {
    const td = rd('js/tiff-decode.js');
    const i1 = fkHtml.indexOf('src="js/tiff-decode.js"'), i2 = fkHtml.indexOf('src="js/bild-konv.js"');
    return td.indexOf('function decodeTiffUncompressed(buf)') >= 0
      && i1 >= 0 && i2 > i1
      && rd('sw.js').indexOf("'js/tiff-decode.js'") >= 0
      && bkSrc.indexOf('function tiffBitmap(') >= 0
      && bkSrc.indexOf('decodeTiffUncompressed(buf)') >= 0
      && bkSrc.indexOf('tiffBitmap(file, buf).then') >= 0 && bkSrc.indexOf('return r || makePlaceholder(file, buf);') >= 0
      && ['js/texte-de.js','js/texte-fr.js','js/texte-it.js','js/texte-es.js','js/texte-pt.js'].every(f => { const s = rd(f); return s.indexOf('fkjTiffSrc:') >= 0 && s.indexOf('fkStrongTiff:') >= 0 && s.indexOf('fkLiTiff:') >= 0; })
      && fkHtml.indexOf('data-i18n="fkStrongTiff"') >= 0 && fkHtml.indexOf('data-i18n="fkLiTiff"') >= 0;
  })());
  ok('js/tiff-decode.js funktional: unkomprimiertes 8-bit-RGB-TIFF 2x2 (Pixel exakt), Graustufen + Weiss=0-Invertierung, 16-bit (High-Byte), 2 Streifen; Compression=5 / kaputt -> null', (function () {
    const dec = new Function(rd('js/tiff-decode.js') + '\nreturn decodeTiffUncompressed;')();
    function buildTiff(w, h, spp, photo, bits, comp, rowsPerStrip, stripLens, pix) {
      const n = 10, ifdOff = 8, dataOff = ifdOff + 2 + n * 12 + 4;
      const pixOff = dataOff, arrOff = pixOff + pix.length, k = stripLens.length;
      const b = Buffer.alloc(arrOff + k * 4);
      b.write('II', 0, 'ascii'); b.writeUInt16LE(42, 2); b.writeUInt32LE(ifdOff, 4);
      b.writeUInt16LE(n, ifdOff);
      let e = ifdOff + 2;
      function entry(tag, typ, cnt, val) { b.writeUInt16LE(tag, e); b.writeUInt16LE(typ, e + 2); b.writeUInt32LE(cnt, e + 4); b.writeUInt32LE(val, e + 8); e += 12; }
      entry(0x0100, 4, 1, w); entry(0x0101, 4, 1, h); entry(0x0102, 3, 1, bits);
      entry(0x0103, 3, 1, comp); entry(0x0106, 3, 1, photo);
      entry(0x0111, 4, k, k > 1 ? arrOff : pixOff);
      entry(0x0115, 3, 1, spp); entry(0x0116, 4, 1, rowsPerStrip);
      entry(0x0117, 4, 1, 0); entry(0x011C, 3, 1, 1);
      b.writeUInt32LE(0, e);
      pix.copy(b, pixOff);
      if (k > 1) { let o = pixOff; for (let i = 0; i < k; i++) { b.writeUInt32LE(o, arrOff + i * 4); o += stripLens[i]; } }
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    }
    const rgb = buildTiff(2, 2, 3, 2, 8, 1, 2, [12], Buffer.from([255,0,0, 0,255,0, 0,0,255, 255,255,255]));
    const d1 = dec(rgb);
    const d2 = dec(buildTiff(2, 1, 1, 1, 8, 1, 1, [2], Buffer.from([10, 200])));
    const d3 = dec(buildTiff(1, 1, 1, 0, 8, 1, 1, [1], Buffer.from([10])));
    const d4 = dec(buildTiff(1, 1, 3, 2, 16, 1, 1, [6], Buffer.from([0x00,0xFF, 0x00,0x80, 0x00,0x40])));
    const d5 = dec(buildTiff(1, 4, 1, 1, 8, 1, 2, [2, 2], Buffer.from([1, 2, 3, 4])));
    const comp5 = buildTiff(1, 1, 1, 1, 8, 5, 1, [1], Buffer.from([7]));
    return !!d1 && d1.width === 2 && d1.height === 2
      && d1.data[0] === 255 && d1.data[1] === 0 && d1.data[2] === 0 && d1.data[3] === 255
      && d1.data[4] === 0 && d1.data[5] === 255 && d1.data[6] === 0
      && d1.data[8] === 0 && d1.data[9] === 0 && d1.data[10] === 255
      && d1.data[12] === 255 && d1.data[13] === 255 && d1.data[14] === 255
      && !!d2 && d2.data[0] === 10 && d2.data[4] === 200 && d2.data[3] === 255
      && !!d3 && d3.data[0] === 245
      && !!d4 && d4.data[0] === 255 && d4.data[1] === 128 && d4.data[2] === 64
      && !!d5 && d5.height === 4 && d5.data[0] === 1 && d5.data[4] === 2 && d5.data[8] === 3 && d5.data[12] === 4
      && dec(comp5) === null
      && dec(new ArrayBuffer(4)) === null;
  })());
  ok('js/bild-konv.js: Canvas-Limit – maxCanvasArea() (iOS>=18: 8192², iOS<18: 4096², Firefox: 22528x20992, sonst 16384²; deviceMemory<=2 halbiert), targetDims deckelt w*h auf Limit (capped), Hint fkjCap + Warnung fkjCapWarn, i18n in 5 Sprachen', (function () {
    const m = bkSrc.match(/function maxCanvasArea[\s\S]*?\n    \}/);
    if (!m) { return false; }
    const mk = function (nav) { return new Function('navigator', m[0] + '\nreturn maxCanvasArea;')(nav)(); };
    const iphone27 = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', maxTouchPoints: 5, deviceMemory: 8 };
    const iphone17 = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', maxTouchPoints: 5 };
    const firefox = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0' };
    const chromeLow = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36', deviceMemory: 2 };
    return bkSrc.indexOf('capped = true;') >= 0
      && bkSrc.indexOf("tx('fkjCap', { w: t.w, h: t.h") >= 0
      && bkSrc.indexOf("tx('fkjCapWarn', { mp:") >= 0
      && mk(iphone27) === 8192 * 8192
      && mk(iphone17) === 4096 * 4096
      && mk(firefox) === 22528 * 20992
      && mk(chromeLow) === Math.floor(16384 * 16384 / 2)
      && ['js/texte-de.js','js/texte-fr.js','js/texte-it.js','js/texte-es.js','js/texte-pt.js'].every(f => { const s = rd(f); return s.indexOf('fkjCap:') >= 0 && s.indexOf('fkjCapWarn:') >= 0; });
  })());
  ok('js/bild-konv.js: bereinigeName entfernt UUID/Hash-Suffixe (auch 8_be0a8c7d-…), kollabiert --- zu -, behaelt normale Namen', (function () {
    const m = bkSrc.match(/function bereinigeName[\s\S]*?\n    \}/);
    if (!m) { return false; }
    const f = new Function(m[0] + '; return bereinigeName;')();
    return f('Cumbres---Toltec-8_be0a8c7d-5056-a36a-09b2a6b3d04a37c8') === 'Cumbres-Toltec'
      && f('be0a8c7d-5056-a36a-09b2a6b3d04a37c8') === 'foto'
      && f('IMG_1234') === 'IMG_1234'
      && f('Foto - 2026-11-26') === 'Foto - 2026-11-26'
      && f('Urlaub__2026__Barcelona') === 'Urlaub-2026-Barcelona';
  })());
  ok('css/foto-konv.css: bk-Styles (bkdrop/bkprev/bkmeta) + select/number + Dark Mode', fkCss.indexOf('.bkdrop {') >= 0 && fkCss.indexOf('.bkprev img') >= 0 && fkCss.indexOf('select, input[type=number]') >= 0 && fkCss.indexOf(':root[data-theme="dark"]') >= 0);
  ok('Navi: foto-konv.html in Gruppe "Planung & Fotografie" auf allen 10 Seiten mit <navi> (href ggf. ../), aktiv nur auf foto-konv.html', (function () {
    const naviPages = ['index.html', 'notfallblatt.html', 'sonne-mond.html', 'gpx-reduce.html', 'bokeh.html', 'reitplatz.html', 'ort-db-editor.html', 'foto-konv.html', 'koordinaten/index.html', 'koordinaten/datenschutz.html'];
    return naviPages.every(p => { const h = rd(p); return !!h.match(/<li><a href="(\.\.\/)?foto-konv\.html"[^>]*><span class="navi-ic">[^<]*<\/span><span class="navi-tx"><span class="navi-t" data-navi="naviFotoKonv">[^<]*<\/span><span class="navi-d" data-navi="naviFotoKonvD">/); })
      && rd('foto-konv.html').indexOf('<a href="foto-konv.html" class="aktiv" aria-current="page"') >= 0
      && naviPages.filter(p => p !== 'foto-konv.html').every(p => rd(p).indexOf('foto-konv.html" class="aktiv"') < 0);
  })());
  ok('navi.js + texte de/fr/it/es/pt: GRUPPEN-Eintrag foto-konv in hubGrpFoto + Keys naviFotoKonv/naviFotoKonvD ueberall', (function () {
    const nv = rd('js/navi.js');
    return nv.indexOf("{ href: 'foto-konv.html', key: 'naviFotoKonv', desc: 'naviFotoKonvD'") >= 0 && nv.indexOf('naviFotoKonv:') >= 0 && nv.indexOf('naviFotoKonvD:') >= 0
      && ['js/texte-de.js', 'js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js'].every(f => { const s = rd(f); return s.indexOf('naviFotoKonv:') >= 0 && s.indexOf('naviFotoKonvD:') >= 0; });
  })());
  ok('foto-konv.html: GPS-Button-Label gekuerzt auf "GPS auslesen" (alter Langtext entfernt)', fkHtml.indexOf('GPS auslesen</a>') >= 0 && fkHtml.indexOf('Ort &amp; Tag aus dem Foto') < 0 && fkHtml.indexOf('Button oben') < 0);
  ok('GPS-Button nur bei Foto mit EXIF-GPS sichtbar: initial hidden im Markup, JS schaltet classList+display nur bei cur.gps, CSS-Regel a.btn.hidden schlaegt a.btn (Specificity)', fkHtml.indexOf('id="bkGpsBtn" class="btn secondary hidden"') >= 0 && fs.readFileSync(path.join(__dirname, '..', 'css', 'buttons.css'), 'utf8').indexOf('.btn.hidden, button.hidden { display: none; }') >= 0 && bkSrc.indexOf("gpsBtn.classList.remove('hidden');") >= 0 && bkSrc.indexOf("gpsBtn.style.display = '';") >= 0 && bkSrc.indexOf("gpsBtn.classList.add('hidden');") >= 0 && bkSrc.indexOf("gpsBtn.style.display = 'none';") >= 0 && bkSrc.indexOf('if (cur.gps) {') >= 0);
}

// --- 10. koordinaten-lernen.html (Lernen/Praxistest) ---
{
  const rd = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const klHtml = rd('koordinaten-lernen.html');
  const klJs = rd('js/koordinaten-lernen.js');
  const wmmJs = rd('js/wmm.js');
  ok('koordinaten-lernen.html: CSP script-src self + connect-src self + framebust + counter.js + navi + fuss + externe Skripte (texte-de/i18n/navi/koordinaten-lernen.js) + CSS + Favicon, kein Inline-Script/on*-Handler', klHtml.indexOf("script-src 'self'") >= 0 && klHtml.indexOf('connect-src') >= 0 && klHtml.indexOf('js/framebust.js') >= 0 && klHtml.indexOf('js/counter.js') >= 0 && klHtml.indexOf('<navi navi>') >= 0 && klHtml.indexOf('<fuss fuss>') >= 0 && klHtml.indexOf('src="js/koordinaten-lernen.js"') >= 0 && klHtml.indexOf('href="css/koordinaten-lernen.css"') >= 0 && klHtml.indexOf('href="img/koordinaten-lernen.svg"') >= 0 && klHtml.indexOf('data-i18n-title="klTitel"') >= 0 && klHtml.indexOf('<script>') < 0 && !/\son[a-z]{2,15}=/i.test(klHtml));
  ok('Navi: koordinaten-lernen.html in Gruppe Einsatz auf allen Seiten mit <navi>, aktiv nur auf koordinaten-lernen.html', (function () {
    const naviPages = ['index.html', 'notfallblatt.html', 'sonne-mond.html', 'gpx-reduce.html', 'bokeh.html', 'reitplatz.html', 'ort-db-editor.html', 'foto-konv.html', 'koordinaten-lernen.html', 'foto-theorie.html', 't-stop.html', 'weissabgleich.html', 'belichtungsmessung.html', 'fokus.html', 'blitz-verschluss.html', 'komposition.html', 'raw-jpeg.html', 'koordinaten/index.html', 'koordinaten/datenschutz.html'];
    return naviPages.every(p => { const h = rd(p); return h.indexOf('data-navi="naviKoLernen"') >= 0 && h.indexOf('koordinaten-lernen.html') >= 0; })
      && rd('koordinaten-lernen.html').indexOf('<a href="koordinaten-lernen.html" class="aktiv" aria-current="page"') >= 0
      && naviPages.filter(p => p !== 'koordinaten-lernen.html').every(p => rd(p).indexOf('koordinaten-lernen.html" class="aktiv"') < 0);
  })());
  ok('navi.js + texte de/fr/it/es/pt: GRUPPEN-Eintrag koordinaten-lernen in hubGrpEinsatz + naviKoLernen/naviKoLernenD + kl*-Keys in allen 5 Sprachen', (function () {
    const nv = rd('js/navi.js');
    if (nv.indexOf("{ href: 'koordinaten-lernen.html', key: 'naviKoLernen', desc: 'naviKoLernenD'") < 0) return false;
    if (nv.indexOf('naviKoLernen:') < 0 || nv.indexOf('naviKoLernenD:') < 0) return false;
    const keys = ['klTitel', 'naviKoLernen', 'naviKoLernenD', 'hubC8t', 'hubC8d', 'klH1', 'klIntro', 'klG1h2', 'klG1out', 'klG1c0', 'klG1c8', 'klG1why', 'klT2h2', 'klT2ok', 'klT2wrong', 'klT2bsp', 'klT2wegBtn', 'klT2wegBtnOff', 'klT2wegH', 'klT2wegRuleA', 'klT2wegRuleB', 'klT2wegLat', 'klT2wegLon', 'klT2wegLineA', 'klT2wegLineB', 'klT2wegTol', 'klP3h2', 'klP3lv95', 'klP3sea', 'klD4h2', 'klD4out', 'klD4rule', 'klV5h2', 'klV5speak', 'klV5wrong'];
    return ['js/texte-de.js', 'js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js'].every(f => { const s = rd(f); return keys.every(k => s.indexOf(k + ':') >= 0); });
  })());
  ok('index.html: Hub-Card koordinaten-lernen.html mit data-kw + hubC8t/hubC8d', rd('index.html').indexOf('href="koordinaten-lernen.html"') >= 0 && rd('index.html').indexOf('data-i18n="hubC8t"') >= 0 && rd('index.html').indexOf('data-i18n="hubC8d"') >= 0);
  ok('counter.php x2: site koordinaten-lernen in counterSites + Kopien byte-identisch', (function () { const c1 = fs.readFileSync(path.join(__dirname, '..', 'counter.php'), 'utf8'); const c2 = fs.readFileSync(path.join(__dirname, '..', 'koordinaten', 'counter.php'), 'utf8'); return c1.indexOf("'koordinaten-lernen'") >= 0 && c2.indexOf("'koordinaten-lernen'") >= 0 && c1 === c2; })());
  ok('js/koordinaten-lernen.js (window.KoLernen): WMM2025 gegen NCEI-Testwerte, Parser (Dez/DMS/LV95), Plausi (LV95/CH/Meer/tauschen/range), Deklination Zuerich, sprachText 5 Sprachen, SpeechSynthesis', (function () {
    const stub = 'var window={}; var document={readyState:"complete",addEventListener:function(){},getElementById:function(){return null}};';
    const m = new module.constructor();
    m._compile(stub + wmmJs + klJs + '; module.exports = window.KoLernen;', 'kl.js');
    const K = m.exports;
    if (!K || !K.wmmField) return false;
    if (Math.abs(K.wmmField(80, 0, 2025.0).dec - 1.28) > 0.05) return false;
    if (Math.abs(K.wmmField(0, 120, 2025.0).dec + 0.16) > 0.05) return false;
    if (Math.abs(K.wmmField(-80, 240, 2025.0).dec - 68.78) > 0.05) return false;
    const z = K.wmmField(47.3769, 8.5417, 2025.4);
    if (Math.abs(z.dec - 3.47) > 0.5 || Math.abs(z.dip - 63.5) > 1) return false;
    const p1 = K.parseKoords("47\u00b022'41\"N 8\u00b032'28\"E");
    if (!p1 || Math.abs(p1.lat - 47.37806) > 0.001 || Math.abs(p1.lon - 8.54111) > 0.001) return false;
    const p2 = K.parseKoords("2'680'000 1'230'000");
    if (!p2 || p2.lat !== 2680000) return false;
    if (K.plausibel(2680000, 1230000).key !== 'klP3lv95') return false;
    if (K.plausibel(47.37, 8.54).key !== 'klP3ch') return false;
    if (K.plausibel(36, 18).key !== 'klP3sea') return false;
    if (K.plausibel(120, 8).key !== 'klP3swap') return false;
    if (K.sprachText('47.5', 'de').indexOf('vier') !== 0) return false;
    if (K.sprachText('47.5', 'fr').indexOf('quatre') !== 0) return false;
    if (K.mProGradLat(0) < 110000) return false;
    return klJs.indexOf('speechSynthesis') >= 0 && wmmJs.indexOf('WMM_EPOCH = 2025.0') >= 0;
  })());
  ok('js/wmm.js (window.WMM2025) wird von koordinaten-lernen.html + koordinaten/index.html vor dem jeweiligen Haupt-JS geladen und ist im sw.js-Precache', (function () {
    const sw = rd('sw.js');
    return wmmJs.indexOf('window.WMM2025') >= 0
      && klHtml.indexOf('src="js/wmm.js"') >= 0 && klHtml.indexOf('src="js/wmm.js"') < klHtml.indexOf('src="js/koordinaten-lernen.js"')
      && rd('koordinaten/index.html').indexOf('src="../js/wmm.js"') >= 0 && rd('koordinaten/index.html').indexOf('src="../js/wmm.js"') < rd('koordinaten/index.html').indexOf('src="../js/koordinaten.js"')
      && sw.indexOf("'js/wmm.js'") >= 0;
  })());
  ok('koordinaten/index.html: Deklinations-Feld #resDecl in der Ergebnis-Zeile (Ort/Höhe) + updateMeta rechnet WMM2025 lokal + i18n rowDecl/declOst/declWest in TEXTE.de', (function () {
    const kj = rd('js/koordinaten.js');
    return kj.indexOf('id="resDecl"') >= 0 && kj.indexOf('rowDecl:') >= 0 && kj.indexOf('declOst:') >= 0 && kj.indexOf('declWest:') >= 0
      && kj.indexOf('window.WMM2025.field(lat, lon, yr)') >= 0 && kj.indexOf('setDecl();') >= 0;
  })());
  ok('koordinaten/index.html: Ort-DB lokal – Suche zuerst js/ort-db.js, dann SQL-DB (fetchOrtDbSql: ../ort-db.php?lat&lon&maxkm=60, AbortController 4 s, dem aus JSON), dann Nominatim/Open-Meteo', (function () {
    const kj = rd('js/koordinaten.js');
    return kj.indexOf('function fetchOrtDbSql(lat, lon, cb)') >= 0 && kj.indexOf("'../ort-db.php?lat='") >= 0 && kj.indexOf('maxkm=60') >= 0
      && kj.indexOf('ctl.abort(); }, 4000') >= 0 && kj.indexOf('ortDbLocalLookup(lat, lon, 10)') >= 0
      && kj.indexOf('fetchOrtDbSql(lat, lon, function (sqlHit)') >= 0;
  })());
  ok('koordinaten-lernen Sektion 1: Koord-Eingabe #klG1coord + Loesch-Knopf #klG1clear (nur bei Zahl sichtbar), Auto-Update on input, decPlaces unit-test', (function () {
    const stub = 'var window={}; var document={readyState:"complete",addEventListener:function(){},getElementById:function(){return null}};';
    const m = new module.constructor();
    m._compile(stub + wmmJs + klJs + '; module.exports = window.KoLernen;', 'kl.js');
    const K = m.exports;
    const r1 = K.decPlaces('47.37790, 8.54030');
    const r2 = K.decPlaces('47,3779');
    const r3 = K.decPlaces('47');
    const r4 = K.decPlaces('abc');
    return klHtml.indexOf('id="klG1coord"') >= 0 && klHtml.indexOf('id="klG1clear"') >= 0 && klHtml.indexOf('kl-clear hidden') >= 0
      && klJs.indexOf("gClear.classList.toggle('hidden', !hasNum)") >= 0
      && klJs.indexOf("gSt.value = String(r.d)") >= 0 && klJs.indexOf("gCoord.addEventListener('input', onCoordInput)") >= 0 && klJs.indexOf("gClear.addEventListener('click'") >= 0
      && rd('css/koordinaten-lernen.css').indexOf('.kl-clear') >= 0
      && ['js/texte-de.js','js/texte-fr.js','js/texte-it.js','js/texte-es.js','js/texte-pt.js'].every(f => rd(f).indexOf('klG1coordL:') >= 0 && rd(f).indexOf('klG1clearAria:') >= 0)
      && r1 && r1.d === 5 && Math.abs(r1.lat - 47.3779) < 1e-9
      && r2 && r2.d === 4
      && r3 && r3.d === 0 && r3.lat === 47
      && r4 === null;
  })());
  ok('koordinaten-lernen Sektion 1: SVG-Labels (Marker + Achse) bleiben bei Schieber ganz links/rechts (d=0..8) innerhalb des viewBox lesbar', (function () {
    const stub = 'var window={}; var document={readyState:"complete",addEventListener:function(){},getElementById:function(){return null}};';
    const m = new module.constructor();
    m._compile(stub + wmmJs + klJs + '; module.exports = window.KoLernen;', 'kl.js');
    const K = m.exports;
    if (!K || !K.genauSvg) return false;
    for (const d of [0, 1, 8]) {
      const svg = K.genauSvg(d, 111320 * Math.pow(10, -d), 74000 * Math.pow(10, -d));
      const red = svg.match(/<text x="([\d.]+)"[^>]*fill="#d52b1e"/);
      if (!red) return false;
      const x = parseFloat(red[1]);
      if (!(x >= 0 && x <= 640)) return false;
      const ticks = [...svg.matchAll(/<text x="([\d.]+)" y="100"[^>]*text-anchor="(\w+)"/g)];
      for (const t of ticks) {
        const tx = parseFloat(t[1]);
        if (!(tx >= 0 && tx <= 640)) return false;
        if (t[2] === 'start' && tx < 46) return false;
        if (t[2] === 'end' && tx > 624) return false;
      }
      if (ticks.length !== 8) return false;
    }
    return true;
  })());
  ok('koordinaten-lernen Sektion 2: Rechenweg-Button #klT2weg + Box #klT2wegOut + statisches Beispiel klT2bsp; umrechnungsSchritte rechnet beide Richtungen korrekt (DMS\u2192Dez & Dez\u2192DMS), Auto-Anzeige bei falscher Antwort', (function () {
    const stub = 'var window={}; var document={readyState:"complete",addEventListener:function(){},getElementById:function(){return null}};';
    const m = new module.constructor();
    m._compile(stub + wmmJs + klJs + '; module.exports = window.KoLernen;', 'kl.js');
    const K = m.exports;
    if (!K || !K.umrechnungsSchritte) return false;
    const lat = 47 + 22 / 60 + 41 / 3600, lon = 8 + 32 / 60 + 28 / 3600;
    const sa = K.umrechnungsSchritte('a', lat, lon);
    if (sa.length !== 5 || sa[0].tpl !== 'klT2wegH' || sa[1].tpl !== 'klT2wegRuleA' || sa[4].tpl !== 'klT2wegTol') return false;
    const la = sa[2].map;
    if (la.d !== 47 || la.m !== 22 || la.s !== 41 || la.dms !== '47\u00b022\'41"N') return false;
    if (Math.abs(parseFloat(la.dec.replace(',', '.')) - lat) > 1e-6) return false;
    const lo = sa[3].map;
    if (lo.d !== 8 || lo.m !== 32 || lo.s !== 28 || lo.dms !== '8\u00b032\'28"E') return false;
    const sb = K.umrechnungsSchritte('b', 47.3786, 8.5411);
    if (sb.length !== 5 || sb[1].tpl !== 'klT2wegRuleB') return false;
    const lb = sb[2].map;
    if (lb.dec !== '47,3786' || lb.d !== 47 || lb.m !== 22 || lb.s !== 43 || lb.dms !== '47\u00b022\'43"N') return false;
    const lob = sb[3].map;
    if (lob.d !== 8 || lob.m !== 32 || lob.s !== 28 || lob.dms !== '8\u00b032\'28"E') return false;
    return klHtml.indexOf('id="klT2weg"') >= 0 && klHtml.indexOf('id="klT2wegOut"') >= 0 && klHtml.indexOf('kl-weg hidden') >= 0 && klHtml.indexOf('data-i18n="klT2bsp"') >= 0 && klHtml.indexOf('47 + (22 ÷ 60) + (41 ÷ 3600)') >= 0 && rd('js/texte-de.js').indexOf('(22 ') >= 0 && rd('js/texte-de.js').indexOf('60) + (41 ') >= 0 && rd('js/texte-pt.js').indexOf('(22 ') >= 0 && rd('js/texte-pt.js').indexOf('60) + (41 ') >= 0
      && klJs.indexOf("tWegBtn.addEventListener('click'") >= 0 && klJs.indexOf('toggleWeg(true)') >= 0 && klJs.indexOf("tWegOut.classList.add('hidden')") >= 0 && klJs.indexOf('umrechnungsSchritte: umrechnungsSchritte,') >= 0
      && rd('css/koordinaten-lernen.css').indexOf('.kl-weg') >= 0 && rd('css/koordinaten-lernen.css').indexOf('.hidden { display: none; }') >= 0
      && ['js/texte-de.js','js/texte-fr.js','js/texte-it.js','js/texte-es.js','js/texte-pt.js'].every(f => rd(f).indexOf('klT2wegLineB:') >= 0 && rd(f).indexOf('klT2bsp:') >= 0);
  })());

  // --- Offline++: SW-Deckung alle Seiten + Counter-Outbox (Background Sync) ---
  ok('sw.js: CACHE v57, CORE enthaelt alle 11 neuen Seiten + deren js/css + schweizer-orte-usa und karnivoren (je Seite, js, css) + etopo1.js + tiff-decode.js + Root/koordinaten/ + Icons + Maskottchen (eule/reiterin/pepe fuer 404), aber NICHT js/ort-db.js (lazy); install robust (c.add().catch)', (function () {
    const sw = rd('sw.js');
    const need = ["'belichtungsmessung.html'", "'blitz-verschluss.html'", "'fokus.html'", "'foto-konv.html'", "'foto-theorie.html'", "'karnivoren.html'", "'komposition.html'", "'koordinaten-lernen.html'", "'raw-jpeg.html'", "'reitplatz.html'", "'t-stop.html'", "'weissabgleich.html'", "'koordinaten/'", "''", "'js/etopo1.js'", "'js/navi.js'", "'js/polylingo.js'", "'js/bild-konv.js'", "'js/blitz.js'", "'js/exif-gps.js'", "'js/foto-theorie.js'", "'js/karnivoren.js'", "'js/koordinaten-lernen.js'", "'js/reitplatz.js'", "'js/t-stop.js'", "'css/buttons.css'", "'css/foto-konv.css'", "'css/foto-theorie.css'", "'css/fuss.css'", "'css/karnivoren.css'", "'css/koordinaten-lernen.css'", "'css/navi.css'", "'css/reitplatz.css'", "'img/foto-konv.svg'", "'img/reithelm-icon.webp'", "'img/demo-3-hund-wiese.jpg'"];
    return sw.indexOf("var CACHE = 'notfallblatt-v57';") >= 0
      && need.every(x => sw.indexOf(x) >= 0)
      && sw.indexOf("'schweizer-orte-usa.html'") >= 0
      && sw.indexOf("'js/schweizer-orte-usa.js'") >= 0
      && sw.indexOf("'css/schweizer-orte-usa.css'") >= 0
      && sw.indexOf("'js/tiff-decode.js'") >= 0
      && sw.indexOf("'img/eule.svg'") >= 0
      && sw.indexOf("'img/reiterin.svg'") >= 0
      && sw.indexOf("'img/pepe.svg'") >= 0
      && sw.indexOf("'js/ort-db.js'") < 0
      && sw.indexOf("'ort-db-editor.html'") < 0
      && sw.indexOf("'js/ort-db-editor.js'") < 0
      && sw.indexOf("'css/ort-db-editor.css'") < 0
      && sw.indexOf('/\\/ort-db-editor\\.html$/.test(u.pathname)') >= 0
      && sw.indexOf('c.add(p).catch') >= 0
      && sw.indexOf('new URL(p, ROOT).href') >= 0;
  })());
  ok('alle HTML-Seiten (inkl. 11 neue foto-*/reitplatz/koordinaten-lernen + koordinaten/*) laden js/sw-register.js', (function () {
    const all = ['index.html','sonne-mond.html','notfallblatt.html','gpx-reduce.html','bokeh.html','ort-db-editor.html','impressum.html','404.html',
      'belichtungsmessung.html','blitz-verschluss.html','fokus.html','foto-konv.html','foto-theorie.html','komposition.html','koordinaten-lernen.html','raw-jpeg.html','reitplatz.html','t-stop.html','weissabgleich.html',
      'koordinaten/index.html','koordinaten/datenschutz.html'];
    return all.every(f => rd(f).indexOf('sw-register.js') >= 0);
  })());
  ok('counter.js: Offline-Outbox (IndexedDB notfallblatt-counter/outbox) + sync.register(counter-outbox) + flush-counter postMessage + online-Listener; online weiter sendBeacon/fetch', (function () {
    const c = rd('js/counter.js');
    return ['function counterSiteOf(pathname)', 'function counterHitEntry(href, data)', "indexedDB.open('notfallblatt-counter', 1)", "createObjectStore('outbox'", "sync.register('counter-outbox')", "postMessage({ type: 'flush-counter' })", "addEventListener('online', flushOutbox)", 'navigator.onLine === false', 'navigator.sendBeacon', "fetch('counter.php', { method: 'POST', keepalive: true"].every(x => c.indexOf(x) >= 0);
  })());
  ok('sw.js: sync-Event counter-outbox + message flush-counter + flushCounterOutbox (POST an gespeicherte absolute URL, 404 loescht Eintrag, Netzfehler behaelt ihn)', (function () {
    const sw = rd('sw.js');
    return ["addEventListener('sync'", "'counter-outbox'", "addEventListener('message'", "'flush-counter'", 'function flushCounterOutbox()', 'function counterIdbOpen()', "indexedDB.open('notfallblatt-counter', 1)", "method: 'POST'", 'keepalive: true', 'store.delete(it.id)', 'URLSearchParams({ site:'].every(x => sw.indexOf(x) >= 0);
  })());
  ok('counterSiteOf/counterHitEntry (pure, aus counter.js via new Function): site aus Pfad (index.* -> Verzeichnisname), Eintrag mit absoluter counter.php-URL + Payload + ts', (function () {
    const f = new Function(rd('js/counter.js') + '\nreturn { counterSiteOf: counterSiteOf, counterHitEntry: counterHitEntry };')();
    const e = f.counterHitEntry('https://h.github.io/repo/koordinaten/index.html', { site: 'koordinaten', tz: 'Europe/Zurich', lang: 'de-CH', ref: 'https://a.example/x' });
    return f.counterSiteOf('/repo/koordinaten/index.html') === 'koordinaten'
      && f.counterSiteOf('/repo/notfallblatt.html') === 'notfallblatt'
      && f.counterSiteOf('/') === 'index'
      && f.counterSiteOf('/repo/') === 'repo'
      && e.url === 'https://h.github.io/repo/koordinaten/counter.php'
      && e.site === 'koordinaten' && e.tz === 'Europe/Zurich' && e.lang === 'de-CH' && e.ref === 'https://a.example/x'
      && typeof e.ts === 'number';
  })());


  // --- Ladezeit: defer ueberall + ort-db lazy im Editor + lazy Bilder + webp-Icon ---
  ok('Ladezeit: in ALLEN HTML-Dateien hat jeder <script src> ausser framebust.js und theme.js defer/async (First Paint nicht durch Page-JS blockiert; theme.js muss ohne defer laufen, sonst blitzt der Dark Mode vor dem Umschalten auf)', (function () {
    const files = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html')).map(f => 'koordinaten/' + f));
    return files.length >= 20 && files.every(f => {
      const c = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      const tags = c.match(/<script src="[^"]*"[^>]*>/g) || [];
      return tags.every(t => /defer|async/.test(t) || t.indexOf('framebust.js') >= 0 || t.indexOf('theme.js') >= 0);
    });
  })());
  ok('Ladezeit: ort-db-editor.html laedt js/ort-db.js (8,7 MB) NICHT mehr eager; ort-db-editor.js laedt sie dynamisch nach erstem Paint (createElement + onload -> parseOrtDb(ORT_DB) -> boot) mit Status-Text im #stats', (function () {
    const e = rd('ort-db-editor.html'); const j = rd('js/ort-db-editor.js');
    return !/<script src="js\/ort-db\.js"/.test(e)
      && e.indexOf('<script src="js/ort-db-editor.js" defer></script>') >= 0
      && j.indexOf("document.createElement('script')") >= 0 && j.indexOf("s.src = 'js/ort-db.js';") >= 0
      && j.indexOf('s.onload') >= 0 && j.indexOf('base = parseOrtDb(ORT_DB)') >= 0
      && j.indexOf('function loadOrtDb()') >= 0 && j.indexOf('loadOrtDb();') >= 0
      && j.indexOf('var base = [];') >= 0 && j.indexOf('function boot()') >= 0;
  })());
  ok('Ladezeit: Demo-Bilder in foto-theorie.html + komposition.html mit loading="lazy" decoding="async"; reitplatz.html Icon als webp (6 KB statt PNG 247 KB) + apple-touch-icon.png', (function () {
    const imgsOk = ['foto-theorie.html', 'komposition.html'].every(f => {
      const c = rd(f); const imgs = c.match(/<img [^>]*demo-[^>]*>/g) || [];
      return imgs.length > 0 && imgs.every(t => t.indexOf('loading="lazy"') >= 0 && t.indexOf('decoding="async"') >= 0);
    });
    const c = rd('reitplatz.html');
    return imgsOk && c.indexOf('<link rel="icon" type="image/webp" href="img/samtreitkappe.webp">') >= 0
      && c.indexOf('rel="apple-touch-icon" sizes="180x180" href="img/apple-touch-icon.png"') >= 0
      && c.indexOf('samtreitkappe.png') < 0;
  })());



  // --- Schweizer Rechtschreibung (kein ß) + Genauigkeits-Leiter koordinaten-lernen ---
  ok('Schweizer Rechtschreibung: kein ß in js/texte-de.js (auch nicht als \u00df-Escape), in keiner der 31 HTML-Seiten/PHP (auch nicht als &szlig;) und nicht im README; korrigierte Wörter vorhanden (Weissabgleich, Grösse, gleichmässig) – Ausnahmen bleiben nur bei Zeichen-Verarbeitung (navi-suche.js, ort-db-editor.js) und den GeoNames-Namen (ort-db.js, ort-suche-data.js)', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const SZ = String.fromCharCode(0xDF);
    const de = rdS('js/texte-de.js');
    const seiten = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html') || f === 'index.php').map(f => 'koordinaten/' + f));
    const schmutzig = seiten.filter(f => { const c = rdS(f); return c.indexOf(SZ) >= 0 || c.indexOf('&szlig;') >= 0; });
    if (schmutzig.length) { console.log('    Seiten mit ß: ' + schmutzig.join(', ')); }
    return de.indexOf(SZ) < 0 && de.indexOf('\\u00df') < 0 && de.indexOf('\\xdf') < 0
      && schmutzig.length === 0
      && rdS('README.md').indexOf(SZ) < 0
      && de.indexOf('Weissabgleich') >= 0 && de.indexOf('Gr\\u00f6sse') >= 0 && de.indexOf('gleichm\\u00e4ssig') >= 0
      && rdS('css/style.css').length > 0;
  })());
  ok('koordinaten-lernen: Genauigkeits-Leiter klG1c0..c8 passt zur echten Aufloesung (1 Grad Breite bei 47 Grad = mProGradLat, je Dezimalstelle /10) – 0 Stellen ~111 km, 1 Stelle ~11 km, 2 ~1,1 km, 3 ~111 m, 4 ~11 m, 5 ~1,1 m, 6 ~11 cm, 7 ~1 cm, 8 ~1 mm', (function () {
    const rdS = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const stub = 'var window={}; var document={readyState:"complete",addEventListener:function(){},getElementById:function(){return null}};';
    const m = new module.constructor();
    m._compile(stub + rdS('js/wmm.js') + rdS('js/koordinaten-lernen.js') + '; module.exports = window.KoLernen;', 'kl.js');
    const K = m.exports;
    const w = {}; new Function('window', rdS('js/texte-de.js'))(w);
    const t = w.NOTFALL_TEXTE.de.texte;
    const lat = 47;
    const basis = K.mProGradLat(lat);
    const teile = [];
    for (let d = 0; d <= 8; d++) {
      const text = String(t['klG1c' + d]);
      const treffer = text.match(/(\d[\d'\u2019 .,]*)\s*(km|cm|mm|m)\b/);
      if (!treffer) { return false; }
      const zahl = parseFloat(treffer[1].replace(/['\u2019 .]/g, '').replace(',', '.'));
      const einheit = treffer[2];
      const meter = einheit === 'km' ? zahl * 1000 : (einheit === 'cm' ? zahl / 100 : (einheit === 'mm' ? zahl / 1000 : zahl));
      const soll = basis * Math.pow(10, -d);
      teile.push([d, meter, soll]);
      if (Math.abs(meter - soll) / soll > 0.2) { console.log('    Stufe ' + d + ': Text ' + text + ' vs. ' + soll.toFixed(3) + ' m'); return false; }
    }
    return Math.abs(basis - 111132) < 1500
      && ['js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js'].every(f => {
        const wl = {}; new Function('window', rdS(f))(wl);
        const tl = wl.NOTFALL_TEXTE[f.match(/texte-(\w\w)\.js/)[1]].texte;
        return tl.klG1c0.indexOf('111') >= 0 && tl.klG1c1.indexOf('11') >= 0;
      });
  })());
  // --- komposition.html: interaktive Kadrage-Demo (Foto unter dem Raster verschieben) ---
  ok('komposition.html: interaktive Kadrage-Demo – Frame #kcFrame, Bild-Layer #kcBild, Regler #kcPanX/#kcPanY (0..100), Rasterwahl als 3 Radios (drittel/gold/aus, drittel vorselektiert), Live-Status #kcStatus, Vorlagen-Buttons #kcMitte/#kcDrittel, eigene Dateien css/komposition.css + js/komposition.js, Demo-Bild weiter lazy/async mit 4k-srcset', (function () {
    const c = rd('komposition.html');
    return ['id="kcFrame"', 'id="kcBild"', 'id="kcPanX"', 'id="kcPanY"', 'id="kcStatus"', 'id="kcMitte"', 'id="kcDrittel"',
      'href="css/komposition.css"', 'src="js/komposition.js"', '<div class="kc-grid kc-grid-drittel"', '<div class="kc-grid kc-grid-gold"',
      '<div class="kc-punkte kc-punkte-drittel"', '<span class="kc-ring"', 'aria-live="polite"'].every(x => c.indexOf(x) >= 0)
      && (c.match(/name="kcRaster"/g) || []).length === 3
      && c.indexOf('id="kcR-drittel" value="drittel" checked') >= 0
      && c.indexOf('id="kcR-gold" value="gold"') >= 0
      && c.indexOf('id="kcR-aus" value="aus"') >= 0
      && /id="kcPanX" min="0" max="100" step="1" value="73"/.test(c)
      && /id="kcPanY" min="0" max="100" step="1" value="82"/.test(c)
      && /<img [^>]*demo-3-hund-wiese\.jpg[^>]*loading="lazy"[^>]*decoding="async"/.test(c)
      && c.indexOf('srcset="img/demo-3-hund-wiese.jpg 1x, img/demo-3-hund-wiese-4k.jpg 2x"') >= 0;
  })());
  ok('js/komposition.js: Geometrie – Bild 128 % der Rahmenbreite (Rahmen 3:2), Spielraum 28 % / 45,30 %; Regler 73/82 legt den markierten Augenpunkt (55 % / 60 % im Bild) in die Bildmitte, 13/45 genau auf den Drittel-Punkt; Goldener Schnitt bei 61,803 %; Treffer-Erkennung, Status (Mitte/Treffer/frei/ohne Raster) und DOM-Guard', (function () {
    const K = new Function(rd('js/komposition.js') + '\nreturn { kcPunktLage: kcPunktLage, kcPanFuerZiel: kcPanFuerZiel, kcRasterLinien: kcRasterLinien, kcTreffer: kcTreffer, kcStatusKey: kcStatusKey, KC_UEBER_X: KC_UEBER_X, KC_UEBER_Y: KC_UEBER_Y };')();
    const mitte = K.kcPunktLage(73, 82);
    const drittel = K.kcPunktLage(13, 45);
    const zurueck = K.kcPanFuerZiel(50, 50);
    const gold = K.kcRasterLinien('gold');
    const drittelLinien = K.kcRasterLinien('drittel');
    return Math.abs(mitte.x - 50) < 0.5 && Math.abs(mitte.y - 50) < 0.5
      && Math.abs(drittel.x - 200 / 3) < 0.5 && Math.abs(drittel.y - 200 / 3) < 0.5
      && Math.round(zurueck.x) === 73 && Math.round(zurueck.y) === 82
      && Math.abs(drittelLinien[0] - 100 / 3) < 1e-9 && Math.abs(drittelLinien[1] - 200 / 3) < 1e-9
      && Math.abs(gold[0] - 38.196601) < 0.001 && Math.abs(gold[1] - 61.803399) < 0.001
      && Math.abs(K.KC_UEBER_X - 0.28) < 1e-9 && Math.abs(K.KC_UEBER_Y - 0.452973) < 0.001
      && K.kcTreffer(drittel, 'drittel') === true
      && K.kcTreffer(K.kcPunktLage(30.7, 56.03), 'gold') === true
      && K.kcTreffer(mitte, 'drittel') === false
      && K.kcTreffer(drittel, 'aus') === false
      && K.kcStatusKey({ x: 50, y: 50 }, 'drittel') === 'kcMitte'
      && K.kcStatusKey(drittel, 'drittel') === 'kcTreffer'
      && K.kcStatusKey(drittel, 'aus') === 'kcOhne'
      && K.kcStatusKey({ x: 70, y: 66.79 }, 'drittel') === 'kcFrei'
      && rd('js/komposition.js').indexOf("if (typeof document !== 'undefined')") >= 0;
  })());
  ok('css/komposition.css: Rahmen 3:2 mit Bild-Layer 128 % (--panx/--pany in calc), gelber Markierungsring bei 55 %/60 %, Drittel-Raster 33,333/66,666 % + Goldener Schnitt 38,196/61,803 % inkl. Punkte, Sichtbarkeit ueber :checked ~ .kc-frame, Dark Mode + Mobil-Block', (function () {
    const c = rd('css/komposition.css');
    return ['.kc-frame { position: relative; aspect-ratio: 3 / 2;',
      'width: 128%;', 'aspect-ratio: 1184 / 896;',
      'left: calc(var(--panx, 73) * -0.28%);', 'top: calc(var(--pany, 82) * -0.452973%);',
      'left: 55%; top: 60%;',
      'calc(33.333% - 1px)', 'calc(66.666% - 1px)', 'calc(38.196% - 1px)', 'calc(61.803% - 1px)',
      'radial-gradient(circle 6px at 66.666% 66.666%', 'radial-gradient(circle 6px at 61.803% 61.803%',
      '#kcR-drittel:checked ~ .kc-frame .kc-grid-drittel',
      '#kcR-gold:checked ~ .kc-frame .kc-grid-gold',
      '#kcR-drittel:checked ~ .kc-opt label[for="kcR-drittel"]',
      '@media (max-width: 640px)', ':root[data-theme="dark"]',
      '.kc-status.ok', '.kc-status.mid'].every(x => c.indexOf(x) >= 0);
  })());
  ok('i18n Kadrage-Demo: 17 kc*-Keys (Raster-Beschriftung, Regler, Status, Vorlagen-Knoepfe, Alt/Aria) in allen 5 Sprachdateien; sw.js precacht css/komposition.css + js/komposition.js', ['js/texte-de.js', 'js/texte-fr.js', 'js/texte-it.js', 'js/texte-es.js', 'js/texte-pt.js'].every(f => ['kcRasterAria', 'kcRDrittel', 'kcRGold', 'kcRAus', 'kcAriaBild', 'kcWaag', 'kcAriaWaag', 'kcSenk', 'kcAriaSenk', 'kcBtnMitte', 'kcBtnDrittel', 'kcHilfe', 'kcIst', 'kcMitte', 'kcTreffer', 'kcFrei', 'kcOhne'].every(k => rd(f).indexOf('  ' + k + ': ') >= 0)) && rd('sw.js').indexOf("'css/komposition.css'") >= 0 && rd('sw.js').indexOf("'js/komposition.js'") >= 0);

  // --- komposition.html: Regeln des Bildaufbaus mit Ausklapp-Details (beim Laden zu) ---
  ok('komposition.html: 7 Regeln koc07..koc13 – kurzer Text bleibt (span[data-i18n-html=kocXX]) + je <details class="ft-det"> mit <summary data-i18n="kocMore"> + div[data-i18n-html=kocXXd]; KEIN open-Attribut (beim Laden geschlossen)', (function () {
    const c = rd('komposition.html');
    const sec = c.slice(c.indexOf('koc06'), c.indexOf('koc14'));
    const keys = ['koc07','koc08','koc09','koc10','koc11','koc12','koc13'];
    return keys.every(k => sec.indexOf('<span data-i18n-html="' + k + '">') >= 0 && sec.indexOf('data-i18n-html="' + k + 'd"') >= 0)
      && (sec.match(/<details class="ft-det">/g) || []).length === 7
      && (sec.match(/<summary data-i18n="kocMore">/g) || []).length === 7
      && (sec.match(/<details class="ft-det" open/g) || []).length === 0
      && (sec.match(/<li data-i18n-html="koc\d+">/g) || []).length === 0;
  })());
  ok('texte-de.js: kocMore + koc07d..koc13d vorhanden, Details ausfuehrlich (>= 100 Zeichen); css/foto-theorie.css: .ft-det-Styling mit summary-Marker + [open]-Umschaltung', (function () {
    const t = rd('js/texte-de.js'); const css = rd('css/foto-theorie.css');
    const dk = ['koc07','koc08','koc09','koc10','koc11','koc12','koc13'].map(k => k + 'd');
    return t.indexOf('kocMore:') >= 0
      && dk.every(k => { const m = t.match(new RegExp(k + ': "((?:[^"\\\\]|\\\\.)*)"')); return !!m && m[1].length >= 100; })
      && css.indexOf('.ft-liste details.ft-det > summary') >= 0
      && css.indexOf('details.ft-det[open] > summary::before') >= 0
      && css.indexOf('.ft-det-body') >= 0;
  })());



  // --- iOS/iPhone: theme-color + apple-mobile-web-app + apple-touch-icon auf ALLEN Seiten + safe-area-CSS ---
  ok('iOS: ALLE HTML-Seiten + koordinaten/index.php haben theme-color (#2f6db3 = manifest theme_color) + apple-mobile-web-app-capable + apple-mobile-web-app-status-bar-style + apple-touch-icon (root: img/, koordinaten/: ../img/)', (function () {
    const files = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html') || f === 'index.php').map(f => 'koordinaten/' + f));
    const mani = rd('manifest.webmanifest');
    const tc = (mani.match(/"theme_color":\s*"([^"]+)"/) || [])[1];
    return files.length >= 22 && files.every(f => {
      const c = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      const pre = f.startsWith('koordinaten/') ? '../' : '';
      return c.indexOf('<meta name="theme-color" content="' + tc + '">') >= 0
        && c.indexOf('<meta name="apple-mobile-web-app-capable" content="yes">') >= 0
        && c.indexOf('<meta name="apple-mobile-web-app-status-bar-style" content="default">') >= 0
        && c.indexOf('<link rel="apple-touch-icon" sizes="180x180" href="' + pre + 'img/apple-touch-icon.png">') >= 0;
    });
  })());
  ok('iOS safe-area: navi.css (body seitlich + navi oben), fuss.css (Footer unten), style.css (.app-header oben + .toast unten) mit env(safe-area-inset-*)', (function () {
    return rd('css/navi.css').indexOf('navi { padding-top: env(safe-area-inset-top); padding-left: env(safe-area-inset-left); padding-right: env(safe-area-inset-right); }') >= 0
      && rd('css/fuss.css').indexOf('calc(16px + env(safe-area-inset-bottom))') >= 0
      && rd('css/style.css').indexOf('.app-header { padding-top: env(safe-area-inset-top); }') >= 0
      && rd('css/style.css').indexOf('calc(20px + env(safe-area-inset-bottom))') >= 0;
  })());



  // --- Android/PWA: PNG-Icons 192/512 + maskable im manifest + shortcuts + mobile-web-app-capable + SW v3 ---
  ok('Android PWA: manifest hat icon-192.png (192x192 any), icon-512.png (512x512 any), icon-512-maskable.png (maskable) + 4 shortcuts mit url/name/icons; PNG-Dateien existieren mit passenden IHDR-Massen', (function () {
    const m = JSON.parse(rd('manifest.webmanifest'));
    const bySize = {}; (m.icons || []).forEach(i => { bySize[i.sizes + '|' + i.purpose] = i.src; });
    const f192 = bySize['192x192|any'], f512 = bySize['512x512|any'], fmask = bySize['512x512|maskable'];
    const dim = f => { const b = fs.readFileSync(path.join(__dirname, '..', f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
    return !!f192 && !!f512 && !!fmask
      && f192 === 'img/icon-192.png' && f512 === 'img/icon-512.png' && fmask === 'img/icon-512-maskable.png'
      && dim(f192).join('x') === '192x192' && dim(f512).join('x') === '512x512' && dim(fmask).join('x') === '512x512'
      && Array.isArray(m.shortcuts) && m.shortcuts.length >= 3 && m.shortcuts.every(sc => sc.url && sc.name && Array.isArray(sc.icons) && sc.icons.length)
      && m.display === 'standalone' && !!m.theme_color && !!m.start_url;
  })());
  ok('Android: alle HTML-Seiten + koordinaten/index.php mit <meta name="mobile-web-app-capable" content="yes">; sw.js CACHE v57 + icon-192/512/maskable im Precache', (function () {
    const files = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html') || f === 'index.php').map(f => 'koordinaten/' + f));
    const sw = rd('sw.js');
    return files.length >= 22 && files.every(f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').indexOf('<meta name="mobile-web-app-capable" content="yes">') >= 0)
      && sw.indexOf("var CACHE = 'notfallblatt-v57';") >= 0
      && ["'img/icon-192.png'", "'img/icon-512.png'", "'img/icon-512-maskable.png'"].every(x => sw.indexOf(x) >= 0);
  })());



  // --- Desktop: HiDPI-srcset + Dark Mode Basis + Skip-Link/focus-visible ---
  ok('Desktop HiDPI: demo-imgs in foto-theorie.html (3x) + komposition.html (1x) mit srcset "1x + -4k 2x"; -4k-Dateien existieren', (function () {
    return ['foto-theorie.html', 'komposition.html'].every(f => {
      const c = rd(f);
      const imgs = c.match(/<img [^>]*demo-[^>]*>/g) || [];
      return imgs.length > 0 && imgs.every(t => {
        const m = t.match(/srcset="img\/(demo-[^"]+)\.jpg 1x, img\/\1-4k\.jpg 2x"/);
        return !!m && fs.existsSync(path.join(__dirname, '..', 'img', m[1] + '-4k.jpg'));
      });
    });
  })());
  ok('Desktop Dark Mode: style.css + koordinaten/index.html + koordinaten/index.php mit :root[data-theme="dark"] (:root --card:#26282a etc.); alle Page-CSS mit Dark-Block (inkl. foto-theorie.css)', (function () {
    const dark = ['css/style.css', 'css/sonne-mond.css', 'css/hub.css', 'css/bokeh.css', 'css/foto-konv.css', 'css/foto-theorie.css', 'css/koordinaten-lernen.css', 'css/ort-db-editor.css', 'koordinaten/index.html', 'koordinaten/index.php'];
    return dark.every(f => rd(f).indexOf(':root[data-theme="dark"]') >= 0)
      && ohneGate(rd('css/style.css')).indexOf('--card:#26282a') >= 0
      && ohneGate(rd('css/style.css')).indexOf('.app-header, .card, .field input, .field textarea, .suggest li, .notfall-nummer { background: var(--card); }') >= 0;
  })());
  ok('Desktop A11y: alle 22 Seiten + index.php mit Skip-Link href="#main" + id="main" auf <main>/<div class="wrap">; navi.css + style.css + koordinaten-inline mit :focus-visible + .skip-link:focus; texte-de.js skipLink', (function () {
    const files = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
      .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html') || f === 'index.php').map(f => 'koordinaten/' + f));
    return files.length >= 22 && files.every(f => {
      const c = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      return c.indexOf('<a class="skip-link" href="#main" data-i18n="skipLink">') >= 0 && c.indexOf('id="main"') >= 0;
    }) && ['css/navi.css', 'css/style.css', 'koordinaten/index.html', 'koordinaten/index.php'].every(f => {
      const c = rd(f); return c.indexOf(':focus-visible { outline: 2px solid') >= 0 && c.indexOf('.skip-link:focus { left: 0; }') >= 0;
    }) && rd('js/texte-de.js').indexOf('skipLink:') >= 0;
  })());

  // --- dem=-9999 per ETOPO1 fuellen (tools/fill-dem-etopo1.js) ---
  ok('tools/fill-dem-etopo1.js: nutzt js/etopo1.js (1:1-Gitter-Mathematik), parst INSERT-Spaltenliste, emittiert UPDATE ... CASE geonameid ... / Fallback norm+lat+lon, --sea-null, --out-sql, ETOPO1/NOAA-Header im Patch', (function () {
    const tool = path.join(__dirname, '..', 'tools', 'fill-dem-etopo1.js');
    if (!fs.existsSync(tool)) return false;
    const src = fs.readFileSync(tool, 'utf8');
    return src.indexOf("path.join(__dirname, '..', 'js', 'etopo1.js')") >= 0
      && src.indexOf('E.etopo1Elev(lat, lon, grid)') >= 0
      && src.indexOf("'insert into'") >= 0
      && src.indexOf('readFileSync(o.sql)') >= 0
      && src.indexOf('demIsTodo') >= 0
      && src.indexOf('CASE geonameid') >= 0
      && src.indexOf("WHERE norm = '") >= 0
      && src.indexOf('--sea-null') >= 0
      && src.indexOf('--out-sql') >= 0
      && src.indexOf('NOAA') >= 0
      && src.indexOf('0x2D') >= 0 && src.indexOf('-9999') >= 0;
  })());
  ok('tools/fill-dem-etopo1.js funktional: synthetisches Sparse-Gitter (int16 LE an etopo1ByteOffset) + Mini-SQL – dem=-9999 wird gefuellt, NODATA uebersprungen, dem=500 unveraendert, --sea-null mappt negative auf NULL, 8-Spalten-Schema ohne geonameid per norm+lat+lon, --out-sql ersetzt dem in der SQL-Datei', (function () {
    const os = require('os');
    const cp = require('child_process');
    const tool = path.join(__dirname, '..', 'tools', 'fill-dem-etopo1.js');
    if (!fs.existsSync(tool)) return false;
    const et = new Function(fs.readFileSync(path.join(__dirname, '..', 'js', 'etopo1.js'), 'utf8') + '\nreturn { etopo1ByteOffset: etopo1ByteOffset, ETOPO1_NCOL: ETOPO1_NCOL, ETOPO1_NROW: ETOPO1_NROW, ETOPO1_NODATA: ETOPO1_NODATA };')();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etopo1-fill-'));
    try {
      const gridPath = path.join(tmp, 'grid.bin');
      const fd = fs.openSync(gridPath, 'w');
      fs.ftruncateSync(fd, et.ETOPO1_NCOL * et.ETOPO1_NROW * 2);
      const pts = [{ lat: 47.3769, lon: 8.5417, v: 408 }, { lat: 36.0, lon: -15.0, v: -3800 }, { lat: -33.0, lon: 18.0, v: et.ETOPO1_NODATA }];
      for (const p of pts) {
        const b = Buffer.alloc(2); b.writeInt16LE(p.v);
        fs.writeSync(fd, b, 0, 2, et.etopo1ByteOffset(p.lat, p.lon));
      }
      fs.closeSync(fd);
      const row = (name, norm, lat, lon, dem, gid) => "('" + name + "','" + norm + "'," + lat + ',' + lon + ",'CH'," + dem + ",100,'Europe/Zurich','ZH'," + gid + ",'PPL','','',NULL,'sp000000','2026-01-01')";
      const sql16 = path.join(tmp, 'mini16.sql');
      fs.writeFileSync(sql16, 'CREATE TABLE orte (id INT);\nINSERT INTO orte (name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, gh, lastmod) VALUES\n'
        + row('Zuerich', 'zuerich', '47.3769', '8.5417', -9999, 2657946) + ',\n'
        + row('Seepunkt', 'seepunkt', '36.0', '-15.0', -9999, 111) + ',\n'
        + row('Nodata', 'nodata', '-33.0', '18.0', -9999, 222) + ',\n'
        + row('Bekannt', 'bekannt', '47.0', '8.0', 500, 333) + ';\n');
      const out1 = path.join(tmp, 'patch.sql');
      cp.execFileSync(process.execPath, [tool, '--sql', sql16, '--grid', gridPath, '--out', out1], { stdio: 'pipe' });
      const p1 = fs.readFileSync(out1, 'utf8');
      const r1 = p1.indexOf('WHEN 2657946 THEN 408') >= 0 && p1.indexOf('WHEN 111 THEN -3800') >= 0
        && p1.indexOf('222') < 0 && p1.indexOf('333') < 0 && p1.indexOf('NOAA') >= 0;
      const out2 = path.join(tmp, 'patch-sea.sql');
      cp.execFileSync(process.execPath, [tool, '--sql', sql16, '--grid', gridPath, '--out', out2, '--sea-null'], { stdio: 'pipe' });
      const p2 = fs.readFileSync(out2, 'utf8');
      const r2 = p2.indexOf('WHEN 111 THEN NULL') >= 0 && p2.indexOf('WHEN 2657946 THEN 408') >= 0;
      const outSql = path.join(tmp, 'mini16-dem.sql');
      cp.execFileSync(process.execPath, [tool, '--sql', sql16, '--grid', gridPath, '--out-sql', outSql], { stdio: 'pipe' });
      const s2 = fs.readFileSync(outSql, 'utf8');
      const r3 = s2.indexOf("'CH',408,100") >= 0 && s2.indexOf("'CH',-3800,100") >= 0 && s2.indexOf("'CH',-9999,100,'Europe/Zurich','ZH',222") >= 0 && s2.indexOf("'CH',500,100") >= 0;
      const sql8 = path.join(tmp, 'mini8.sql');
      fs.writeFileSync(sql8, "INSERT INTO orte (name, norm, lat, lon, cc, dem, gh, lastmod) VALUES\n('Zuerich','zuerich',47.3769,8.5417,'CH',-9999,'sp000000','2026-01-01');\n");
      const out3 = path.join(tmp, 'patch8.sql');
      cp.execFileSync(process.execPath, [tool, '--sql', sql8, '--grid', gridPath, '--out', out3], { stdio: 'pipe' });
      const p3 = fs.readFileSync(out3, 'utf8');
      const r4 = p3.indexOf("SET dem = 408 WHERE norm = 'zuerich' AND lat = 47.3769 AND lon = 8.5417") >= 0;
      return r1 && r2 && r3 && r4;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  })());

  // --- tools/import-geonames.php: CLI-only, streamt allCountries.txt direkt in die MySQL-DB auf dem Server ---
  ok('tools/import-geonames.php: CLI-only (Web-Aufruf -> 404), liest db-lesen.local.php, erkennt Spalten via INFORMATION_SCHEMA, prepared INSERT + Transaktionen, geohash/norm wie upgrade-ort-db.py, CC-BY, dry-run', (function () {
    const t = path.join(__dirname, '..', 'tools', 'import-geonames.php');
    if (!fs.existsSync(t)) return false;
    const s = fs.readFileSync(t, 'utf8');
    return s.indexOf("PHP_SAPI !== 'cli'") >= 0 && s.indexOf('http_response_code(404)') >= 0
      && s.indexOf("db-lesen.local.php") >= 0 && s.indexOf('INFORMATION_SCHEMA.COLUMNS') >= 0
      && s.indexOf('prepare(') >= 0 && s.indexOf('beginTransaction') >= 0 && s.indexOf('--dry-run') >= 0
      && s.indexOf("'0123456789bcdefghjkmnpqrstuvwxyz'") >= 0 && s.indexOf('function norm_sql') >= 0
      && s.indexOf('creativecommons.org/licenses/by/4.0') >= 0 && s.indexOf('fgets($fh)') >= 0;
  })());

  // --- iata aus alternateNamesV2 + Tagesdelta-Sync (tools/fill-iata-altnames.py, tools/sync-ort-db-daily.py) ---
  ok('tools/fill-iata-altnames.py + tools/sync-ort-db-daily.py: vorhanden, iata nur aus isolanguage=iata (3 Grossbuchstaben), UPDATE ... CASE geonameid ... AND (iata IS NULL ...); Delta: DELETE nach geonameid + INSERT 18 Spalten inkl. alt3, norm/geohash wie upgrade-ort-db.py, CC-BY-Hinweis', (function () {
    const fi = path.join(__dirname, '..', 'tools', 'fill-iata-altnames.py');
    const sy = path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py');
    if (!fs.existsSync(fi) || !fs.existsSync(sy)) return false;
    const a = fs.readFileSync(fi, 'utf8'), b = fs.readFileSync(sy, 'utf8');
    return a.indexOf("iso == 'iata'") >= 0 && a.indexOf('CASE geonameid') >= 0 && a.indexOf("iata IS NULL OR iata = ''") >= 0 && a.indexOf('creativecommons.org/licenses/by/4.0') >= 0
      && b.indexOf('DELETE FROM orte WHERE geonameid') >= 0 && b.indexOf("COLS = 'name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, alt2, alt3, iata, gh, lastmod'") >= 0 && b.indexOf('INSERT INTO orte ({COLS})') >= 0
      && b.indexOf("_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'") >= 0 && b.indexOf('def norm_sql') >= 0 && b.indexOf('creativecommons.org/licenses/by/4.0') >= 0;
  })());
  ok('funktional: fill-iata-altnames.py filtert iata-Codes korrekt (nur isolanguage=iata + ^[A-Z]{3}$) und sync-ort-db-daily.py mappt 19-Felder-Zeile auf 18-Spalten-INSERT (alt/alt2/alt3) + DELETEs', (function () {
    const os = require('os');
    const cp = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ortdb-sync-'));
    try {
      const an = path.join(tmp, 'alternateNamesV2.txt');
      fs.writeFileSync(an, '1\t2657884\tiata\tZRH\t1\t0\t\t\t\n2\t111\tiata\tAB\t0\t0\t\t\t\n3\t222\ticao\tZZZZ\t0\t0\t\t\t\n4\t333\tiata\tGVA\t1\t0\t\t\t\n');
      const outIata = path.join(tmp, 'iata.patch.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'fill-iata-altnames.py'), '--altnames', an, '--out', outIata], { stdio: 'pipe' });
      const pi = fs.readFileSync(outIata, 'utf8');
      const r1 = pi.indexOf("WHEN 2657884 THEN 'ZRH'") >= 0 && pi.indexOf("WHEN 333 THEN 'GVA'") >= 0
        && pi.indexOf('WHEN 111 ') < 0 && pi.indexOf('ZZZZ') < 0 && pi.indexOf('CC BY 4.0') >= 0;
      const mod = path.join(tmp, 'modifications-2026-12-05.txt');
      fs.writeFileSync(mod, '9999999\tTestort\tTestort\tTest Ort,Testdörfli\t47.5\t8.5\tP\tPPL\tCH\t\tZH\t\t\t\t123\t500\t512\tEurope/Zurich\t2026-12-05\n');
      const del = path.join(tmp, 'deletes-2026-12-05.txt');
      fs.writeFileSync(del, '8888888\tAltort\tgelöscht\n');
      const outSync = path.join(tmp, 'sync.patch.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), '--mod', mod, '--del', del, '--out', outSync], { stdio: 'pipe' });
      const ps = fs.readFileSync(outSync, 'utf8');
      const r2 = ps.indexOf('DELETE FROM orte WHERE geonameid IN (8888888);') >= 0
        && ps.indexOf('DELETE FROM orte WHERE geonameid = 9999999;') >= 0
        && ps.indexOf("('Testort','testort',47.500000,8.500000,'CH',512,123,'Europe/Zurich','ZH',9999999,'PPL','','Testdörfli','','',NULL,'") >= 0
        && /'[0-9bcdefghjkmnpqrstuvwxyz]{9}','2026-12-05'\)/.test(ps);
      return r1 && r2;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  })());

  // --- alt-Spalte per orte_alt + Alternativnamen-Deltas (build-orte-alt.py, sync --altmod/--altdel) ---
  ok('build-orte-alt.py: CREATE TABLE orte_alt (id, geonameid, name) + idx_oa_gid, link/post ausgeschlossen, CC-BY + GRANT-Hinweis; sync-ort-db-daily.py: --altmod/--altdel -> DELETE FROM orte_alt + INSERT + UPDATE orte SET alt = COALESCE((SELECT GROUP_CONCAT ... orte_alt.geonameid = orte.geonameid) ...)', (function () {
    const ba = path.join(__dirname, '..', 'tools', 'build-orte-alt.py');
    const sy = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), 'utf8');
    if (!fs.existsSync(ba)) return false;
    const a = fs.readFileSync(ba, 'utf8');
    return a.indexOf('CREATE TABLE IF NOT EXISTS orte_alt') >= 0 && a.indexOf('KEY idx_oa_gid (geonameid)') >= 0
      && a.indexOf("SKIP_ISO = ('link', 'post', 'wkdt')") >= 0 && a.indexOf('GRANT SELECT ON notfallblatt.orte_alt') >= 0
      && a.indexOf("--langs") >= 0 && a.indexOf('--max-per-entry') >= 0 && a.indexOf('--max-len') >= 0
      && a.indexOf('--max-total') >= 0
      && a.indexOf('creativecommons.org/licenses/by/4.0') >= 0
      && sy.indexOf('--altmod') >= 0 && sy.indexOf('--altdel') >= 0
      && sy.indexOf('DELETE FROM orte_alt WHERE id IN (') >= 0
      && sy.indexOf('INSERT INTO orte_alt (id, geonameid, name) VALUES') >= 0
      && sy.indexOf('UPDATE orte SET alt = COALESCE((SELECT GROUP_CONCAT(name ORDER BY name SEPARATOR') >= 0
      && sy.indexOf('orte_alt.geonameid = orte.geonameid') >= 0;
  })());
  ok('funktional: build-orte-alt.py ignoriert link/post; sync --altmod/--altdel erzeugt orte_alt-Patch + alt-Rebuild für betroffene geonameids', (function () {
    const os = require('os');
    const cp = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ortaltsync-'));
    try {
      const an = path.join(tmp, 'alternateNamesV2.txt');
      fs.writeFileSync(an, '1\t2657884\tde\tZuerich\t1\t0\t0\t0\t\t\n2\t2657884\tlink\thttps://example.org\t0\t0\t0\t0\t\t\n3\t2657884\tpost\t8000\t0\t0\t0\t0\t\t\n');
      const outAlt = path.join(tmp, 'orte-alt.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'build-orte-alt.py'), '--altnames', an, '--out', outAlt], { stdio: 'pipe' });
      const pa = fs.readFileSync(outAlt, 'utf8');
      const r1 = pa.indexOf('CREATE TABLE IF NOT EXISTS orte_alt') >= 0 && pa.indexOf("(1,2657884,'Zuerich')") >= 0
        && pa.indexOf('example.org') < 0 && pa.indexOf("'8000'") < 0;
      const altmod = path.join(tmp, 'alternateNamesModifications-2026-12-05.txt');
      fs.writeFileSync(altmod, '55\t9999999\tde\tNeuer Name\t1\t0\t0\t0\t\t\n');
      const altdel = path.join(tmp, 'alternateNamesDeletes-2026-12-05.txt');
      fs.writeFileSync(altdel, '66\t8888888\tAlt Name\tkommentar\n');
      const outSync = path.join(tmp, 'altsync.patch.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), '--altmod', altmod, '--altdel', altdel, '--out', outSync], { stdio: 'pipe' });
      const ps = fs.readFileSync(outSync, 'utf8');
      const r2 = ps.indexOf('DELETE FROM orte_alt WHERE id IN (66,55);') >= 0
        && ps.indexOf("INSERT INTO orte_alt (id, geonameid, name) VALUES\n(55,9999999,'Neuer Name');") >= 0
        && ps.indexOf('SET SESSION group_concat_max_len = 4096;') >= 0
        && ps.indexOf('UPDATE orte SET alt = COALESCE((SELECT GROUP_CONCAT(name ORDER BY name SEPARATOR') >= 0
        && ps.indexOf('WHERE geonameid IN (8888888,9999999);') >= 0;
      return r1 && r2;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  })());

  ok('Alternativnamen werden vor dem Kappen priorisiert (kurz vor lang statt Feldreihenfolge): sonst schneidet das 240-Zeichen-Budget genau die Exonyme weg. nf_alt_latein_anteil + usort in alt-auswahl.php, alt_latein_anteil + sort in sync-ort-db-daily.py, Regressionstest im PHP-Selbsttest', (function () {
    const a = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-auswahl.php'), 'utf8');
    const py = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), 'utf8');
    const t = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-alt-auswahl.php'), 'utf8');
    return a.indexOf('function nf_alt_latein_anteil(') >= 0
      && a.indexOf('usort($alle') >= 0
      && a.indexOf('array_slice($alle, 0, $maxNamen)') >= 0
      && a.indexOf('count($alle) >= 500') >= 0
      && py.indexOf('def alt_latein_anteil(') >= 0
      && py.indexOf('alle.sort(') >= 0
      && py.indexOf('return alle[:max_namen]') >= 0
      && t.indexOf('lange alphabetische Liste: Zurich und Zurigo bleiben erhalten') >= 0
      && t.indexOf('nf_alt_latein_anteil') >= 0;
  })());

  ok('Alternativnamen: reine Kennungen (ZRH, ABCDE) und Kleinschreib-Umschriften ohne Grossbuchstaben (zyryk) sind keine Alternativnamen, und vor dem Kappen rangiert gleicher Anfangsbuchstabe wie der Hauptname, dann natuerliche Gross-/Kleinschreibung (Zurigo/Zirik vor ZUERICH), dann lateinische Schrift, dann kurz vor lang – PHP und Python mit derselben Regel, Regressionstest im PHP-Selbsttest', (function () {
    const a = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-auswahl.php'), 'utf8');
    const py = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), 'utf8');
    const t = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-alt-auswahl.php'), 'utf8');
    return a.indexOf("preg_match('/^[A-Z]{2,5}$/', $name)") >= 0
      && a.indexOf('use ($eigenanfang, $vorrang)') >= 0
      && a.indexOf("'/^\\p{Lu}\\p{Ll}/u'") >= 0
      && py.indexOf("ALT_CODE = re.compile(r'^[A-Z]{2,5}$')") >= 0
      && py.indexOf('if ALT_CODE.match(name):') >= 0
      && py.indexOf("eigenanfang = eigen[0] if eigen else ''") >= 0
      && py.indexOf('n[:1].isupper() and n[1:2].islower()') >= 0
      && a.indexOf("preg_match('/\\p{Lu}/u', $name)") >= 0
      && py.indexOf('if not any(ch.isupper() for ch in name):') >= 0
      && t.indexOf('Kleinschreib-Umschriften (zyryk) fallen weg') >= 0
      && t.indexOf('Kennungen (IATA/ICAO/LOCODE wie ZRH, ABCDE) sind keine Alternativnamen') >= 0
      && t.indexOf('GROSSBUCHSTABEN-Umschrift rankt hinter der natuerlichen Schreibweise') >= 0
      && t.indexOf('gleicher Anfangsbuchstabe wie der Hauptname zuerst (Zurigo vor Cirihe)') >= 0;
  })());

  ok('alt-Spalte (VARCHAR(255)): tools/alt-auswahl.php waehlt die Namen aus (Hauptname/Dubletten/reine Zahlen/ueberlange Namen raus, | und Zeilenumbruch entschaerft, Budget inkl. Kommas, max 12 Namen, kein Name zerteilt); import-geonames.php und sync-ort-db-daily.py nutzen dieselbe Auswahl, die CI fuehrt den Selbsttest aus', (function () {
    const a = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-auswahl.php'), 'utf8');
    const i = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-geonames.php'), 'utf8');
    const sy = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), 'utf8');
    const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    const test = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-alt-auswahl.php'), 'utf8');
    return a.indexOf('function nf_alt_auswahl(') >= 0
      && a.indexOf('function nf_alt_budget(') >= 0
      && a.indexOf('function nf_alt_norm(') >= 0
      && a.indexOf('function nf_alt_laenge(') >= 0
      && a.indexOf('function nf_alt_kandidaten(') >= 0
      && a.indexOf('function nf_alt_teile(') >= 0
      && a.indexOf("preg_match('/^[\\d\\s.,-]+$/', $name)") >= 0
      && a.indexOf('if ($outLen + $laenge > $budget)') >= 0
      && a.indexOf('for ($k = 0; $k <= 2; $k++)') >= 0
      && a.indexOf("'alt3' => $spalten[2]") >= 0
      && a.indexOf('isset($gesehen[$n])') >= 0
      && a.indexOf('$n === $eigennorm') >= 0
      && a.indexOf('nf_alt_laenge($name) > $maxName') >= 0
      && a.indexOf('mb_strlen($s, \'UTF-8\')') >= 0
      && i.indexOf("require_once __DIR__ . '/alt-auswahl.php'") >= 0
      && i.indexOf('nf_alt_teile($p[3], $p[1], $altBudget)') >= 0
      && i.indexOf("'alt2' => 'VARCHAR(255) NULL'") >= 0
      && i.indexOf("'alt3' => 'VARCHAR(255) NULL'") >= 0
      && sy.indexOf('alt_teile(p[3], p[1], alt_max)') >= 0
      && i.indexOf('CHARACTER_MAXIMUM_LENGTH') >= 0
      && i.indexOf("'alt' => 'VARCHAR(255) NULL'") >= 0
      && i.indexOf("'alt-max:'") >= 0
      && sy.indexOf('def alt_auswahl(') >= 0 && sy.indexOf('def alt_teile(') >= 0
      && sy.indexOf("'--alt-max'") >= 0
      && ci.indexOf('php tools/test-alt-auswahl.php') >= 0
      && ci.indexOf('php -l tools/alt-auswahl.php') >= 0
      && test.indexOf('nf_alt_auswahl(') >= 0;
  })());

  ok('funktional: sync-ort-db-daily.py kuerzt das alt-Feld auf das Budget (VARCHAR(255)): Hauptname, reine Zahlen und Dubletten raus, kein Name zerteilt, --alt-max steuert die Grenze', (function () {
    const os = require('os');
    const cp = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ortaltsync2-'));
    try {
      const namen = [];
      for (let i = 1; i <= 40; i++) { namen.push('Ort' + String(i).padStart(2, '0') + 'xxxxxxx'); }
      const feld = ['Langort', '8001', namen[0], 'LANGORT'].concat(namen.slice(0, 39)).join(',');
      const mod = (altMax) => path.join(tmp, 'mod-' + altMax + '.txt');
      const zeile = (alt) => ['9999999', 'Langort', 'Langort', alt, '47.5', '8.5', 'P', 'PPL', 'CH', '', 'ZH', '', '', '', '123', '500', '512', 'Europe/Zurich', '2026-12-05'].join('\t') + '\n';
      fs.writeFileSync(mod(240), zeile(feld));
      fs.writeFileSync(mod(60), zeile(feld));
      const lauf = (altMax) => {
        const out = path.join(tmp, 'sync-' + altMax + '.patch.sql');
        cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'sync-ort-db-daily.py'), '--mod', mod(altMax), '--alt-max', String(altMax), '--out', out], { stdio: 'pipe' });
        return fs.readFileSync(out, 'utf8');
      };
      const ps240 = lauf(240);
      const ps60 = lauf(60);
      const lang = namen.slice(0, 18).join(',');
      const lang2 = namen.slice(18, 36).join(',');
      const lang3 = namen.slice(36, 39).join(',');
      const kurz = namen.slice(0, 4).join(',');
      const kurz2 = namen.slice(4, 8).join(',');
      const kurz3 = namen.slice(8, 12).join(',');
      return ps240.indexOf(",'" + lang + "','" + lang2 + "','" + lang3 + "',NULL,'") >= 0
        && ps60.indexOf(",'" + kurz + "','" + kurz2 + "','" + kurz3 + "',NULL,'") >= 0
        && ps240.indexOf('8001') < 0
        && ps240.indexOf('LANGORT') < 0
        && ps240.indexOf(",'Langort") < 0
        && laengenOk(ps240, 240) && laengenOk(ps60, 60);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    function laengenOk(sql, budget) {
      const m = sql.match(/,'([^']*)','([^']*)','([^']*)',NULL,'[0-9bcdefghjkmnpqrstuvwxyz]{9}'/);
      if (!m) { return false; }
      return [m[1], m[2], m[3]].every((alt) => alt === '' || (alt.length <= budget && alt.split(',').every((n) => n.length === 12)));
    }
  })());

  ok('tools/backfill-alt.sh: Einmal-Lauf-Wrapper (PHP-Suche inkl. /usr/bin/php und /opt/plesk/php/*, prueft allCountries.txt, setzt --nur-alt --state --maxtime 0, meldet FERTIG und startet nicht erneut), README nennt ihn', (function () {
    const b = fs.readFileSync(path.join(__dirname, '..', 'tools', 'backfill-alt.sh'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return b.indexOf('/usr/bin/php') >= 0
      && b.indexOf('/opt/plesk/php/*/bin/php') >= 0
      && b.indexOf('--nur-alt') >= 0 && b.indexOf('--state "$STATE"') >= 0
      && b.indexOf('MAXTIME="${MAXTIME:-0}"') >= 0
      && b.indexOf('FERTIG: alt/alt2/alt3 sind bereits nachgezogen') >= 0
      && b.indexOf('allCountries.txt fehlt') >= 0
      && b.indexOf('set -eu') >= 0
      && r.indexOf('tools/backfill-alt.sh') >= 0;
  })());

  ok('tools/backfill-alt.sh --pruefen: Selbsttest ohne Schreibzugriff (PHP-Version, allCountries.txt-Groesse, Schreibrecht auf private/, State-Stand, db-schreiben.local.php nur auf Existenz) mit klarem Bereit-Ergebnis und Exit-Code; README erklaert Aufruf ueber /bin/sh und den 1-Sekunden-Fehler im Log', (function () {
    const b = fs.readFileSync(path.join(__dirname, '..', 'tools', 'backfill-alt.sh'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return b.indexOf('--pruefen|--check') >= 0
      && b.indexOf('schreibt nichts') >= 0
      && b.indexOf('PHP:     NICHT GEFUNDEN') >= 0
      && b.indexOf('Quelle:  FEHLT') >= 0
      && b.indexOf('Zugang:  FEHLT') >= 0
      && b.indexOf('Inhalt wird nicht angezeigt') >= 0
      && b.indexOf('Bereit:  ja') >= 0 && b.indexOf('Bereit:  NEIN') >= 0
      && b.indexOf('exit "$ok"') >= 0
      && b.indexOf('mkdir -p "$PRIV" 2>/dev/null') >= 0
      && b.indexOf('Ext:     pdo_mysql OK') >= 0
      && b.indexOf('Ext:     pdo_mysql FEHLT') >= 0
      && b.indexOf('ergebnis="Bereit:  NEIN - Details darunter"') >= 0
      && r.indexOf('--pruefen') >= 0 && r.indexOf('/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh') >= 0;
  })());

  ok('Runbook/README: der wiederkehrende --nur-alt-Job hat --reset (sonst endet er sofort, weil die State-Datei nach dem Lauf FERTIG enthaelt)', (function () {
    const d = fs.readFileSync(path.join(__dirname, '..', 'cron-db-aktualisierung.md'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return d.indexOf('--nur-alt --alt-max 240 --state') >= 0 && d.indexOf('--reset --maxtime 0') >= 0
      && d.indexOf('--reset` ist Pflicht') >= 0
      && r.indexOf('wiederkehrenden') >= 0 && r.indexOf('--reset') >= 0;
  })());

  ok('cron-db-aktualisierung.md: Runbook nennt die drei Jobs mit Zeitplan und absoluten Pfaden (Delta 0 4 * * *, Volldump 0 3 1 * *, Nachlauf einmalig), PHP 8.5.13 statt 7.2.24, Einzeilen-Regel, privates Verzeichnis, SQL-Kontrollen und die Fehlersuche; README verlinkt es', (function () {
    const d = fs.readFileSync(path.join(__dirname, '..', 'cron-db-aktualisierung.md'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return d.indexOf('0 4 * * *') >= 0 && d.indexOf('0 3 1 * *') >= 0 && d.indexOf('0 2 * * *') >= 0
      && d.indexOf('/opt/plesk/php/8.5/bin/php') >= 0 && d.indexOf('8.5.13') >= 0
      && d.indexOf('/var/www/vhosts/fotoweb.li/private') >= 0
      && d.indexOf('import-delta.php --dry-run') >= 0
      && d.indexOf('backfill-alt.sh --pruefen') >= 0
      && d.indexOf('chrootsh: syntax error near unexpected token') >= 0
      && d.indexOf('cd: too many arguments') >= 0
      && d.indexOf('SELECT COUNT(*) AS orte') >= 0
      && d.indexOf('eine Zeile') >= 0
      && r.indexOf('cron-db-aktualisierung.md') >= 0;
  })());

  ok('tools/pruef-db.php: prueft Zugangsdatei, Verbindung, Tabelle orte, Spalte alt (alt2/alt3 nur als Hinweis) und Schreibrechte (DELETE/UPDATE in Transaktion mit rollBack), nie das Passwort; backfill-alt.sh nutzt es in --pruefen (Zeile DB:) und vor dem Lauf, CI lintet die Datei, README und Runbook nennen es', (function () {
    const p = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-db.php'), 'utf8');
    const b = fs.readFileSync(path.join(__dirname, '..', 'tools', 'backfill-alt.sh'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    const d = fs.readFileSync(path.join(__dirname, '..', 'cron-db-aktualisierung.md'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return p.indexOf('db-schreiben.local.php') >= 0
      && p.indexOf('SELECT 1 FROM orte LIMIT 1') >= 0
      && p.indexOf("DELETE FROM orte WHERE geonameid = -1") >= 0
      && p.indexOf("UPDATE orte SET alt = alt WHERE geonameid = -1") >= 0
      && p.indexOf('rollBack') >= 0
      && p.indexOf('--quiet') >= 0
      && p.indexOf('ist_platzhalter') >= 0 && p.indexOf('DATENBANKNAME') >= 0
      && p.indexOf("/../../private/db-schreiben.local.php") >= 0
      && p.indexOf("/../geschuetzt/db-schreiben.local.php") >= 0
      && p.indexOf("/../../private/db-lesen.local.php") >= 0
      && p.indexOf('Platzhalter: ') >= 0 && p.indexOf('nicht ersetzt') >= 0
      && p.indexOf('ALTER TABLE orte ADD COLUMN') >= 0
      && p.indexOf('SHOW GRANTS FOR CURRENT_USER()') >= 0
      && p.indexOf('wird beim Lauf angelegt') >= 0
      && p.indexOf("foreach (['alt', 'alt2', 'alt3'] as $c)") >= 0
      && p.indexOf('DB_PASS') >= 0 && p.indexOf("sagen('Passwort") < 0
      && b.indexOf('pruef-db.php') >= 0 && b.indexOf('DB:      OK') >= 0
      && b.indexOf('die Datenbank ist fuer den Nachlauf nicht bereit') >= 0
      && c.indexOf('php -l tools/pruef-db.php') >= 0
      && r.indexOf('pruef-db.php') >= 0 && d.indexOf('pruef-db.php') >= 0;
  })());

  ok('tools/rebuild-orte.sh: Neuaufbau der Tabelle mit Nacharbeit – Sicherheitsabfrage ohne --ja, --pruefen ohne Schreibzugriff, --fresh-Import, danach fill-iata.php und fill-dem-etopo1.php (Patch), Selbst-Logging nach private/rebuild.log, Hinweis auf Backup und Ausfallzeit; Runbook beschreibt Variante B inkl. offener Patch-Nacharbeit', (function () {
    const b = fs.readFileSync(path.join(__dirname, '..', 'tools', 'rebuild-orte.sh'), 'utf8');
    const d = fs.readFileSync(path.join(__dirname, '..', 'cron-db-aktualisierung.md'), 'utf8');
    return b.indexOf('--fresh') >= 0 && b.indexOf('--ja') >= 0
      && b.indexOf('--pruefen|--check') >= 0
      && b.indexOf('Wirklich starten?') >= 0 && b.indexOf('abgebrochen - nichts geaendert') >= 0
      && b.indexOf('fill-iata.php') >= 0 && b.indexOf('fill-dem-etopo1.php') >= 0
      && b.indexOf('rebuild.log') >= 0
      && b.indexOf('Vorher Backup machen') >= 0
      && b.indexOf('TRUNCATE orte') >= 0
      && d.indexOf('Variante B') >= 0 && d.indexOf('rebuild-orte.sh') >= 0
      && d.indexOf('dem-etopo1.patch.sql') >= 0;
  })());

  ok('tools/backfill-alt.sh: Cron-Fall ohne Umleitung – das Skript loggt selbst nach private/alt.log (nur wenn stdout kein TTY ist, per exec >>), weicht auf ./geschuetzt aus, wenn ../private nicht anlegbar ist, und der README-Cron kommt ohne ">>" aus (Umleitung in ein fehlendes Verzeichnis bricht die Shell vor dem Skript ab: Fehler nach 1 Sekunde ohne Log)', (function () {
    const b = fs.readFileSync(path.join(__dirname, '..', 'tools', 'backfill-alt.sh'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return b.indexOf('LOG="${LOG:-$PRIV/alt.log}"') >= 0
      && b.indexOf('[ ! -t 1 ]') >= 0 && b.indexOf('BACKFILL_GELOGGT') >= 0
      && b.indexOf('exec >>"$LOG" 2>&1') >= 0
      && b.indexOf('Start (Log: $LOG)') >= 0
      && b.indexOf('mkdir -p "$ROOT/geschuetzt" 2>/dev/null') >= 0
      && b.indexOf('weiche auf $ROOT/geschuetzt aus') >= 0
      && r.indexOf('0 2 * * *') >= 0 && r.indexOf('ohne Umleitung') >= 0
      && r.indexOf('backfill-alt.sh >> /var/www') < 0
      && r.indexOf('Fehler nach 1 Sekunde') >= 0;
  })());

  ok('tools/backfill-alt.sh: PHP-Wahl und Syntax-Sperre – sucht alle Binaries (Plesk, /usr/bin/php8.*, PATH, PHP_SUCHPFAD), nimmt die hoechste PHP_VERSION_ID (nicht das erste Binary), formatiert 80301 als 8.3.1 und prueft vor dem Lauf php -l auf import-geonames.php/alt-auswahl.php; --pruefen listet alle Binaries mit Version, README warnt vor PHP 7.2', (function () {
    const b = fs.readFileSync(path.join(__dirname, '..', 'tools', 'backfill-alt.sh'), 'utf8');
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return b.indexOf('php_kandidaten') >= 0 && b.indexOf('PHP_SUCHPFAD') >= 0
      && b.indexOf('PHP_VERSION_ID') >= 0
      && b.indexOf('echo "$((vid/10000)).$(((vid/100)%100)).$((vid%100))"') >= 0
      && b.indexOf('hoechste') >= 0
      && b.indexOf('php_prueft_syntax') >= 0 && b.indexOf('"$PHP" -l "$1"') >= 0
      && b.indexOf('kann tools/import-geonames.php nicht auswerten') >= 0
      && b.indexOf('alle gefundenen Binaries') >= 0
      && b.indexOf('Syntax:  ') >= 0
      && r.indexOf('7.2.24') >= 0 && r.indexOf('hoechste Version') >= 0
      && r.indexOf('8.5.13') >= 0 && r.indexOf('/opt/plesk/php/8.5/bin/php') >= 0
      && b.indexOf('/opt/plesk/php/8.5/bin/php') >= 0;
  })());

  ok('Nachlauf fuer bestehende Zeilen: tools/import-geonames.php --nur-alt setzt alt/alt2/alt3 per UPDATE (kein INSERT/TRUNCATE), merkt den Byte-Offset in --state, macht beim naechsten Lauf weiter und schreibt am Ende FERTIG; --reset startet neu; der fruehere Web-Wrapper run-import.php ist geloescht', (function () {
    const i = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-geonames.php'), 'utf8');
    const rd = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    return i.indexOf("'nur-alt'") >= 0 && i.indexOf("'state:'") >= 0 && i.indexOf("'reset'") >= 0
      && i.indexOf("$nurAlt = isset($opts['nur-alt']);") >= 0
      && i.indexOf("UPDATE orte SET alt = ?, alt2 = ?, alt3 = ? WHERE geonameid = ?") >= 0
      && i.indexOf('$fresh = isset($opts[\'fresh\']) && !$nurAlt;') >= 0
      && i.indexOf('fseek($fh, $offset);') >= 0
      && i.indexOf("'FERTIG'") >= 0
      && i.indexOf("if ($eof) { @file_put_contents($statePfad, 'FERTIG'); }") >= 0
      && i.indexOf('$statePos = ftell($fh);') >= 0
      && i.indexOf('@file_put_contents($statePfad, (string) $statePos);') >= 0
      && i.indexOf('$statePos = ftell($fh);') < i.indexOf('fclose($fh);')
      && i.indexOf("['alt'], $map['alt2'], $map['alt3'], $map['geonameid']") >= 0
      && rd.indexOf('--nur-alt') >= 0;
  })());

  ok('Cron-Takt dokumentiert: Voll-Import monatlich am 1. um 03:00 (0 3 1 * *), Tagesdelta taeglich 04:00 (0 4 * * *), Nachholen per --date bzw. Voll-Import; beide Logs und der --dry-run-Test stehen in der Anleitung', (function () {
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    const d = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-delta.php'), 'utf8');
    return r.indexOf('**1. des Monats, 03:00**') >= 0
      && r.indexOf('`0 3 1 * *`') >= 0
      && r.indexOf('(Voll-Import, **monatlich am 1.**)') >= 0
      && r.indexOf('`0 4 * * *`') >= 0
      && r.indexOf('--date YYYY-MM-DD') >= 0
      && r.indexOf('private/delta.log') >= 0
      && r.indexOf('--dry-run') >= 0
      && d.indexOf('monatlich am 1. um 03:00') >= 0;
  })());

  ok('README dokumentiert die zwei DB-Rollen: db-lesen.local.php = SELECT-only fuer den Web-Endpunkt (ort-db.php), db-schreiben.local.php = Schreib-User fuer import-geonames.php/import-delta.php/run-import.php; inkl. Verbot, die Rollen zu tauschen, Suchreihenfolge und Rechte', (function () {
    const r = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
    const i = r.indexOf('### Datenbank-Benutzer: zwei Rollen, strikt getrennt');
    if (i < 0) { return false; }
    const abschnitt = r.slice(i, r.indexOf('- **Sicherheit:**', i));
    return abschnitt.indexOf('`db-lesen.local.php`') >= 0
      && abschnitt.indexOf('`db-schreiben.local.php`') >= 0
      && abschnitt.indexOf('**nur SELECT**') >= 0
      && abschnitt.indexOf('**Schreib-User**') >= 0
      && abschnitt.indexOf('**Schreib-User** (hat alle Rechte') >= 0
      && abschnitt.indexOf('ort-db.php') >= 0
      && abschnitt.indexOf('tools/import-delta.php') >= 0
      && abschnitt.indexOf('Nie** den Schreib-User in `db-lesen.local.php`') >= 0
      && abschnitt.indexOf('Nie** den SELECT-User in `db-schreiben.local.php`') >= 0
      && abschnitt.indexOf('keine Schreibrechte auf orte') >= 0
      && abschnitt.indexOf('`../../private/`') >= 0
      && abschnitt.indexOf('tools/db-schreiben.example.php') >= 0
      && abschnitt.indexOf('`700`') >= 0 && abschnitt.indexOf('`600`') >= 0;
  })());

  ok('Zugangsdaten geschuetzt: Root-.htaccess sperrt /private UND /geschuetzt (404; der alte Name bleibt gesperrt) und *.local.php/*.log/*.sql (Require all denied), geschuetzt/.htaccess sperrt sein Verzeichnis komplett, .gitignore ignoriert geschuetzt/* ausser der Schutzdatei; die Importe suchen private/ ausserhalb von httpdocs zuerst', (function () {
    const h = fs.readFileSync(path.join(__dirname, '..', '.htaccess'), 'utf8');
    const ph = fs.readFileSync(path.join(__dirname, '..', 'geschuetzt', '.htaccess'), 'utf8');
    const gi = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8');
    const d = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-delta.php'), 'utf8');
    const g = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-geonames.php'), 'utf8');
    return h.indexOf('RedirectMatch 404 ^/private(/|$)') >= 0
      && h.indexOf('RedirectMatch 404 ^/geschuetzt(/|$)') >= 0
      && h.indexOf('RedirectMatch 404 ^/tools(/|$)') >= 0
      && /FilesMatch "\^\(ort-db\\\.local\\\.php\|\.\*\\\.local\\\.php\|/.test(h)
      && h.indexOf('Require all denied') >= 0
      && ph.indexOf('Require all denied') >= 0
      && ph.indexOf('Order allow,deny') >= 0
      && h.indexOf('\\.php\\..+$') >= 0
      && h.indexOf('run-import.php.alt') >= 0
      && h.indexOf('.*\\.md') >= 0
      && h.indexOf('cron-db-aktualisierung.md') >= 0
      && gi.indexOf('db-lesen.local.php') >= 0 && gi.indexOf('db-schreiben.local.php') >= 0
      && gi.indexOf('geschuetzt/*') >= 0 && gi.indexOf('!geschuetzt/.htaccess') >= 0
      && d.indexOf("__DIR__ . '/../../private/db-schreiben.local.php'") >= 0
      && d.indexOf("__DIR__ . '/../geschuetzt/db-schreiben.local.php'") >= 0
      && d.indexOf('dirname(__DIR__, 2)') >= 0
      && g.indexOf("__DIR__ . '/../../private/db-schreiben.local.php'") >= 0;
  })());

  ok('tools/import-delta.php (Cron-Ersatz fuer curl+python3+mysql): findet das neueste Delta der letzten 8 Tage, laedt modifications/deletes, DELETE + INSERT je geonameid, gleiche Feature-Auswahl wie der Voll-Import, alt ueber alt-auswahl.php, Zeitbudget und --dry-run; tools/geo-util.php + tools/delta-parse.php sind reine Helfer mit CI-Selbsttest', (function () {
    const d = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-delta.php'), 'utf8');
    const g = fs.readFileSync(path.join(__dirname, '..', 'tools', 'geo-util.php'), 'utf8');
    const p = fs.readFileSync(path.join(__dirname, '..', 'tools', 'delta-parse.php'), 'utf8');
    const t = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-import-delta.php'), 'utf8');
    const ci = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return d.indexOf("PHP_SAPI !== 'cli'") >= 0
      && d.indexOf('download.geonames.org/export/dump/') >= 0
      && d.indexOf('nf_delta_datum_kandidaten(') >= 0
      && d.indexOf('nf_delta_gewuenscht($z, $features, $minPop)') >= 0
      && d.indexOf('DELETE FROM orte WHERE geonameid = ?') >= 0
      && d.indexOf('INSERT INTO orte (') >= 0
      && d.indexOf('CHARACTER_MAXIMUM_LENGTH') >= 0
      && d.indexOf('nf_alt_teile($z[\'alt\'], $z[\'name\'], $altBudget)') >= 0
      && d.indexOf('nf_gh_encode($lat, $lon)') >= 0
      && d.indexOf('beginTransaction') >= 0 && d.indexOf('inTransaction()') >= 0
      && d.indexOf('--maxtime') >= 0 && d.indexOf('--dry-run') >= 0 && d.indexOf('--keep') >= 0
      && d.indexOf('db-lesen.local.php') >= 0
      && d.indexOf("'/../geschuetzt/db-schreiben.local.php'") >= 0
      && d.indexOf('db-schreiben.example.php') >= 0
      && d.indexOf('keine Zugangsdatei gefunden') >= 0
      && d.indexOf('keine Schreibrechte auf orte') >= 0
      && d.indexOf('DELETE FROM orte WHERE geonameid = -1') >= 0
      && g.indexOf('function nf_gh_encode(') >= 0 && g.indexOf('function nf_norm_sql(') >= 0
      && p.indexOf('function nf_delta_zeile(') >= 0 && p.indexOf('function nf_delta_loeschid(') >= 0
      && p.indexOf('function nf_delta_gewuenscht(') >= 0 && p.indexOf('function nf_delta_datum_kandidaten(') >= 0
      && t.indexOf("nf_gh_encode(47.5, 8.5) === 'u0qn1rje8'") >= 0
      && ci.indexOf('php tools/test-import-delta.php') >= 0 && ci.indexOf('php -l tools/import-delta.php') >= 0;
  })());

  ok('tools/build-orte-alt.py: pro Ort nur die besten Namen (Vorzugsname zuerst, dann de/fr/it/en/rm, dann Rest; kurz vor lang), ohne historische/rein numerische/ueberlange Namen und ohne Dubletten (Akzente/Gross-Kleinschreibung egal); --max-per-entry kappt', (function () {
    const os = require('os');
    const cp = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ortaltsel-'));
    try {
      const an = path.join(tmp, 'alternateNamesV2.txt');
      const zuLang = 'X'.repeat(70);
      fs.writeFileSync(an, [
        '1\t111\tfr\tZurich\t0\t0\t0\t0\t\t',
        '2\t111\tde\tZuerich\t0\t0\t0\t0\t\t',
        '3\t111\tde\tZuerich\t0\t0\t0\t0\t\t',
        '4\t111\ten\tZurich\t0\t0\t0\t0\t\t',
        '5\t111\tde\tAlt-Zuerich\t0\t0\t0\t1\t\t',
        '6\t111\tpost\t8000\t0\t0\t0\t0\t\t',
        '7\t111\tlink\thttps://example.org\t0\t0\t0\t0\t\t',
        '8\t111\tde\t12345\t0\t0\t0\t0\t\t',
        '9\t111\tde\t' + zuLang + '\t0\t0\t0\t0\t\t',
        '10\t111\tit\tZurigo\t1\t0\t0\t0\t\t',
        '11\t222\ten\tOne\t0\t0\t0\t0\t\t',
        '12\t222\ten\tTwo\t0\t0\t0\t0\t\t',
        '13\t222\ten\tThree\t0\t0\t0\t0\t\t',
        '14\t222\ten\tFour\t0\t0\t0\t0\t\t',
        '15\t333\tde\t' + 'A'.repeat(50) + '\t0\t0\t0\t0\t\t',
        '16\t333\tde\t' + 'B'.repeat(50) + '\t0\t0\t0\t0\t\t',
        '17\t333\tde\t' + 'C'.repeat(50) + '\t0\t0\t0\t0\t\t',
        '18\t333\tde\t' + 'D'.repeat(50) + '\t0\t0\t0\t0\t\t'
      ].join('\n') + '\n');
      const out = path.join(tmp, 'orte-alt.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'build-orte-alt.py'), '--altnames', an, '--out', out, '--max-per-entry', '3'], { stdio: 'pipe' });
      const sql = fs.readFileSync(out, 'utf8');
      const out2 = path.join(tmp, 'orte-alt2.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'build-orte-alt.py'), '--altnames', an, '--out', out2, '--max-total', '120'], { stdio: 'pipe' });
      const sql2 = fs.readFileSync(out2, 'utf8');
      const gid333 = (sql2.match(/,\s*333,\s*'/g) || []).length;
      const reihe111 = "(10,111,'Zurigo'),(2,111,'Zuerich'),(1,111,'Zurich')";
      return sql.indexOf('CREATE TABLE IF NOT EXISTS orte_alt') >= 0
        && sql.indexOf(reihe111) >= 0
        && sql.indexOf('(11,222,\'One\'),(12,222,\'Two\'),(14,222,\'Four\')') >= 0
        && sql.indexOf('Three') < 0
        && sql.indexOf('Alt-Zuerich') < 0
        && sql.indexOf("'12345'") < 0
        && sql.indexOf(zuLang) < 0
        && sql.indexOf('example.org') < 0
        && sql.indexOf("'8000'") < 0
        && sql.indexOf("max 3 pro Ort") >= 0
        && sql.indexOf('CREATE TABLE IF NOT EXISTS orte_alt (' + String.fromCharCode(10) + '  id INT UNSIGNED PRIMARY KEY') >= 0
        && sql.indexOf('max 3 pro Ort') >= 0
        && gid333 === 2;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  })());

  ok('tools/upgrade-ort-db.py: alt-Feld mit bis zu 8 brauchbaren Alternativnamen (Hauptname selbst, Dubletten, rein numerische und ueberlange Namen raus) statt der ersten drei auf 40 Zeichen abgeschnittenen', (function () {
    const os = require('os');
    const cp = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ortaltsel2-'));
    try {
      const sql = path.join(tmp, 'ort-db.sql');
      fs.writeFileSync(sql, "INSERT INTO orte (name, norm, lat, lon, cc, dem, gh, lastmod) VALUES\n"
        + "('Zuerich','zuerich',47.377000,8.542000,'CH',429,'u0m','2026-01-01');\n");
      const gn = path.join(tmp, 'allCountries.txt');
      const zuLang = 'Y'.repeat(70);
      const zeile = (nr, name, alts, lat, lon, cc, adm1, dem, tz) => [nr, name, name, alts, lat, lon, 'P', 'PPLA', cc, '', adm1, '', '', '', '400000', '', dem, tz, '2026-01-02'].join('\t');
      fs.writeFileSync(gn, zeile('2657896', 'Zuerich', 'Zurich,Zuerich,Zurich,8001,' + zuLang, '47.377', '8.542', 'CH', 'ZH', '429', 'Europe/Zurich') + '\n'
        + zeile('2661552', 'Bern', 'Berne,Berne,Berno,3000', '46.948', '7.447', 'CH', 'BE', '542', 'Europe/Zurich') + '\n');
      const outJs = path.join(tmp, 'out.js');
      const outSql = path.join(tmp, 'out.sql');
      cp.execFileSync('python3', [path.join(__dirname, '..', 'tools', 'upgrade-ort-db.py'), '--sql', sql, '--geonames', gn, '--out-js', outJs, '--out-sql', outSql], { stdio: 'pipe' });
      const js = fs.readFileSync(outJs, 'utf8');
      return js.indexOf('|ZH|2657896|PPLA||Zurich') >= 0
        && js.indexOf('|BE|2661552|PPLA||Berne,Berno') >= 0
        && js.indexOf('Zurich,Zuerich') < 0
        && js.indexOf('8001') < 0 && js.indexOf('3000') < 0
        && js.indexOf(zuLang) < 0;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  })());

  ok('ort-db.php: ?count=1 wird VOR der lat/lon-Validierung behandelt (count=1 ohne Koordinaten -> 200 {"count":...})', (function () {
    const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8');
    const iCount = f.indexOf("if (isset($_GET['count']))");
    const iVal = f.indexOf('// Parameter validieren');
    return iCount > 0 && iVal > iCount;
  })());

  ok('ort-db.php: LIKE-ESCAPE nutzt "!" statt kaputtem Backslash (ESCAPE \'\\\\\' -> ESCAPE \'!\'), esc() maskiert !/%/_ mit !', (function () {
    const f = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8');
    return f.indexOf("ESCAPE ?") >= 0 && f.indexOf("ESCAPE \\") < 0 && f.indexOf("'" + "!" + "'") >= 0 && f.indexOf("['!!', '!%', '!_']") >= 0;
  })());

  ok('tools/import-geonames.php: kein Web-Pfad mehr (der fruehere run-import.php ist geloescht) - Optionen kommen ausschliesslich von getopt(), und ohne --geonames gibt es nur die Aufrufhilfe; zusaetzlich CLI-Guard + tools/.htaccess', (function () {
    const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-geonames.php'), 'utf8');
    const h = fs.readFileSync(path.join(__dirname, '..', 'tools', '.htaccess'), 'utf8');
    return f.indexOf('foreach ($_GET as $k => $v)') < 0
      && f.indexOf("PHP_SAPI !== 'cli'") >= 0
      && f.indexOf("getopt('', ['geonames:'") >= 0
      && h.indexOf('Require all denied') >= 0;
  })());

}

// --- 5d. Dark-Mode-Schalter: js/theme.js + :root:not([data-theme="light"]) ----
{
  const rdT = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const alleSeiten = fs.readdirSync(path.join(__dirname, '..')).filter(f => f.endsWith('.html'))
    .concat(fs.readdirSync(path.join(__dirname, '..', 'errors')).filter(f => f.endsWith('.html')).map(f => 'errors/' + f))
    .concat(fs.readdirSync(path.join(__dirname, '..', 'koordinaten')).filter(f => f.endsWith('.html') || f === 'index.php').map(f => 'koordinaten/' + f));

  ok('Dark-Mode-Schalter: js/theme.js liegt im <head> jeder Seite mit js/framebust.js (ohne defer, damit der Wechsel vor dem ersten Aufbau greift) und im sw.js-Precache; der Knopf [data-theme-schalter] sitzt neben der Schriftgroessen-Gruppe (navi-schrift bzw. .schrift in koordinaten/index.php)', (function () {
    const mitFramebust = alleSeiten.filter(f => rdT(f).indexOf('framebust.js') >= 0);
    const mitSchrift = alleSeiten.filter(f => rdT(f).indexOf('class="navi-schrift"') >= 0 || rdT(f).indexOf('class="schrift"') >= 0);
    return mitFramebust.length >= 22 && mitSchrift.length >= 20
      && mitFramebust.every(f => {
        const c = rdT(f);
        const iT = c.indexOf('js/theme.js');
        return iT >= 0 && c.indexOf('framebust.js') > iT && !/<script src="[^"]*js\/theme\.js"[^>]*(defer|async)/.test(c);
      })
      && mitSchrift.every(f => rdT(f).indexOf('data-theme-schalter') >= 0)
      && rdT('sw.js').indexOf("'js/theme.js'") >= 0
      && rdT('sw.js').indexOf("var CACHE = 'notfallblatt-v57';") >= 0
      && rdT('js/theme.js').indexOf('b.hidden = false;') >= 0
      && rdT('js/navi.js').indexOf('thema.hidden = true') < 0
      && !/data-theme-schalter[^>]*\shidden/.test(rdT('index.html'));
  })());
  ok('js/theme.js (ausgefuehrt): drei Zustaende dunkel -> hell -> System. themeZustand() laesst nur dark/light zu (alles andere = System), themeAufloesen() nimmt die gespeicherte Wahl vor der Systemeinstellung, themeNaechster() schaltet dunkel -> hell -> System -> dunkel; auf <html> steht immer data-theme, damit die Dark-Regeln ohne Media-Query greifen', (function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'theme.js'), 'utf8');
    const kopf = src.slice(0, src.indexOf('(function () {'));
    const T = new Function(kopf + '\nreturn { themeZustand, themeAufloesen, themeNaechster };')();
    const ganz = src;
    return T.themeZustand('dark') === 'dark' && T.themeZustand('light') === 'light'
      && T.themeZustand('') === '' && T.themeZustand(null) === '' && T.themeZustand('blau') === ''
      && T.themeAufloesen('', true) === 'dark' && T.themeAufloesen('', false) === 'light'
      && T.themeAufloesen('light', true) === 'light' && T.themeAufloesen('dark', false) === 'dark'
      && T.themeNaechster('dark') === 'light' && T.themeNaechster('light') === ''
      && T.themeNaechster('') === 'dark' && T.themeNaechster(null) === 'dark'
      && ganz.indexOf("root.setAttribute('data-theme', themeAufloesen(gelesen(), systemDunkel()));") >= 0
      && ganz.indexOf('matchMedia') >= 0 && ganz.indexOf("KEY = 'notfallblatt-theme'") >= 0
      && ganz.indexOf('sinnvoll') < 0;
  })());

  ok('Dark Mode fuer die beiden Ort-Suche-Seiten: Ort-Suche (Smartphone) und Ort-Suche (Desktop) haben je einen eigenen Dark-Block fuer Leaflet (Kacheln abgedunkelt, Bedienelemente und Attribution auf --card/--text) und einen dunklen Kartenschatten; beide Seiten laden css/style.css (Tokens) und css/buttons.css (Knoepfe ueber --card/--text/--rot), sodass Karten, Chips, Trefferkarten, Wetterzeile und Knoepfe mit umschalten', (function () {
    const mobil = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche.css'), 'utf8');
    const desk = fs.readFileSync(path.join(__dirname, '..', 'css', 'ort-suche-desktop.css'), 'utf8');
    const seiteM = fs.readFileSync(path.join(__dirname, '..', 'ort-suche.html'), 'utf8');
    const seiteD = fs.readFileSync(path.join(__dirname, '..', 'ort-suche-desktop.html'), 'utf8');
    const pruefe = (css, schatten) => css.indexOf(':root[data-theme="dark"] .leaflet-tile-pane { filter: brightness(') >= 0
      && css.indexOf(':root[data-theme="dark"] .leaflet-bar a,') >= 0
      && css.indexOf(':root[data-theme="dark"] .leaflet-control-attribution a') >= 0
      && css.indexOf('color: var(--text, #ececec)') >= 0
      && css.indexOf('border-color: var(--linie, #3a3d42)') >= 0
      && css.indexOf(schatten) >= 0
      && css.indexOf('prefers-color-scheme') < 0;
    return pruefe(mobil, ':root[data-theme="dark"] #osMap')
      && pruefe(desk, ':root[data-theme="dark"] .ov-karte')
      && [seiteM, seiteD].every(h => h.indexOf('css/style.css') >= 0 && h.indexOf('css/buttons.css') >= 0 && h.indexOf('js/theme.js') >= 0)
      && mobil.indexOf('background: var(--card, #fff)') >= 0
      && desk.indexOf('background: var(--card, #fff)') >= 0;
  })());

  ok('Dark Mode haengt an data-theme="dark" und nicht mehr an @media (prefers-color-scheme): 19 Dark-Bloecke in 14 CSS-Dateien + koordinaten/index.html + index.php, jeder Selektor mit :root[data-theme="dark"] eingegrenzt, kein prefers-color-scheme mehr irgendwo - nur so kann der Schalter den Dark Mode auch auf einem HELLEN System einschalten (mit @media ginge das nie)', (function () {
    const dateien = ['css/style.css', 'css/sonne-mond.css', 'css/hub.css', 'css/bokeh.css', 'css/foto-konv.css', 'css/foto-theorie.css', 'css/koordinaten-lernen.css', 'css/ort-db-editor.css', 'css/reitplatz.css', 'css/gefahrenermittlung.css', 'css/komposition.css', 'css/ort-suche.css', 'css/ort-suche-desktop.css', 'css/navi.css', 'koordinaten/index.html', 'koordinaten/index.php'];
    const GATE = ':root[data-theme="dark"]';
    let bloecke = 0;
    const offen = [];
    for (const f of dateien) {
      const css = rdT(f).replace(/\/\*[\s\S]*?\*\//g, '');
      if (css.indexOf('prefers-color-scheme') >= 0) { offen.push(f + ': prefers-color-scheme'); }
      for (const m of css.matchAll(/([^{}]+)\{/g)) {
        const sel = m[1].trim();
        if (sel.indexOf('@media') === 0 || sel.indexOf('@keyframes') === 0 || !sel) { continue; }
        if (sel.indexOf(GATE) < 0) { continue; }
        bloecke++;
        sel.split(',').map(x => x.trim()).filter(Boolean).forEach(x => {
          if (x.indexOf(GATE) < 0) { offen.push(f + ': ' + x); }
        });
      }
    }
    const dark = rdT('css/style.css');
    return bloecke >= 19 && offen.length === 0
      && dark.indexOf('color-scheme: dark;') >= 0
      && dark.indexOf(':root[data-theme="light"] { color-scheme: light; }') >= 0;
  })());

  ok('js/theme.js im DOM: setzt data-theme schon beim Start (dunkles System -> dark, helles -> light) und schaltet beim Klick dunkel -> hell -> System -> dunkel; der Schalter ist IMMER sichtbar, auch auf einem hellen System - sonst kaeme man dort nie in den Dark Mode; Symbol und aria-pressed folgen dem Zustand', (function () {
    const code = rdT('js/theme.js');
    function mk(store, osDark) {
      const attrs = {};
      const root = { getAttribute: k => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: k => { delete attrs[k]; } };
      const btn = { hidden: true, attrs: { 'data-theme-schalter': '' }, nodeType: 1, parentNode: null, _t: '',
        setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
        removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; },
        set textContent(v) { this._t = v; }, get textContent() { return this._t; } };
      const listeners = {};
      const doc = { documentElement: root, body: {}, readyState: 'complete',
        addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
        querySelectorAll: sel => (sel === '[data-theme-schalter]' ? [btn] : []) };
      const win = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } },
        matchMedia: () => ({ matches: osDark, addEventListener() {}, addListener() {} }), addEventListener() {} };
      new Function('window', 'document', code)(win, doc);
      return { attrs, btn, store, click: () => (listeners.click || []).forEach(fn => fn({ target: btn, preventDefault() {} })) };
    }
    const dunkel = mk({}, true);
    const startDunkel = dunkel.attrs['data-theme'] === 'dark' && dunkel.btn.hidden === false
      && dunkel.btn.attrs['aria-pressed'] === 'true' && dunkel.btn._t === '\uD83C\uDF17';
    dunkel.click();
    const festDunkel = dunkel.store['notfallblatt-theme'] === 'dark' && dunkel.attrs['data-theme'] === 'dark'
      && dunkel.btn.attrs['aria-pressed'] === 'true' && dunkel.btn._t === '\uD83C\uDF19';
    dunkel.click();
    const nunHell = dunkel.store['notfallblatt-theme'] === 'light' && dunkel.attrs['data-theme'] === 'light'
      && dunkel.btn.attrs['aria-pressed'] === 'false' && dunkel.btn._t === '\u2600\uFE0F' && dunkel.btn.hidden === false;
    dunkel.click();
    const zurueckSystem = !('notfallblatt-theme' in dunkel.store) && dunkel.attrs['data-theme'] === 'dark'
      && dunkel.btn._t === '\uD83C\uDF17' && dunkel.btn.hidden === false;
    const hell = mk({}, false);
    const startHell = hell.attrs['data-theme'] === 'light' && hell.btn.hidden === false
      && hell.btn.attrs['aria-pressed'] === 'false' && hell.btn._t === '\uD83C\uDF17'
      && /folgt dem System/.test(hell.btn.attrs['aria-label']);
    hell.click();
    const nunDunkelAufHellemSystem = hell.store['notfallblatt-theme'] === 'dark' && hell.attrs['data-theme'] === 'dark'
      && hell.btn.attrs['aria-pressed'] === 'true';
    return startDunkel && festDunkel && nunHell && zurueckSystem && startHell && nunDunkelAufHellemSystem;
  })());

  ok('css/navi.css: .navi-thema wie die Schriftgroessen-Knoepfe (48px-Ziel im 640-px-Block, [hidden] -> display:none, Hover in Akzentfarbe mit var()-Fallbacks); koordinaten/index.php hat eigenes Inline-CSS, weil es navi.css nicht laedt', (function () {
    const n = rdT('css/navi.css');
    const k = rdT('koordinaten/index.php');
    return n.indexOf('.navi-thema {') >= 0 && n.indexOf('margin-left: 6px;') >= 0
      && n.indexOf('.navi-thema[hidden] { display: none; }') >= 0
      && n.indexOf('.navi-thema { min-width: 44px; min-height: 44px;') >= 0
      && n.indexOf('.navi-thema:hover {') >= 0
      && k.indexOf('.navi-thema { font-size:.85rem;') >= 0 && k.indexOf('.navi-thema[hidden] { display:none; }') >= 0
      && rdT('js/navi.js').indexOf("thema.className = 'navi-thema'") >= 0
      && rdT('js/navi.js').indexOf('window.Theme.aktualisieren()') >= 0;
  })());
}

// --- Ort-Kette sonne-mond (ort-db.php -> Nominatim -> js/ort-db.js) ----------
(async function () {
  const smSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'sonne-mond.js'), 'utf8');
  const chain = smSrc.slice(smSrc.indexOf('function ortDbLocal()'), smSrc.indexOf('function reverseGeocode('));
  const tick = () => new Promise(r => setTimeout(r, 0));

  function build(fetchImpl) {
    const calls = { applied: [], loaded: 0, nominatim: 0, rendered: 0, elevation: 0 };
    const timers = [];
    let loadedFlag = false;
    const state = { lat: 43.46189, lon: -3.81003, locKnown: true, name: '' };
    const zaehlend = (url, opts) => {
      if (String(url).indexOf('nominatim') >= 0) { calls.nominatim++; }
      return fetchImpl(url, opts);
    };
    const api = new Function(
      'state', 'location', 'fetch', 'ortDbApply', 'ortDbLoaded', 'loadOrtDb', 'ORT_DB', 'ortDbLookup',
      'setTimeout', 'clearTimeout', 'ORT_DB_TIMEOUT_MS', 'demWert', 'renderCoordInfo', 'save', 'applyElevation',
      chain + '\nreturn { ortDbLocal, nameAusDb, nameAusNominatim };'
    )(
      state,
      { protocol: 'https:' },
      zaehlend,
      (hit) => { calls.applied.push(hit); },
      () => loadedFlag,
      (cb) => { calls.loaded++; loadedFlag = true; cb(true); },
      '',
      () => ({ name: 'LokalOrt', lat: 0, lon: 0, distKm: 1, dem: null }),
      (fn, ms) => { timers.push(fn); return timers.length; },
      () => {},
      10000,
      (v) => (typeof v === 'number' && v !== -9999 ? v : null),
      () => { calls.rendered++; },
      () => {},
      () => { calls.elevation++; }
    );
    return { state, api, calls, timers };
  }

  const jsonHit = () => Promise.resolve({ ok: true, headers: { get: () => 'application/json; charset=utf-8' }, json: () => Promise.resolve({ name: 'Santander', lat: 43.466, lon: -3.805, distKm: 0.6, dem: 1, admin1: 'Cantabria', feat: 'PPLA2' }) });
  const phpText = () => Promise.resolve({ ok: true, headers: { get: () => 'text/plain; charset=utf-8' }, json: () => Promise.reject(new Error('kein JSON')) });
  const noHit = () => Promise.resolve({ ok: true, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ error: 'Kein Ort im Umkreis von 60 km.' }) });
  const offline = () => Promise.reject(new Error('ohne Netz'));
  const nomiHit = () => Promise.resolve({ json: () => Promise.resolve({ display_name: 'Xabier, Sopela, Bizkaia, Spanien' }) });
  const nomiLeer = () => Promise.resolve({ json: () => Promise.resolve({}) });

  const t1 = build(jsonHit);
  let t1ok = null;
  t1.api.nameAusDb((ok) => { t1ok = ok; });
  await tick();
  ok('Ort-Kette (DB zuerst): ort-db.php liefert JSON -> Name/Hoehe/admin1 uebernommen, Nominatim wird NICHT gefragt, js/ort-db.js nicht geladen', t1ok === true && t1.calls.applied.length === 1 && t1.calls.applied[0].name === 'Santander' && t1.calls.applied[0].dem === 1 && t1.calls.applied[0].admin1 === 'Cantabria' && t1.calls.nominatim === 0 && t1.calls.loaded === 0);

  const t2 = build(noHit);
  let t2ok = null;
  t2.api.nameAusDb((ok) => { t2ok = ok; });
  await tick();
  ok('Ort-Kette: kein Treffer -> cb(false), nichts uebernommen (jetzt kommt Nominatim)', t2ok === false && t2.calls.applied.length === 0 && t2.calls.loaded === 0);

  const t3 = build(nomiHit);
  let n3 = null;
  t3.api.nameAusNominatim((ok) => { n3 = ok; });
  await tick();
  ok('Ort-Kette: Nominatim-Rueckfall setzt den Namen aus display_name (1. Teil) und laedt die Hoehe nach', n3 === true && t3.state.name === 'Xabier' && t3.calls.nominatim === 1 && t3.calls.rendered === 1 && t3.calls.elevation === 1);

  const t3b = build(nomiLeer);
  let n3b = null;
  t3b.api.nameAusNominatim((ok) => { n3b = ok; });
  await tick();
  ok('Ort-Kette: Nominatim ohne display_name -> cb(false), kein Name gesetzt (dann js/ort-db.js)', n3b === false && t3b.state.name === '' && t3b.calls.rendered === 0 && t3b.calls.elevation === 0);

  const t4 = build(offline);
  let n4 = null;
  t4.api.nameAusNominatim((ok) => { n4 = ok; });
  await tick();
  ok('Ort-Kette: Nominatim ohne Netz -> cb(false) (dann lokal)', n4 === false && t4.state.name === '');

  const t5 = build(phpText);
  let t5ok = null;
  t5.api.nameAusDb((ok) => { t5ok = ok; });
  await tick();
  ok('Ort-Kette: Nicht-JSON-Antwort (GitHub Pages liefert PHP als Text) -> cb(false), kein Treffer uebernommen', t5ok === false && t5.calls.applied.length === 0);

  const t6 = build(noHit);
  t6.api.ortDbLocal();
  await tick();
  ok('Ort-Kette: letzte Stufe js/ort-db.js (lokal) wird geladen und angewandt', t6.calls.applied.length === 1 && t6.calls.applied[0].name === 'LokalOrt' && t6.calls.loaded === 1);

  let release = null;
  const t7 = build(() => new Promise(res => { release = res; }));
  t7.api.nameAusDb(() => {});
  t7.state.lat = 10;
  release({ ok: true, headers: { get: () => 'application/json' }, json: () => Promise.resolve({ name: 'Falsch', distKm: 1, dem: null }) });
  await tick();
  ok('Ort-Kette: Antwort auf veraltete Koordinate wird verworfen (kein falscher Ortsname)', t7.calls.applied.length === 0 && t7.calls.loaded === 0);

  const t8 = build(() => new Promise(() => {}));
  let t8ok = null;
  t8.api.nameAusDb((ok) => { t8ok = ok; });
  await tick();
  ok('Ort-Kette: keine Antwort nach 10 s -> Timeout-Callback gibt auf (cb(false)), damit Nominatim/JS-DB drankommen', t8ok === null && t8.timers.length === 1 && (t8.timers[0](), t8ok === false));

  ok('Ort-Kette: Reihenfolge im Code ist ort-db.php -> Nominatim -> js/ort-db.js (reverseGeocode ruft nameAusDb zuerst, nameAusNominatim als Rueckfall, ortDbLocal zuletzt)', (function () {
    const iDb = smSrc.indexOf('function nameAusDb(cb)');
    const iNom = smSrc.indexOf('function nameAusNominatim(cb)');
    const iRev = smSrc.indexOf('function reverseGeocode(force)');
    const rev = smSrc.slice(iRev, smSrc.indexOf("\$('coordForm')", iRev));
    return iDb > 0 && iNom > iDb && iRev > iNom
      && rev.indexOf('nameAusDb(function (ok)') >= 0
      && rev.indexOf('nameAusNominatim(function (ok2)') > rev.indexOf('nameAusDb(')
      && rev.indexOf('ortDbLocal();') > rev.indexOf('nameAusNominatim(')
      && smSrc.indexOf("fetch('ort-db.php?lat=' + la + '&lon=' + lo + '&maxkm=60'") >= 0
      && smSrc.indexOf('nominatim.openstreetmap.org/reverse') > smSrc.indexOf('function nameAusNominatim(cb)')
      && smSrc.indexOf('function ortDbSql') < 0 && smSrc.indexOf('function ortDbFallback') < 0;
  })());

  ok('Sprachspalten (name_de/fr/it/en/es/rm): tools/sprachnamen-v2.php legt sie an und fuellt sie aus alternateNamesV2 (Vorzugs-/Kurznamen ueberschreiben, Namen ohne Kennzeichen fuellen nur leere Zellen, historische und Code-Eintraege raus, Stream ohne Entpacken, paketweise UPDATE); ort-db.php nimmt ?lang=fr und sucht zuerst in name_fr (indexiert), der Treffer kommt als nameLang zurueck; die Ortssuche schickt die Oberflaechensprache mit; der Import legt die Spalten an; CI lintet', (function () {
    const sp = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sprachnamen-v2.php'), 'utf8');
    const odb = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8');
    const gi = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-geonames.php'), 'utf8');
    const os = fs.readFileSync(path.join(__dirname, '..', 'js', 'ort-suche-page.js'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return sp.indexOf("if (PHP_SAPI !== 'cli')") >= 0
      && sp.indexOf('$zip->getStream($treffer)') >= 0
      && sp.indexOf('function v2_txt_im_zip(ZipArchive $zip): string') >= 0
      && sp.indexOf("stripos($name, 'alternatenames')") >= 0
      && sp.indexOf('Datei im Archiv: ') >= 0
      && sp.indexOf('$zip->statName($treffer)') >= 0
      && sp.indexOf("const SKRIPT_VERSION = '") >= 0
      && sp.indexOf("echo 'sprachnamen-v2.php Version '") >= 0
      && sp.indexOf('function v2_fehler(string $text): void') >= 0
      && sp.indexOf("$GLOBALS['v2_fehler_text']") >= 0
      && sp.indexOf("'FEHLER: ' . $GLOBALS['v2_fehler_text']") >= 0
      && sp.indexOf("    $treffer = '';\n    $treffer = v2_txt_im_zip") < 0
      && (function () {
        const m1 = sp.match(/const SKRIPT_VERSION = '([^']+)'/);
        const m2 = sp.match(/^ \* sprachnamen-v2\.php \u2013 Version (\S+)/m);
        return m1 !== null && m2 !== null && m1[1] === m2[1];
      })()
      && sp.indexOf('getIndexFromName') < 0
      && sp.indexOf("'ALTER TABLE orte ADD COLUMN `' . $c . '` VARCHAR(120) NULL'") >= 0
      && sp.indexOf('$vorzug = (isset($p[4]) && $p[4] === \'1\')') >= 0
      && sp.indexOf('wuerde angelegt und gefuellt') >= 0
      && sp.indexOf("'log:',") >= 0
      && sp.indexOf('ob_start(function (string $puffer) use ($logHandle): string {') >= 0
      && sp.indexOf('ob_end_flush();') >= 0
      && sp.indexOf('[$fh, $zipArchiv] = v2_stream($altDatei);') >= 0
      && sp.indexOf('$statusDatei = $logDatei . \'-status.txt\';') >= 0
      && sp.indexOf("'behalten', 'schreiben', 'nur-vorzug', 'help'") >= 0
      && sp.indexOf('$schreiben = isset($opts[\'schreiben\']) && !isset($opts[\'dry-run\']);') >= 0
      && sp.indexOf('$dryRun = !$schreiben;') >= 0
      && sp.indexOf('$opts === false') >= 0
      && sp.indexOf('ein Argument ist unbekannt') >= 0
      && sp.indexOf("if (isset($opts['help'])) {") >= 0
      && sp.indexOf("Quelle (Standard): ") >= 0
      && sp.indexOf('function v2_entpacken(string $zipDatei, bool $behalten): string') >= 0
      && sp.indexOf('$altDatei = v2_entpacken($altDatei, isset($opts[\'behalten\']));') >= 0
      && sp.indexOf('$zip->extractTo($ziel, $treffer)') >= 0
      && sp.indexOf('register_shutdown_function(function () use ($statusHandle) {') >= 0
      && sp.indexOf('$zipArchiv = null;') >= 0
      && sp.indexOf('das ZipArchive-Objekt MUSS am Leben bleiben') >= 0
      && sp.indexOf('function v2_stream(string $datei): array') >= 0
      && sp.indexOf('--log datei') >= 0
      && sp.indexOf('$stmts[$iso]->execute([$name, (int) $p[1]]);') >= 0
      && sp.indexOf('execute([$name, (int) $p[0]])') < 0
      && sp.indexOf('$treffer += $stmts[$iso]->rowCount();') >= 0
      && sp.indexOf('Treffer in orte') >= 0
      && sp.indexOf('das geonameid steht also in Spalte 1, nicht in Spalte 0') >= 0
      && sp.indexOf('function v2_brauchbar(string $name): bool') >= 0
      && sp.indexOf('--nur-vorzug') >= 0
      && sp.indexOf("AND `name_' . $l . '` IS NULL") >= 0
      && sp.indexOf('$fuellStmts[$iso]->execute([$name, (int) $p[1]]);') >= 0
      && sp.indexOf('$gefuellt[$iso]++') >= 0
      && sp.indexOf('aus nicht bevorzugten Namen') >= 0
      && sp.indexOf('$vorzugVersuche = array_sum($zaehler);') >= 0
      && sp.indexOf('$treffer * 2 < $vorzugVersuche') >= 0
      && sp.indexOf('!isset($zaehler[$iso])') >= 0
      && sp.indexOf("$pdo->prepare('UPDATE orte SET `name_' . $l . '` = ? WHERE geonameid = ?')") >= 0
      && sp.indexOf("echo 'FERTIG: '") >= 0
      && odb.indexOf("$sprachSpalte = 'name_' . $langWunsch;") >= 0
      && odb.indexOf("AS nameLang") >= 0
      && odb.indexOf("($sprachSpalte !== '' ? ' OR ' . $sprachSpalte . ' LIKE ? ESCAPE ?' : '')") >= 0
      && odb.indexOf("'nameLang' => isset($r['nameLang'])") >= 0
      && gi.indexOf("'name_fr' => 'VARCHAR(120) NULL'") >= 0
      && os.indexOf('function sprachParam()') >= 0 && os.indexOf("+ sprachParam()") >= 0
      && smSrc.indexOf('function uiSprachParam()') >= 0
      && smSrc.indexOf("+ uiSprachParam();") >= 0
      && c.indexOf('php -l tools/sprachnamen-v2.php') >= 0;
  })());

  ok('tools/pruef-umgebung.php: Diagnose fuer geplante Aufgaben (PHP-Skript ausfuehren) - zeigt PHP/ini/Benutzer/__DIR__/getcwd/DOCUMENT_ROOT/open_basedir, die drei Verzeichnisse und die sechs Fundstellen der Zugangsdatei mit Rechten/Eigentuemer/realpath, danach ein Fazit mit dem naechsten Schritt; CLI-only, schreibt nichts, oeffnet keine DB; sprachnamen-v2.php und alt-v2-nachziehen.php nennen bei "keine Zugangsdatei" die geprueften Pfade und open_basedir; CI lintet', (function () {
    const u = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-umgebung.php'), 'utf8');
    const sp = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sprachnamen-v2.php'), 'utf8');
    const v = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-v2-nachziehen.php'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return u.indexOf("if (PHP_SAPI !== 'cli')") >= 0
      && u.indexOf("__DIR__ . '/../../private/db-schreiben.local.php'") >= 0
      && u.indexOf("'vhost-private (Daten, db-schreiben.local.php)' => __DIR__ . '/../../private'") >= 0
      && u.indexOf("ini_get('open_basedir')") >= 0
      && u.indexOf('posix_geteuid') >= 0
      && u.indexOf('getcwd()') >= 0
      && u.indexOf('DOCUMENT_ROOT') >= 0
      && u.indexOf('function eigentuemer(') >= 0
      && u.indexOf('function rechte(') >= 0
      && u.indexOf('is_readable($pfad)') >= 0
      && u.indexOf('Fazit: Zugangsdatei gefunden') >= 0
      && u.indexOf('Fazit: Datei vorhanden, aber NICHT lesbar') >= 0
      && u.indexOf('Fazit: an keiner der sechs Stellen eine Zugangsdatei') >= 0
      && u.indexOf('FERTIG: Umgebungspruefung beendet (nichts geschrieben)') >= 0
      && u.indexOf('new PDO') < 0 && u.indexOf('file_put_contents') < 0 && u.indexOf('fwrite(STDOUT') < 0
      && sp.indexOf('Diagnose: php tools/pruef-umgebung.php') >= 0
      && v.indexOf('Diagnose: php tools/pruef-umgebung.php') >= 0
      && sp.indexOf('open_basedir: ') >= 0 && v.indexOf('open_basedir: ') >= 0
      && c.indexOf('php -l tools/pruef-umgebung.php') >= 0;
  })());

  ok('Zugangsdatei: alle schreibenden Werkzeuge suchen an denselben sechs Stellen (../../private, ../geschuetzt, Docroot) - auch import-postal.php, fill-iata.php und fill-dem-etopo1.php; die alte Zwei-Stellen-Suche (nur Docroot) ist weg', (function () {
    const dateien = ['tools/alt-v2-nachziehen.php', 'tools/fill-dem-etopo1.php', 'tools/fill-iata.php', 'tools/import-delta.php', 'tools/import-geonames.php', 'tools/import-postal.php', 'tools/sprachnamen-v2.php'];
    const alt = "if (is_file(__DIR__ . '/../db-schreiben.local.php')) { require";
    return dateien.every(function (f) {
      const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      return s.indexOf("__DIR__ . '/../../private/db-schreiben.local.php'") >= 0
        && s.indexOf("__DIR__ . '/../geschuetzt/db-schreiben.local.php'") >= 0
        && s.indexOf("__DIR__ . '/../db-schreiben.local.php'") >= 0
        && s.indexOf("__DIR__ . '/../db-lesen.local.php'") >= 0
        && s.indexOf('is_file($k)') >= 0
        && s.indexOf(alt) < 0;
    });
  })());

  ok('tools/import-postal.php: --holen laedt allCountries.zip selbst (curl, sonst allow_url_fopen, Groessenpruefung gegen abgebrochene Downloads), entpackt per ZipArchive::extractTo und importiert; Ziel ../../private, ../geschuetzt, System-Temp; --behalten laesst die Dateien liegen, sonst Aufraeumen per register_shutdown_function; CI lintet', (function () {
    const s = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-postal.php'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return s.indexOf("['file:', 'holen', 'behalten', 'help']") >= 0
      && s.indexOf('function postal_holen(bool $behalten): string') >= 0
      && s.indexOf('curl_setopt($ch, CURLOPT_FILE, $fh)') >= 0
      && s.indexOf('stream_copy_to_stream($in, $aus)') >= 0
      && s.indexOf('$groesse < 1000000') >= 0
      && s.indexOf('$zip->extractTo($ziel, $treffer)') >= 0
      && s.indexOf('register_shutdown_function') >= 0
      && s.indexOf("sys_get_temp_dir()") >= 0
      && s.indexOf('INSERT IGNORE INTO plz') >= 0
      && s.indexOf('count($p) < 11') >= 0
      && s.indexOf('strtoupper(trim((string) $p[1])),') >= 0
      && s.indexOf('$admin1 = trim((string) ($p[3] ?? \'\'));') >= 0
      && s.indexOf('$neu += $stmt->rowCount();') >= 0
      && s.indexOf('[$p[0], strtoupper($p[1])') < 0
      && s.indexOf('FERTIG: ') >= 0
      && c.indexOf('php -l tools/import-postal.php') >= 0
      && c.indexOf('php -l tools/fill-iata.php') >= 0
      && c.indexOf('php -l tools/fill-dem-etopo1.php') >= 0;
  })());

  ok('tools/alt-v2-nachziehen.php: einmaliger Qualitaetslauf aus alternateNamesV2 (ZipArchive-Stream, kein Entpacken; nur Orte ueber --min-zeichen; Rang Vorzugsname 0 / Sprache 1 / Rest 5 / historisch 9; nf_alt_teile mit Vorrang; --dry-run; FERTIG-Zeile; CI lintet)', (function () {
    const v = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-v2-nachziehen.php'), 'utf8');
    const a = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-auswahl.php'), 'utf8');
    const t = fs.readFileSync(path.join(__dirname, '..', 'tools', 'test-alt-auswahl.php'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return v.indexOf("if (PHP_SAPI !== 'cli')") >= 0
      && v.indexOf("$zip->getStream($treffer)") >= 0
      && v.indexOf("function v2_txt_im_zip(ZipArchive $zip): string") >= 0
      && v.indexOf("const SKRIPT_VERSION = '") >= 0
      && v.indexOf("echo 'alt-v2-nachziehen.php Version '") >= 0
      && v.indexOf('function v2_fehler(string $text): void') >= 0
      && v.indexOf("'FEHLER: ' . $GLOBALS['v2_fehler_text']") >= 0
      && (function () {
        const m1 = v.match(/const SKRIPT_VERSION = '([^']+)'/);
        const m2 = v.match(/^ \* alt-v2-nachziehen\.php \u2013 Version (\S+)/m);
        return m1 !== null && m2 !== null && m1[1] === m2[1];
      })()
      && v.indexOf("'/../../private/db-schreiben.local.php'") >= 0
      && v.indexOf("--min-zeichen") >= 0
      && v.indexOf('CHAR_LENGTH(COALESCE(alt3') >= 0
      && v.indexOf("['link', 'post', 'wkdt', 'iata', 'icao', 'faac', 'abbr']") >= 0
      && v.indexOf('$rang = 0;') >= 0 && v.indexOf('$rang = 1;') >= 0
      && v.indexOf("'log:', 'schreiben', 'help'") >= 0
      && v.indexOf('$schreiben = isset($opts[\'schreiben\']) && !isset($opts[\'dry-run\']);') >= 0
      && v.indexOf('$dryRun = !$schreiben;') >= 0
      && v.indexOf('$opts === false') >= 0
      && v.indexOf('ein Argument ist unbekannt') >= 0
      && v.indexOf('ob_start(function (string $puffer) use ($logHandle): string {') >= 0
      && v.indexOf('[$fh, $zipArchiv] = v2_stream($altDatei);') >= 0
      && v.indexOf('$statusDatei = $logDatei . \'-status.txt\';') >= 0
      && v.indexOf('das ZipArchive-Objekt MUSS am Leben bleiben') >= 0
      && v.indexOf('function v2_stream(string $datei): array {') >= 0
      && v.indexOf('--log datei') >= 0
      && v.indexOf('$rang = 5;') >= 0 && v.indexOf('$rang = 9;') >= 0
      && v.indexOf('$gid = (int) $p[1];') >= 0
      && v.indexOf('$gid = (int) $p[0];') < 0
      && v.indexOf('Stimmt die geonameid-Spalte im Dump?') >= 0
      && v.indexOf('$altMax, 60, $maxNamen, $vorrang)') >= 0
      && v.indexOf("UPDATE orte SET alt = ?, alt2 = ?, alt3 = ? WHERE geonameid = ?") >= 0
      && v.indexOf('--dry-run') >= 0 && v.indexOf("echo 'FERTIG: '") >= 0
      && a.indexOf('function nf_alt_kandidaten($feld, $hauptname, $maxName = 60, $maxNamen = 24, $vorrang = [])') >= 0
      && a.indexOf('$vorrang[$a] ?? 99') >= 0
      && t.indexOf('externer Vorrang (Sprach-Vorzugsname aus alternateNamesV2)') >= 0
      && c.indexOf('php -l tools/alt-v2-nachziehen.php') >= 0;
  })());

  ok('alternateNamesV2-Spalten: das geonameid steht in Spalte 1 (Spalte 0 ist alternateNameId) - beide V2-Werkzeuge lesen es dort, pruefen ctype_digit auf dieser Spalte und melden eine unplausible Trefferquote als Hinweis; der Lauf mit $p[0] schrieb 1958 statt 33901 name_fr-Werte', (function () {
    const sp = fs.readFileSync(path.join(__dirname, '..', 'tools', 'sprachnamen-v2.php'), 'utf8');
    const v = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-v2-nachziehen.php'), 'utf8');
    return sp.indexOf('!ctype_digit($p[1])') >= 0
      && v.indexOf('!ctype_digit($p[1])') >= 0
      && sp.indexOf('!ctype_digit($p[0])') < 0
      && v.indexOf('!ctype_digit($p[0])') < 0
      && sp.indexOf("echo '  z. B. ' . $p[1] ") >= 0
      && sp.indexOf('v2_pdo_optionen()') >= 0
      && sp.indexOf("defined('PDO::MYSQL_ATTR_FOUND_ROWS')") >= 0
      && sp.indexOf("$trefferWarnung !== ''") >= 0
      && v.indexOf("$leerWarnung !== ''") >= 0;
  })());

  ok('tools/pruef-sprachspalten.php: liest nur (kein INSERT/UPDATE/DELETE) und berichtet die Sprachspalten - Zugangsdatei an den sechs Stellen, gefuellte Zeilen je Sprache, leere Zeichenketten als Fehler, Indizes idx_name_xx, sechs Stichproben ueber norm (zurich, rome, milan, lisbon, munich, geneva) mit dem groessten Ort je Name, Fazit mit naechstem Schritt; Ausgabe zusaetzlich in private/sprachspalten.txt; CI lintet', (function () {
    const p = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-sprachspalten.php'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return p.indexOf("if (PHP_SAPI !== 'cli')") >= 0
      && p.indexOf("const SKRIPT_VERSION = '") >= 0
      && (function () {
        const m1 = p.match(/const SKRIPT_VERSION = '([^']+)'/);
        const m2 = p.match(/^ \* pruef-sprachspalten\.php \u2013 Version (\S+)/m);
        return m1 !== null && m2 !== null && m1[1] === m2[1];
      })()
      && p.indexOf("['geonameid', 'name', 'cc', 'pop']") >= 0
      && p.indexOf('WHERE norm = ? ORDER BY pop DESC LIMIT 1') >= 0
      && p.indexOf("['zurich', 'rome', 'milan', 'lisbon', 'munich', 'geneva']") >= 0
      && p.indexOf('SHOW INDEX FROM orte') >= 0
      && p.indexOf('SUM(') >= 0
      && p.indexOf('leere Zeichenkette') >= 0
      && p.indexOf("/../../private/db-schreiben.local.php'") >= 0
      && p.indexOf('/sprachspalten.txt') >= 0
      && p.indexOf('FERTIG: Sprachspalten geprueft (nichts geaendert)') >= 0
      && p.indexOf('INSERT') < 0 && p.indexOf('UPDATE orte') < 0 && p.indexOf('DELETE') < 0
      && c.indexOf('php -l tools/pruef-sprachspalten.php') >= 0;
  })());

  ok('tools/pruef-dateien.php: prueft Anwesenheit, Versionsstempel (SKRIPT_VERSION/ORT_DB_VERSION gegen eine Soll-Tabelle) und die echte Verbindung beider Zugangsdateien; merkt sich den Stand in private/datei-stand.json (frueher .datei-stand.json, wird weiter gelesen) und meldet VERSCHWUNDEN, wenn eine Datei seit dem letzten Lauf fehlt; Schreibprobe in einer Transaktion mit rollBack; prueft die Kurs-Kette (httpdocs/kurse.json + Cron-Log in httpdocs/geschuetzt) und rechnet aus den Log-Zeitstempeln den Takt der Laeufe aus (Zeilen unter 1 min = ein Lauf, HINWEIS wenn letzter Abstand oder Mittel ueber 90 min oder letzter Lauf ueber 2 h her); Rueckgabewert 1 bei Problemen; CI lintet', (function () {
    const p = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return p.indexOf("if (PHP_SAPI !== 'cli')") >= 0
      && p.indexOf("const SKRIPT_VERSION = '") >= 0
      && (function () {
        const m1 = p.match(/const SKRIPT_VERSION = '([^']+)'/);
        const m2 = p.match(/^ \* pruef-dateien\.php - Version (\S+)/m);
        return m1 !== null && m2 !== null && m1[1] === m2[1];
      })()
      && p.indexOf("['ort-db.php', 'ORT_DB_VERSION', '2026-12-17.5']") >= 0
      && p.indexOf("['tools/sprachnamen-v2.php', 'SKRIPT_VERSION', '2026-12-15.2']") >= 0
      && p.indexOf("['tools/import-geonames.php', 'SKRIPT_VERSION', '2026-12-15.3']") >= 0
      && p.indexOf("['tools/import-delta.php', 'SKRIPT_VERSION', '2026-12-15.3']") >= 0
      && p.indexOf("['tools/import-postal.php', 'SKRIPT_VERSION', '2026-12-16.1']") >= 0
      && p.indexOf("['tools/import-postal-gb.php', 'SKRIPT_VERSION', '2026-12-16.9']") >= 0
      && p.indexOf("['tools/fill-iata.php', 'SKRIPT_VERSION', '2026-12-15.3']") >= 0
      && p.indexOf("['tools/fill-dem-etopo1.php', 'SKRIPT_VERSION', '2026-12-15.3']") >= 0
      && p.indexOf("['tools/pruef-db.php', 'SKRIPT_VERSION', '2026-12-15.3']") >= 0
      && p.indexOf("['tools/update-kurse.php', 'SKRIPT_VERSION', '2026-12-15.5']") >= 0
      && p.indexOf("['tools/alt-auswahl.php', '', '2026-12-15.2']") >= 0
      && p.indexOf("['tools/geo-util.php', '', '2026-12-15.2']") >= 0
      && p.indexOf("['tools/delta-parse.php', '', '2026-12-15.2']") >= 0
      && p.indexOf("['.htaccess', '', '']") >= 0
      && p.indexOf("['tools/.htaccess', '', '']") >= 0
      && p.indexOf('function kopfVersion(string $inhalt): string') >= 0
      && p.indexOf("sagen('Kurse (httpdocs/kurse.json, gelesen von preisrechner.php):');") >= 0
      && p.indexOf("dirname(__DIR__) . '/kurse.json'") >= 0
      && p.indexOf("dirname(__DIR__) . '/js/kurse.json'") >= 0
      && p.indexOf('CHF je 1 EUR: ') >= 0
      && p.indexOf('aelter als 48 h') >= 0
      && p.indexOf('function rechte(string $pfad): string') >= 0
      && p.indexOf("dirname(__DIR__) . '/geschuetzt/kurse.log'") >= 0
      && p.indexOf('  Log        ') >= 0
      && p.indexOf('letzte Zeile: ') >= 0
      && p.indexOf("sagen('  Laeufe     '") >= 0
      && p.indexOf("sagen('  Takt       letzter Abstand '") >= 0
      && p.indexOf('$t - (int) end($laeufe) > 60') >= 0
      && p.indexOf('nach der naechsten vollen Stunde erneut pruefen') >= 0
      && p.indexOf('feuert die Aufgabe nicht') >= 0
      && p.indexOf('Takt ist groesser als 90 min') >= 0
      && p.indexOf('letzter Lauf ist ueber 2 h her') >= 0
      && p.indexOf('Kopfzeile: keine Version') >= 0
      && p.indexOf('Kopfzeile Version ') >= 0
      && p.indexOf("'../../private/db-schreiben.local.php', 'Schreib-User'") >= 0
      && p.indexOf("'../../private/db-lesen.local.php', 'Lese-User'") >= 0
      && p.indexOf("'../../private/import.local.php', '../geschuetzt/import.local.php'") >= 0
      && p.indexOf("DELETE FROM orte WHERE geonameid = -1") >= 0
      && p.indexOf('rollBack()') >= 0
      && p.indexOf('.datei-stand.json') >= 0
      && p.indexOf("return $d . '/datei-stand.json';") >= 0
      && p.indexOf('function stand_datei_alt(): string') >= 0
      && p.indexOf('function klarPfad(string $pfad): string') >= 0
      && p.indexOf('klarPfad($logDatei)') >= 0
      && p.indexOf('im Plesk-Dateimanager: Domain -> private') >= 0
      && p.indexOf('VERSCHWUNDEN') >= 0
      && p.indexOf('--kein-state') >= 0
      && p.indexOf('exit($probleme === 0') >= 0
      && p.indexOf('function probe(string $datei, bool $schreiben): array') >= 0
      && p.indexOf('function mailSenden(string $betreff, string $text): bool') >= 0
      && p.indexOf("'--mail'") >= 0 || p.indexOf("'mail:'") >= 0
      && p.indexOf('private/mail.txt') >= 0
      && p.indexOf('Tagesvergleich: heute ') >= 0
      && p.indexOf("'tage' => \$tage") >= 0
      && p.indexOf('$vortag = date(') >= 0
      && p.indexOf('Alarm-Mail: ') >= 0
      && p.indexOf('$alarmListe[]') >= 0
      && p.indexOf("['tools/pruef-dateien.php', 'SKRIPT_VERSION', '2026-12-19.1']") >= 0
      && p.indexOf("['tools/import-plz.lib.php', '', '2026-12-17.14']") >= 0
      && p.indexOf("\$z[0] !== '#'") >= 0
      && p.indexOf('ALARM ') >= 0
      && p.indexOf('$mailBetreff') >= 0
      && c.indexOf('php -l tools/pruef-dateien.php') >= 0;
  })());

  ok('tools/update-kurse.php (Cron, stuendlich): Versionsstempel in Kopfzeile/Konstante/erster Logzeile; Log geht zuerst nach ../geschuetzt (im Dateimanager sichtbar, per .htaccess gesperrt), sonst nach ../../private (ausserhalb httpdocs) - NICHT nach ../private, denn das war der Ordner im Docroot, der seit dem 15.12.2026 geschuetzt heisst (sonst haette der Job ihn jede Stunde neu angelegt); schreibt kurse.json atomar (Temp + rename), setzt danach chmod 0644 (sonst kann der Webserver die Datei nicht lesen und der Rechner zeigt wieder 0.93) und laesst sie bei Fehlern stehen; kurse.json ist nicht mehr versioniert (.gitignore), damit der stuendliche Lauf die Arbeitskopie nicht "dirty" macht und git pull nicht blockiert; CI lintet', (function () {
    const u = fs.readFileSync(path.join(__dirname, '..', 'tools', 'update-kurse.php'), 'utf8');
    const gi = fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8');
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    const m1 = u.match(/const SKRIPT_VERSION = '([^']+)'/);
    const m2 = u.match(/^ \* update-kurse\.php \u2013 Version (\S+)/m);
    return m1 !== null && m2 !== null && m1[1] === m2[1]
      && u.indexOf("out('update-kurse.php Version ' . SKRIPT_VERSION);") >= 0
      && u.indexOf("foreach ([__DIR__ . '/../geschuetzt', __DIR__ . '/../../private'] as $d) {") >= 0
      && u.indexOf("__DIR__ . '/../private'") < 0
      && u.indexOf("$tmp = $ziel . '.tmp';") >= 0
      && u.indexOf('if (!@rename($tmp, $ziel)) {') >= 0
      && u.indexOf("$ziel = __DIR__ . '/../kurse.json';") >= 0
      && u.indexOf('@chmod($ziel, 0644)') >= 0
      && gi.indexOf('kurse.json') >= 0 && gi.indexOf('kurse.json.tmp') >= 0
      && c.indexOf('php -l tools/update-kurse.php') >= 0;
  })());

  ok('Versionsstempel in allen Werkzeugen: jedes Skript nennt seine Fassung in der ersten Kommentarzeile; die eigenstaendigen Werkzeuge zusaetzlich in const SKRIPT_VERSION und in der ersten Ausgabezeile (import-geonames, import-delta, import-postal, fill-iata, fill-dem-etopo1, pruef-db); Bibliotheken und der Web-Wrapper (alt-auswahl, geo-util, delta-parse, test-alt-auswahl, test-import-delta, run-import) tragen bewusst keine Konstante, weil sie eingebunden werden - ihre Nummer liest tools/pruef-dateien.php aus der Kopfzeile', (function () {
    const mitKonstante = [
      'tools/import-geonames.php', 'tools/import-delta.php', 'tools/import-postal.php',
      'tools/fill-iata.php', 'tools/fill-dem-etopo1.php', 'tools/pruef-db.php',
      'tools/update-kurse.php', 'tools/pruef-index.php',
    ];
    const nurKopf = [
      'tools/alt-auswahl.php', 'tools/geo-util.php', 'tools/delta-parse.php',
      'tools/test-alt-auswahl.php', 'tools/test-import-delta.php',
    ];
    let gut = true;
    for (const rel of mitKonstante) {
      const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
      const name = rel.split('/').pop();
      const m1 = src.match(/const SKRIPT_VERSION = '([^']+)'/);
      const m2 = src.match(new RegExp('^ \\* ' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \u2013 Version (\\S+)', 'm'));
      gut = gut && m1 !== null && m2 !== null && m1[1] === m2[1]
        && src.indexOf("'" + name + " Version ' . SKRIPT_VERSION") >= 0;
    }
    for (const rel of nurKopf) {
      const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
      const name = rel.split('/').pop();
      gut = gut && new RegExp('^ \\* ' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \u2013 Version \\d{4}-\\d{2}-\\d{2}\\.\\d+', 'm').test(src.slice(0, 600))
        && !/^const SKRIPT_VERSION/m.test(src);
    }
    const c = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8');
    return gut && c.indexOf('php -l run-import.php') < 0
      && c.indexOf('php -l tools/import-geonames.php') >= 0
      && c.indexOf('php -l tools/pruef-db.php') >= 0;
  })());

  ok('Ortsuche nach IATA-Code (ZRH): ort-db.php sortiert einen exakten iata-Treffer nach vorne (Parameter in SQL-Reihenfolge gebunden, Vergleiche NULL-sicher per COALESCE - sonst sortiert NULL bei DESC ans Ende und jeder Flughafen steht vor der Stadt; danach Einwohnerzahl als Tiebreaker), die Ortssuche auf sonne-mond.html fragt die Host-DB mit ort-db.php?q= mit ab (dbUrls/dbJobs vor Nominatim/Photon), import-geonames.php und import-delta.php setzen iata bei AIRP selbst (nf_alt_iata), fill-iata.php bleibt nur Reparatur', (function () {
    const odb = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8');
    const alt = fs.readFileSync(path.join(__dirname, '..', 'tools', 'alt-auswahl.php'), 'utf8');
    const gi = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-geonames.php'), 'utf8');
    const gd = fs.readFileSync(path.join(__dirname, '..', 'tools', 'import-delta.php'), 'utf8');
    const fi = fs.readFileSync(path.join(__dirname, '..', 'tools', 'fill-iata.php'), 'utf8');
    const sm = smSrc;
    return odb.indexOf("(COALESCE(iata, '') = ?) DESC, ") >= 0
      && odb.indexOf("const ORT_DB_VERSION = '") >= 0
      && odb.indexOf("isset($_GET['version'])") >= 0
      && (function () {
        const m1 = odb.match(/const ORT_DB_VERSION = '([^']+)'/);
        const m2 = odb.match(/^ \* ort-db\.php \u2013 Version (\S+)/m);
        return m1 !== null && m2 !== null && m1[1] === m2[1];
      })()
      && odb.split("if ($hasIata) { $params[] = strtoupper($q); }").length >= 3
      && odb.indexOf("if ($sprachSpalte !== '') { $params[] = $q; }\n        $params[] = $nq;") >= 0
      && alt.indexOf('function nf_alt_iata(') >= 0
      && gi.indexOf("'iata' => ($code === 'AIRP' ? nf_alt_iata($p[3]) : null)") >= 0
      && gd.indexOf("'iata' => ($z['code'] === 'AIRP' ? nf_alt_iata($z['alt']) : null)") >= 0
      && fi.indexOf('Reparatur fuer Altbestaende') >= 0
      && sm.indexOf('function buildDbSearchUrl(q)') >= 0
      && sm.indexOf("return 'ort-db.php?q=' + encodeURIComponent(q) + uiSprachParam();") >= 0
      && sm.indexOf('function dbOrtEintrag(x)') >= 0
      && sm.indexOf('var dbJobs = dbUrls.map(') >= 0
      && sm.indexOf('var jobs = dbJobs.concat(allUrls.map(') >= 0
      && sm.indexOf('var dbUrls = [];') < sm.indexOf('var dbJobs = dbUrls.map(')
      && sm.indexOf("String(it.code || '')") >= 0;
  })());

  ok('ort-db.php: Namenssuche in drei Stufen - Stufe 1 Praefix auf norm/Sprachspalte (idx_norm, LIMIT 25), IATA-Code indexiert, Stufe 2 (die alte OR-Abfrage ueber alt/alt2/alt3 = Vollscan) nur als Rueckfall wenn Stufe 1 weniger als 10 Treffer hat, Stufe 3 Tippfehler per Levenshtein auf den ersten drei Zeichen; Treffer werden nach geonameid entdoppelt, in PHP gerankt (exakt vor Praefix vor Wortanfang vor Teilstring, dazu Einwohner und Naehe) und auf 10 gekuerzt; bei mehreren Woertern wird zusaetzlich ohne das letzte Wort gesucht', (function () {
    const odb = fs.readFileSync(path.join(__dirname, '..', 'ort-db.php'), 'utf8');
    return odb.indexOf('Suchstrategie seit 2026-12-15.8') >= 0
      && odb.indexOf('$rowsStufe1 = count($rows);') >= 0
      && odb.indexOf('if ($rowsStufe1 < 10 && !$iataExakt) {') >= 0
      && odb.indexOf('$iataExakt = $merken($st->fetchAll(PDO::FETCH_ASSOC)) > 0;') >= 0
      && odb.indexOf('Stufe 2: Vollscan nur als Rueckfall') >= 0
      && odb.indexOf('$merken = function (array $treffer) use (&$rows, &$gesehen, $hasGeo): int {') >= 0
      && odb.indexOf("? 'g' . (int) $r['geonameid']") >= 0
      && odb.indexOf('$stufe1 = function (array $kandidaten)') >= 0
      && odb.indexOf("WHERE norm LIKE ? ESCAPE ?' . ($sprachSpalte !== '' ? ' OR ' . $sprachSpalte . ' LIKE ? ESCAPE ?' : '') . '") >= 0
      && odb.indexOf('LIMIT 25') >= 0
      && odb.indexOf("ORDER BY (norm = ?) DESC, ' . $popSort") >= 0
      && odb.indexOf('$p1[] = $kand;') >= 0
      && odb.indexOf("$wert = (strpos(',' . $alle . ',', ',' . $nq . ',') !== false) ? 860 : 500;") >= 0
      && odb.indexOf('exakte Treffer zuerst') >= 0
      && odb.indexOf("FROM orte WHERE iata = ? LIMIT 5") >= 0
      && odb.split("$sql = 'SELECT ' . $felder . '").length >= 3
      && odb.indexOf("implode(' ', array_slice($teile, 0, -1))") >= 0
      && odb.indexOf('Stufe 3: Tippfehler') >= 0
      && odb.indexOf('levenshtein(substr($nq, 0, 255)') >= 0
      && odb.indexOf('function ortDbTrefferWert(array $r, string $q, string $nq, ?float $latW, ?float $lonW): int') >= 0
      && odb.indexOf('usort($rows, function (array $a, array $b)') >= 0
      && odb.indexOf('$rows = array_slice($rows, 0, 10);') >= 0
      && odb.indexOf("$params[] = $nq;") >= 0
      && odb.indexOf("(COALESCE(norm, '') = ?) DESC, ") >= 0;
  })());

  ok('tools/pruef-index.php (neu): Messwerkzeug fuer die Indizes der Tabelle orte - liest nur (SELECT/SHOW/EXPLAIN, Lese-Benutzer zuerst), zeigt Engine/Zeilenzahl/Groesse, alle Indizes mit Praefixlaenge und Kardinalitaet, den Soll-Abgleich (idx_norm, idx_gh, uq_geonameid, idx_iata, idx_name_xx), EXPLAIN plus Zeitmessung fuer norm-Praefix, gh-Praefix und den alt-Vollscan, und am Ende die kopierfertigen ALTER-Befehle; CLI-only, Versionsstempel, Exit 1 wenn etwas fehlt, CI lintet', (function () {
    const f = fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-index.php'), 'utf8');
    return f.indexOf("if (PHP_SAPI !== 'cli')") >= 0
      && f.indexOf("const SKRIPT_VERSION = '") >= 0
      && f.indexOf('pruef-index.php Version ') >= 0
      && f.indexOf("db-lesen.local.php") >= 0
      && f.indexOf('SHOW INDEX FROM orte') >= 0
      && f.indexOf('information_schema.TABLES') >= 0
      && f.indexOf("'EXPLAIN ' . $sql") >= 0
      && f.indexOf('microtime(true)') >= 0
      && f.indexOf("--laeufe=") >= 0
      && f.indexOf("--limit=") >= 0
      && f.indexOf('--vollscan') >= 0
      && f.indexOf("SET SESSION max_statement_time = '") >= 0
      && f.indexOf('ZEITLIMIT') >= 0
      && f.indexOf('Der Vollscan auf alt/alt2/alt3 wurde NICHT gemessen') >= 0
      && f.indexOf('ORDER BY (norm = ?) DESC, ') >= 0
      && f.indexOf("ALTER TABLE orte ADD INDEX idx_norm (norm(24));") >= 0
      && f.indexOf("ALTER TABLE orte ADD INDEX idx_gh (gh(6));") >= 0
      && f.indexOf("ALTER TABLE orte ADD UNIQUE KEY uq_geonameid (geonameid);") >= 0
      && f.indexOf("ALTER TABLE orte ADD INDEX idx_name_") >= 0
      && f.indexOf('exit(1);') >= 0
      && f.indexOf('prepare(') >= 0
      && f.indexOf('DROP ') < 0
      && f.indexOf('UPDATE ') < 0
      && f.indexOf('DELETE ') < 0
      && f.indexOf('INSERT ') < 0
      && fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8').indexOf('php -l tools/pruef-index.php') >= 0;
  })());

  ok('datenbank/orte-schema.sql (neu): Schema der Tabelle orte als eigenes File - nur Struktur, KEINE Daten (kein INSERT/VALUES), mit den 13 idx_-Indizes aus SHOW INDEX vom 16.12.2026 plus PRIMARY und uq_geonameid, der Herleitung (historischer Dump + import-geonames.php + SHOW INDEX), dem Nachzieh-Abschnitt fuer bestehende Tabellen und den vier Stellen, die noch gegen SHOW CREATE TABLE abzugleichen sind; die Datei steht in der Soll-Liste von pruef-dateien.php', (function () {
    const f = fs.readFileSync(path.join(__dirname, '..', 'datenbank', 'orte-schema.sql'), 'utf8');
    const idx = (f.match(/KEY `idx_/g) || []).length;
    return f.indexOf('CREATE TABLE `orte`') >= 0
      && f.indexOf('ENGINE=InnoDB') >= 0
      && idx === 13
      && f.indexOf('UNIQUE KEY `uq_geonameid`') >= 0
      && f.indexOf('PRIMARY KEY (`id`)') >= 0
      && f.indexOf('idx_name_rm') >= 0
      && f.indexOf('SHOW CREATE TABLE orte') >= 0
      && f.indexOf('ALTER TABLE orte ADD INDEX idx_norm (norm);') >= 0
      && f.indexOf('INSERT') < 0
      && f.indexOf('VALUES') < 0
      && fs.readFileSync(path.join(__dirname, '..', 'tools', 'pruef-dateien.php'), 'utf8').indexOf("['datenbank/orte-schema.sql', '', '']") >= 0;
  })());

  console.log(failures === 0 ? '\nALLE TESTS OK' : '\n' + failures + ' TEST(S) FEHLGESCHLAGEN');
  process.exit(failures === 0 ? 0 : 1);
})();
