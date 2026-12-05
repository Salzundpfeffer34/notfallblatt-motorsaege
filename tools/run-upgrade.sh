#!/bin/sh
# run-upgrade.sh – Ort-DB per GeoNames-Volldump aktualisieren (braucht Internet).
#
# Schritte: allCountries.zip laden -> entpacken -> tools/upgrade-ort-db.py laufen lassen
#           -> js/ort-db.js + ort-db.sql neu generieren (eine einzige SQL-DB) -> Beispielzeilen ausgeben.
#
# Aufruf:   sh tools/run-upgrade.sh [--features P,FRST,PEAK,PASS] [--min-pop 10] [--keep]
# Optionen:
#   --features ...   GeoNames-Feature-Klassen/Codes (Default: P,FRST,PEAK,PASS)
#   --min-pop N      Siedlungen (Klasse P) erst ab N Einwohnern (Default: 10)
#   --keep           allCountries.txt nach dem Lauf behalten (Default: löschen)
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
WORK="${TMPDIR:-/tmp}/ortdb-upgrade-$$"
FEATURES="P,FRST,PEAK,PASS"
MINPOP=10
KEEP=0

while [ $# -gt 0 ]; do
  case "$1" in
    --features) FEATURES="$2"; shift 2;;
    --min-pop)  MINPOP="$2"; shift 2;;
    --keep)     KEEP=1; shift;;
    *) echo "unbekannte Option: $1" >&2; exit 2;;
  esac
done

mkdir -p "$WORK"
trap 'if [ "$KEEP" -eq 0 ]; then rm -rf "$WORK"; fi' EXIT

echo "== 1/3  lade allCountries.zip ..."
curl -fL -o "$WORK/allCountries.zip" https://download.geonames.org/export/dump/allCountries.zip

echo "== 2/3  entpacke ..."
cd "$WORK"
unzip -o allCountries.zip >/dev/null
[ -f allCountries.txt ] || { echo "allCountries.txt fehlt nach dem Entpacken" >&2; exit 1; }

echo "== 3/3  upgrade (features=$FEATURES min-pop=$MINPOP) ..."
cd "$ROOT"
python3 tools/upgrade-ort-db.py \
  --sql ort-db.sql \
  --geonames "$WORK/allCountries.txt" \
  --features "$FEATURES" \
  --min-pop "$MINPOP" \
  --out-js js/ort-db.js \
  --out-sql ort-db.sql

echo
echo "== Ergebnis (erste Zeilen) =="
head -3 js/ort-db.js | cut -c1-140
echo
echo "weiter: git add js/ort-db.js ort-db.sql && git commit ..."
[ "$KEEP" -eq 1 ] && echo "Dump behalten in: $WORK"
