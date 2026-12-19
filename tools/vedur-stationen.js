#!/usr/bin/env node
/* tools/vedur-stationen.js – holt die Prognose-Stationen von vedur.is
 * (Veðurstofa Íslands) und schreibt die Stationsliste in js/wetter.js.
 *
 * Warum eine feste Liste: vedur.is hat keinen Koordinaten-Endpunkt. Die
 * Vorhersage kommt pro Station über xmlweather.vedur.is (`ids=<station>`),
 * und von den aktiven Messstationen haben nur die Synop-Stationen (Typ «sk»)
 * eine Prognose – darum steht deren Liste direkt im Wetter-Modul, damit im
 * Browser weder 300 KB Stationsdaten noch eine Suche nötig sind.
 *
 * Aufruf:
 *   node tools/vedur-stationen.js              # zeigt die neue Liste
 *   node tools/vedur-stationen.js --schreiben  # ersetzt sie in js/wetter.js
 *   node tools/vedur-stationen.js --probe      # prüft je Station, ob eine Prognose kommt
 */
'use strict';

const fs = require('fs');
const path = require('path');

const STATIONEN = 'https://api.vedur.is/weather/stations';
const PROGNOSE = 'https://xmlweather.vedur.is/?op_w=xml&type=forec&lang=en&view=xml&ids=';
const ZIEL = path.join(__dirname, '..', 'js', 'wetter.js');

async function holeJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' für ' + url);
  return res.json();
}

function listeBauen(stationen) {
  return stationen
    .filter(s => s.ending === null && s.type === 'sk')
    .sort((a, b) => a.station - b.station)
    .map(s => ({
      id: s.station,
      name: String(s.name).replace(/'/g, "\\'"),
      lat: Math.round(s.lat * 10000) / 10000,
      lon: Math.round(s.lon * 10000) / 10000
    }));
}

function blockBauen(liste) {
  return liste.map(s => "    { id: " + s.id + ", name: '" + s.name + "', lat: " + s.lat.toFixed(4) +
    ', lon: ' + s.lon.toFixed(4) + ' }').join(',\n');
}

async function main() {
  const roh = await holeJson(STATIONEN);
  const liste = listeBauen(roh);
  if (!liste.length) throw new Error('keine Synop-Stationen gefunden');
  const block = blockBauen(liste);

  if (process.argv.includes('--probe')) {
    for (const s of liste) {
      try {
        const res = await fetch(PROGNOSE + s.id);
        const xml = await res.text();
        const gueltig = /<station\b[^>]*valid="1"/.test(xml);
        const stunden = (xml.match(/<forecast>/g) || []).length;
        console.log(String(s.id).padStart(5) + ' ' + s.name.padEnd(22) + (gueltig ? 'Prognose, ' + stunden + ' Einträge' : 'KEINE Prognose (valid=0)'));
      } catch (e) {
        console.log(String(s.id).padStart(5) + ' ' + s.name.padEnd(22) + 'Fehler: ' + e.message);
      }
    }
  }

  if (!process.argv.includes('--schreiben')) {
    console.log('// ' + liste.length + ' Stationen (--schreiben übernimmt sie in js/wetter.js)');
    console.log(block);
    return;
  }

  const quelle = fs.readFileSync(ZIEL, 'utf8');
  const muster = /(var VEDUR_STATIONEN = \[\n)([\s\S]*?)(\n  \];)/;
  if (!muster.test(quelle)) throw new Error('VEDUR_STATIONEN-Block in js/wetter.js nicht gefunden');
  fs.writeFileSync(ZIEL, quelle.replace(muster, (_, a, __, c) => a + block + c));
  console.log('js/wetter.js: ' + liste.length + ' Stationen geschrieben');
}

main().catch(e => {
  console.error('Fehler: ' + e.message);
  process.exitCode = 1;
});
