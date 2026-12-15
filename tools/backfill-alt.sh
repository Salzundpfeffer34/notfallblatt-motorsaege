#!/bin/sh
# backfill-alt.sh – einmalig alt/alt2/alt3 fuer ALLE bestehenden Zeilen nachziehen.
#
#   * setzt nur die beiden Spalten (UPDATE), kein INSERT, kein TRUNCATE
#   * kein Zeitlimit: laeuft in einem Durchgang durch allCountries.txt
#   * merkt den Byte-Offset in private/.alt-state; wird der Prozess vom Hoster
#     gekappt, macht der naechste Start dort weiter (mehrfach ausfuehrbar)
#   * ist der Lauf durch, steht FERTIG in der State-Datei -> weitere Aufrufe
#     melden das nur noch und aendern nichts (Job kann dann geloescht werden)
#   * schreibt sein Log SELBST nach private/alt.log – der Cron-Eintrag braucht
#     keine Umleitung. Eine Umleitung in ein Verzeichnis, das es nicht gibt,
#     laesst die Shell namlich abbrechen, BEVOR das Skript startet (Fehler nach
#     1 Sekunde, kein Log). Genau das umgeht dieser Aufruf.
#
# Aufruf (Plesk-Cron, einmalig – z. B. heute Nacht 02:00):
#   0 2 * * * /bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh
#
# Vorher pruefen, ohne etwas zu schreiben:
#   /bin/sh tools/backfill-alt.sh --pruefen
#
# Aufruf (SSH, direkt – Ausgabe im Terminal, keine Log-Datei):
#   sh tools/backfill-alt.sh
#
# Optionen per Umgebung:
#   PHP=/opt/plesk/php/8.5/bin/php   anderes PHP-Binary (sonst nimmt das Skript
#                                    automatisch die hoechste gefundene Version)
#   PHP_SUCHPFAD=/opt/plesk/php/8.5/bin  zusaetzliches Verzeichnis fuer die Suche
#   GEONAMES=/pfad/allCountries.txt  andere Quelldatei
#   PRIV=/pfad/private               anderes Datenverzeichnis
#                                    (Default: ../private, sonst ./geschuetzt)
#   LOG=/pfad/alt.log                anderes Logziel (Default: <PRIV>/alt.log)
#   MAXTIME=5400                     Zeitlimit in Sekunden (Default: 0 = kein Limit)
#   ALTMAX=240                       Zeichenbudget je Spalte
# Zusaetzliche Argumente werden an tools/import-geonames.php durchgereicht.
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
PRUEFEN=0
case "${1:-}" in
    --pruefen|--check) PRUEFEN=1; shift ;;
esac

php_version() {
    vid=$("$1" -r 'echo PHP_VERSION_ID;' 2>/dev/null) || vid=""
    case "$vid" in
        ''|*[!0-9]*) echo "" ;;
        *) echo "$((vid/10000)).$(((vid/100)%100)).$((vid%100))" ;;
    esac
}

