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
#   0 2 * * * /bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh >> /var/www/vhosts/fotoweb.li/private/alt.log 2>&1
#   (ueber /bin/sh aufgerufen, damit ein fehlendes x-Recht nicht stoert;
#    direkt ./tools/backfill-alt.sh geht genauso, braucht aber chmod +x)
#
# Vorher pruefen, ohne etwas zu schreiben:
#   /bin/sh tools/backfill-alt.sh --pruefen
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
PRUEFEN=0
case "${1:-}" in
    --pruefen|--check) PRUEFEN=1; shift ;;
esac

php_finden() {
    if [ -n "${PHP:-}" ]; then
        [ -x "$PHP" ] && { echo "$PHP"; return 0; }
        return 1
    fi
    for k in /usr/bin/php /usr/local/bin/php /usr/bin/php-cli; do
        [ -x "$k" ] && { echo "$k"; return 0; }
    done
    for k in $(ls -1 /usr/bin/php8.* /usr/bin/php7.* /opt/plesk/php/*/bin/php 2>/dev/null | sort -rV || true); do
        [ -x "$k" ] && { echo "$k"; return 0; }
    done
    p=$(command -v php 2>/dev/null) || p=""
    [ -n "$p" ] && [ -x "$p" ] && { echo "$p"; return 0; }
    return 1
}

if PHP_GEFUNDEN=$(php_finden); then PHP="$PHP_GEFUNDEN"; else PHP=""; fi
PHP_FEHLT="gesucht: \$PHP, /usr/bin/php, /usr/bin/php8.*, /opt/plesk/php/*/bin/php, PATH"

if [ -z "${PRIV:-}" ]; then
    if [ -d "$ROOT/../private" ]; then PRIV="$ROOT/../private"; else PRIV="$ROOT/private"; fi
fi

GEONAMES="${GEONAMES:-$PRIV/allCountries.txt}"
if [ ! -f "$GEONAMES" ] && [ -f "$ROOT/private/allCountries.txt" ]; then
    GEONAMES="$ROOT/private/allCountries.txt"
fi

MAXTIME="${MAXTIME:-0}"
ALTMAX="${ALTMAX:-240}"
STATE="$PRIV/.alt-state"

state_stand() {
    if [ -f "$STATE" ]; then
        s=$(cat "$STATE" 2>/dev/null) || s=""
        if [ "$s" = "FERTIG" ]; then echo "FERTIG (Lauf abgeschlossen)"; else echo "${s:-leer} (Byte-Offset, Lauf wird fortgesetzt)"; fi
    else
        echo "keine (Lauf beginnt bei Byte 0)"
    fi
}

zugang_datei() {
    for f in "$PRIV/import.local.php" "$ROOT/import.local.php" "$PRIV/ort-db.local.php" "$ROOT/ort-db.local.php"; do
        if [ -f "$f" ]; then echo "$f"; return 0; fi
    done
    return 1
}

if [ "$PRUEFEN" -eq 1 ]; then
    ok=0
    echo "== $(date '+%Y-%m-%d %H:%M:%S') backfill-alt --pruefen (schreibt nichts)"
    echo "Skript:  $ROOT/tools/backfill-alt.sh"
    echo "Aufruf:  $0"
    echo "Daten:   $PRIV"
    if [ -d "$PRIV" ]; then
        if [ -w "$PRIV" ]; then echo "         schreibbar: ja"; else echo "         schreibbar: NEIN – Rechte des Cron-Users pruefen"; ok=1; fi
    elif [ -w "$(dirname -- "$PRIV")" ]; then
        echo "         existiert noch nicht, wird angelegt (Elternverzeichnis schreibbar)"
    else
        echo "         existiert nicht und Elternverzeichnis ist nicht schreibbar – mkdir -p '$PRIV' von Hand"; ok=1
    fi
    if [ -n "$PHP" ]; then
        v=$("$PHP" -r 'echo PHP_VERSION;' 2>/dev/null) || v="?"
        echo "PHP:     $PHP (PHP $v)"
    else
        echo "PHP:     NICHT GEFUNDEN – $PHP_FEHLT"
        echo "         setzen mit PHP=/usr/bin/php (oder das Binary aus einem laufenden Cron-Job nehmen)"
        ok=1
    fi
    if [ -f "$GEONAMES" ]; then
        b=$(wc -c < "$GEONAMES" 2>/dev/null | tr -d ' ') || b="?"
        echo "Quelle:  $GEONAMES ($b Bytes)"
        [ "$b" = "?" ] || [ "$b" -gt 1000000 ] || { echo "         zu klein fuer allCountries.txt – Datei neu holen (siehe unten)"; ok=1; }
    else
        echo "Quelle:  FEHLT – $GEONAMES"
        echo "         holen:  curl -fL -o '$PRIV/allCountries.zip' https://download.geonames.org/export/dump/allCountries.zip"
        echo "                 unzip -o '$PRIV/allCountries.zip' -d '$PRIV'"
        ok=1
    fi
    echo "State:   $STATE -> $(state_stand)"
    if z=$(zugang_datei); then
        echo "Zugang:  $z (existiert; Inhalt wird hier nicht angezeigt)"
    else
        echo "Zugang:  FEHLT – import.local.php (Schreib-User) in $PRIV anlegen, Vorlage tools/import.local.example.php"
        ok=1
    fi
    if [ "$ok" -eq 0 ]; then
        if [ -f "$STATE" ] && [ "$(cat "$STATE" 2>/dev/null)" = "FERTIG" ]; then
            echo "Bereit:  ja, aber nichts zu tun – Lauf ist fertig (neu: rm '$STATE')"
        else
            echo "Bereit:  ja – Start mit: /bin/sh $ROOT/tools/backfill-alt.sh"
        fi
    else
        echo "Bereit:  NEIN – siehe Zeilen oben"
    fi
    exit "$ok"
fi

[ -n "$PHP" ] || {
    echo "FEHLER: kein PHP gefunden ($PHP_FEHLT)." >&2
    echo "        Fix: im Cron PHP=/usr/bin/php voranstellen oder /bin/sh tools/backfill-alt.sh --pruefen laufen lassen." >&2
    exit 1
}

mkdir -p "$PRIV" 2>/dev/null || {
    echo "FEHLER: Verzeichnis $PRIV laesst sich nicht anlegen (Rechte des Cron-Users?)." >&2
    exit 1
}

[ -f "$GEONAMES" ] || {
    echo "FEHLER: allCountries.txt fehlt ($GEONAMES)." >&2
    echo "        holen: curl -fL -o '$PRIV/allCountries.zip' https://download.geonames.org/export/dump/allCountries.zip" >&2
    echo "               unzip -o '$PRIV/allCountries.zip' -d '$PRIV'" >&2
    exit 1
}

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
