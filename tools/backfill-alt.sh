#!/bin/sh
# backfill-alt.sh – einmalig alt/alt2 fuer ALLE bestehenden Zeilen nachziehen.
#
#   * setzt nur die beiden Spalten (UPDATE), kein INSERT, kein TRUNCATE
#   * kein Zeitlimit: laeuft in einem Durchgang durch allCountries.txt
#   * merkt den Byte-Offset in private/.alt-state; wird der Prozess vom Hoster
#     gekappt, macht der naechste Start dort weiter (mehrfach ausfuehrbar)
#   * ist der Lauf durch, steht FERTIG in der State-Datei -> weitere Aufrufe
#     melden das nur noch und aendern nichts (Job kann dann geloescht werden)
#
# Aufruf (Plesk-Cron, einmalig – z. B. heute Nacht 02:00):
#   0 2 * * * /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh >> /var/www/vhosts/fotoweb.li/private/alt.log 2>&1
#
# Aufruf (SSH, direkt):
#   sh tools/backfill-alt.sh
#
# Optionen per Umgebung:
#   PHP=/opt/plesk/php/8.3/bin/php   anderes PHP-Binary
#   GEONAMES=/pfad/allCountries.txt  andere Quelldatei
#   PRIV=/pfad/private               anderes Datenverzeichnis (Default: ../private)
#   MAXTIME=5400                     Zeitlimit in Sekunden (Default: 0 = kein Limit)
#   ALTMAX=240                       Zeichenbudget je Spalte
# Zusaetzliche Argumente werden an tools/import-geonames.php durchgereicht.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

PHP="${PHP:-}"
if [ -z "$PHP" ]; then
    for k in /opt/plesk/php/8.2/bin/php /opt/plesk/php/8.1/bin/php /opt/plesk/php/8.3/bin/php /usr/bin/php; do
        [ -x "$k" ] && { PHP="$k"; break; }
    done
fi
[ -n "$PHP" ] || { echo "kein PHP gefunden (PHP=/pfad/php setzen)" >&2; exit 1; }

if [ -z "${PRIV:-}" ]; then
    if [ -d "$ROOT/../private" ]; then PRIV="$ROOT/../private"; else PRIV="$ROOT/private"; fi
fi
mkdir -p "$PRIV"

GEONAMES="${GEONAMES:-$PRIV/allCountries.txt}"
if [ ! -f "$GEONAMES" ] && [ -f "$ROOT/private/allCountries.txt" ]; then
    GEONAMES="$ROOT/private/allCountries.txt"
fi
[ -f "$GEONAMES" ] || { echo "allCountries.txt fehlt ($GEONAMES) – Release-Asset geonames-allcountries holen" >&2; exit 1; }

MAXTIME="${MAXTIME:-0}"
ALTMAX="${ALTMAX:-240}"
STATE="$PRIV/.alt-state"

if [ -f "$STATE" ] && [ "$(cat "$STATE" 2>/dev/null)" = "FERTIG" ]; then
    echo "FERTIG: alt/alt2 sind bereits nachgezogen ($STATE). Neu starten: rm '$STATE'"
    exit 0
fi

echo "== $(date '+%Y-%m-%d %H:%M:%S') backfill-alt: $PHP, $GEONAMES, State $STATE, maxtime $MAXTIME"
"$PHP" "$ROOT/tools/import-geonames.php" \
    --geonames "$GEONAMES" \
    --nur-alt \
    --state "$STATE" \
    --alt-max "$ALTMAX" \
    --maxtime "$MAXTIME" \
    "$@"