php_kandidaten() {
    {
        printf '%s\n' /opt/plesk/php/*/bin/php /usr/bin/php8.* /usr/bin/php7.* /usr/bin/php /usr/local/bin/php /usr/bin/php-cli
        if [ -n "${PHP_SUCHPFAD:-}" ]; then printf '%s\n' "$PHP_SUCHPFAD"/php*; fi
        command -v php 2>/dev/null || true
    } | while IFS= read -r k; do
        if [ -f "$k" ] && [ -x "$k" ]; then echo "$k"; fi
    done | sort -u
}

php_finden() {
    if [ -n "${PHP:-}" ]; then
        if [ -x "$PHP" ]; then echo "$PHP"; return 0; fi
        return 1
    fi
    best=""
    bestid=0
    for k in $(php_kandidaten); do
        vid=$("$k" -r 'echo PHP_VERSION_ID;' 2>/dev/null) || vid=0
        case "$vid" in ''|*[!0-9]*) vid=0 ;; esac
        if [ "$vid" -gt "$bestid" ]; then bestid="$vid"; best="$k"; fi
    done
    [ -n "$best" ] || return 1
    echo "$best"
}

php_liste() {
    for k in $(php_kandidaten); do
        v=$(php_version "$k")
        echo "         $k${v:+ (PHP $v)}"
    done
}

if PHP_GEFUNDEN=$(php_finden); then PHP="$PHP_GEFUNDEN"; else PHP=""; fi
PHP_VERSION=""
if [ -n "$PHP" ]; then PHP_VERSION=$(php_version "$PHP"); fi
PHP_FEHLT="gesucht: \$PHP, /opt/plesk/php/*/bin/php, /usr/bin/php8.*, /usr/bin/php, PATH"

php_prueft_syntax() {
    "$PHP" -l "$1" >/dev/null 2>&1
}

if [ -z "${PRIV:-}" ]; then
    PRIV=""
    for d in "$ROOT/../private" "$ROOT/geschuetzt"; do
        if [ -d "$d" ]; then
            PRIV="$d"
            if [ -w "$d" ]; then break; fi
        fi
    done
    [ -n "$PRIV" ] || PRIV="$ROOT/../private"
fi

GEONAMES_UEBERGABEN="${GEONAMES:-}"
GEONAMES="${GEONAMES:-$PRIV/allCountries.txt}"
if [ -z "$GEONAMES_UEBERGABEN" ] && [ ! -f "$GEONAMES" ] && [ -f "$ROOT/geschuetzt/allCountries.txt" ]; then
    GEONAMES="$ROOT/geschuetzt/allCountries.txt"
fi

MAXTIME="${MAXTIME:-0}"
ALTMAX="${ALTMAX:-240}"
STATE="$PRIV/.alt-state"
LOG_UEBERGABEN="${LOG:-}"
LOG="${LOG:-$PRIV/alt.log}"

state_stand() {
    if [ -f "$STATE" ]; then
        s=$(cat "$STATE" 2>/dev/null) || s=""
        if [ "$s" = "FERTIG" ]; then echo "FERTIG (Lauf abgeschlossen)"; else echo "${s:-leer} (Byte-Offset, Lauf wird fortgesetzt)"; fi
    else
        echo "keine (Lauf beginnt bei Byte 0)"
    fi
}

zugang_datei() {
    for f in "$PRIV/db-schreiben.local.php" "$ROOT/db-schreiben.local.php" "$PRIV/db-lesen.local.php" "$ROOT/db-lesen.local.php"; do
        if [ -f "$f" ]; then echo "$f"; return 0; fi
    done
    return 1
}

if [ "$PRUEFEN" -eq 1 ]; then
    ok=0
    det=""
    zeile() {
        det="$det$1
"
    }

    zeile "Skript:  $ROOT/tools/backfill-alt.sh"
    zeile "Daten:   $PRIV"
    if [ -d "$PRIV" ]; then
        if [ -w "$PRIV" ]; then
            zeile "         schreibbar: ja"
        else
            zeile "         schreibbar: NEIN - Rechte des Cron-Users pruefen"
            ok=1
        fi
    elif [ -w "$(dirname -- "$PRIV")" ]; then
        zeile "         existiert noch nicht, wird angelegt (Elternverzeichnis schreibbar)"
    else
        zeile "         existiert nicht, Elternverzeichnis nicht schreibbar - mkdir -p von Hand"
        ok=1
    fi
    zeile "Log:     $LOG"

    if [ -n "$PHP" ]; then
        zeile "PHP:     $PHP${PHP_VERSION:+ (PHP $PHP_VERSION)}"
        n=$(php_kandidaten | wc -l | tr -d ' ') || n=0
        if [ "${n:-0}" -gt 1 ]; then
            zeile "         alle gefundenen Binaries (genommen wird die hoechste Version):"
            for k in $(php_kandidaten); do
                v=$(php_version "$k")
                zeile "         $k${v:+ (PHP $v)}"
            done
        fi
        if "$PHP" -m 2>/dev/null | grep -q '^pdo_mysql$'; then
            zeile "Ext:     pdo_mysql OK"
        else
            zeile "Ext:     pdo_mysql FEHLT in $PHP - ohne dieses Modul keine DB-Verbindung"
            ok=1
        fi
        for f in tools/import-geonames.php tools/alt-auswahl.php; do
            if php_prueft_syntax "$ROOT/$f"; then
                zeile "Syntax:  $f OK"
            else
                zeile "Syntax:  $f FEHLER unter $PHP"
                zeile "         $("$PHP" -l "$ROOT/$f" 2>&1 | tr '\n' ' ')"
                ok=1
            fi
        done
    else
        zeile "PHP:     NICHT GEFUNDEN - $PHP_FEHLT"
        for k in $(php_kandidaten); do
            zeile "         $k"
        done
        zeile "         setzen mit PHP=/opt/plesk/php/8.5/bin/php"
        ok=1
    fi

    if [ -f "$GEONAMES" ]; then
        b=$(wc -c < "$GEONAMES" 2>/dev/null | tr -d ' ') || b="?"
        zeile "Quelle:  $GEONAMES ($b Bytes)"
        if [ "$b" != "?" ] && [ "$b" -lt 1000000 ]; then
            zeile "         zu klein fuer allCountries.txt - Datei neu holen"
            ok=1
        fi
    else
        zeile "Quelle:  FEHLT - $GEONAMES"
        zeile "         holen:  curl -fL -o '$PRIV/allCountries.zip' https://download.geonames.org/export/dump/allCountries.zip"
        zeile "                 unzip -o '$PRIV/allCountries.zip' -d '$PRIV'"
        ok=1
    fi
    if [ -f "$ROOT/tools/pruef-db.php" ]; then
        if dbout=$("$PHP" "$ROOT/tools/pruef-db.php" 2>&1); then
            zeile "DB:      OK (Verbindung, Tabelle, alt/alt2/alt3, Schreibrechte)"
        else
            zeile "DB:      FEHLER - Datenbank/Zugang pruefen:"
            while IFS= read -r dbzeile; do
                if [ -n "$dbzeile" ]; then zeile "         $dbzeile"; fi
            done <<EOF
$dbout
EOF
            ok=1
        fi
    fi
    zeile "State:   $STATE -> $(state_stand)"
    if zd=$(zugang_datei); then
        zeile "Zugang:  $zd (existiert; Inhalt wird nicht angezeigt)"
    else
        zeile "Zugang:  FEHLT - db-schreiben.local.php (Schreib-User) in $PRIV, Vorlage tools/db-schreiben.example.php"
        ok=1
    fi

    if [ "$ok" -eq 0 ]; then
        if [ -f "$STATE" ] && [ "$(cat "$STATE" 2>/dev/null)" = "FERTIG" ]; then
            ergebnis="Bereit:  ja, aber nichts zu tun - Lauf ist fertig (neu: rm '$STATE')"
        else
            ergebnis="Bereit:  ja - Start mit: /bin/sh $ROOT/tools/backfill-alt.sh"
        fi
    else
        ergebnis="Bereit:  NEIN - Details darunter"
    fi
    echo "== $(date '+%Y-%m-%d %H:%M:%S') backfill-alt --pruefen (schreibt nichts)"
    echo "$ergebnis"
    printf '%s' "$det"
    exit "$ok"
fi

if ! mkdir -p "$PRIV" 2>/dev/null; then
    if mkdir -p "$ROOT/geschuetzt" 2>/dev/null; then
        echo "Hinweis: $PRIV nicht beschreibbar, weiche auf $ROOT/geschuetzt aus" >&2
        PRIV="$ROOT/geschuetzt"
        [ -n "$GEONAMES_UEBERGABEN" ] || GEONAMES="$PRIV/allCountries.txt"
        STATE="$PRIV/.alt-state"
        LOG="${LOG_UEBERGABEN:-$PRIV/alt.log}"
    else
        echo "FEHLER: weder $PRIV noch $ROOT/geschuetzt laesst sich anlegen (Rechte des Cron-Users?)." >&2
        exit 1
    fi
fi

if [ ! -t 1 ] && [ "${BACKFILL_GELOGGT:-0}" != "1" ]; then
    if : >>"$LOG" 2>/dev/null; then
        BACKFILL_GELOGGT=1
        export BACKFILL_GELOGGT
        exec >>"$LOG" 2>&1
        echo "== $(date '+%Y-%m-%d %H:%M:%S') Start (Log: $LOG)"
    else
        echo "Hinweis: Log $LOG nicht schreibbar, Ausgabe bleibt auf stdout" >&2
    fi
fi

[ -n "$PHP" ] || {
    echo "FEHLER: kein PHP gefunden ($PHP_FEHLT)." >&2
    echo "        Fix: im Cron PHP=/usr/bin/php voranstellen oder /bin/sh tools/backfill-alt.sh --pruefen laufen lassen." >&2
    exit 1
}

[ -f "$GEONAMES" ] || {
    echo "FEHLER: allCountries.txt fehlt ($GEONAMES)." >&2
    echo "        holen: curl -fL -o '$PRIV/allCountries.zip' https://download.geonames.org/export/dump/allCountries.zip" >&2
    echo "               unzip -o '$PRIV/allCountries.zip' -d '$PRIV'" >&2
    exit 1
}

if [ -f "$STATE" ] && [ "$(cat "$STATE" 2>/dev/null)" = "FERTIG" ]; then
    echo "FERTIG: alt/alt2/alt3 sind bereits nachgezogen ($STATE). Neu starten: rm '$STATE'"
    exit 0
fi

if [ -f "$ROOT/tools/pruef-db.php" ] && ! "$PHP" "$ROOT/tools/pruef-db.php" --quiet; then
    echo "FEHLER: die Datenbank ist fuer den Nachlauf nicht bereit:" >&2
    "$PHP" "$ROOT/tools/pruef-db.php" 2>&1 | sed 's/^/        /' >&2
    exit 1
fi

if ! php_prueft_syntax "$ROOT/tools/import-geonames.php"; then
    echo "FEHLER: $PHP${PHP_VERSION:+ (PHP $PHP_VERSION)} kann tools/import-geonames.php nicht auswerten:" >&2
    "$PHP" -l "$ROOT/tools/import-geonames.php" 2>&1 | sed 's/^/        /' >&2
    echo "        Fix: im Cron ein neueres PHP vorgeben, z.B. PHP=/opt/plesk/php/8.5/bin/php. Gefunden:" >&2
    php_liste >&2
    exit 1
fi

echo "== $(date '+%Y-%m-%d %H:%M:%S') backfill-alt: $PHP${PHP_VERSION:+ (PHP $PHP_VERSION)}, $GEONAMES, State $STATE, maxtime $MAXTIME"
"$PHP" "$ROOT/tools/import-geonames.php" \
    --geonames "$GEONAMES" \
    --nur-alt \
    --state "$STATE" \
    --alt-max "$ALTMAX" \
    --maxtime "$MAXTIME" \
    "$@"
