#!/bin/sh
# rebuild-orte.sh – Tabelle `orte` komplett neu aufbauen (TRUNCATE + Vollimport)
# und dabei die Nacharbeit gleich mitmachen (iata + Hoehen-Patch).
#
#   ACHTUNG: loescht ALLE Zeilen in `orte` und liest allCountries.txt neu ein.
#   * nur im Wartungsfenster, NICHT als Cronjob (jeder Lauf = Stunden Ausfall
#     der Ortssuche)
#   * vorher Backup: phpMyAdmin -> DB -> Tabelle orte -> Export (SQL, gzip)
#   * bricht der Import ab, steht eine halbe Tabelle da; dann Backup zurueck
#     oder erneut starten (der Import leert am Anfang wieder)
#
# Ablauf:
#   1. Pruefungen (PHP, allCountries.txt, private/, Zugangsdatei)
#   2. Sicherheitsabfrage (ohne --ja wird nichts geloescht)
#   3. import-geonames.php --fresh  (TRUNCATE + INSERT IGNORE, alt/alt2/alt3 gleich mit)
#   4. fill-iata.php                (iata, weil der Import sie auf NULL setzt)
#   5. fill-dem-etopo1.php          (Hoehen-Patch schreiben; Einspielen von Hand)
#
# Aufruf (SSH/Plesk, eine Zeile):
#   /bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/rebuild-orte.sh --pruefen
#   /bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/rebuild-orte.sh
#
# Optionen:
#   --pruefen        nur zeigen, was passieren wuerde (schreibt nichts)
#   --ja             ohne Rueckfrage starten (fuer Skripte/erfahrene Nutzer)
#   --ohne-iata      Schritt 4 ueberspringen
#   --ohne-dem       Schritt 5 ueberspringen
#   --grid PFAD      ETOPO1-Gitter (Default: <Docroot>/etopo1_ice_g_i2.bin)
#   -- <args>        Rest geht an import-geonames.php (z.B. -- <args>)
# Umgebung: PHP=… , GEONAMES=… , PRIV=… , LOG=… , FEATURES=… , MINPOP=…
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

JA=0
PRUEFEN=0
MIT_IATA=1
MIT_DEM=1
GRID="${GRID:-$ROOT/etopo1_ice_g_i2.bin}"
IMPORT_ARGS=""

while [ $# -gt 0 ]; do
    case "$1" in
        --pruefen|--check) PRUEFEN=1; shift ;;
        --ja|--yes) JA=1; shift ;;
        --ohne-iata) MIT_IATA=0; shift ;;
        --ohne-dem) MIT_DEM=0; shift ;;
        --grid) GRID="$2"; shift 2 ;;
        --) shift; IMPORT_ARGS="$*"; break ;;
        *) echo "unbekannte Option: $1" >&2; exit 2 ;;
    esac
done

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

if PHP_GEFUNDEN=$(php_finden); then PHP="$PHP_GEFUNDEN"; else PHP=""; fi
PHP_VERSION=""
if [ -n "$PHP" ]; then PHP_VERSION=$(php_version "$PHP"); fi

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

GEONAMES="${GEONAMES:-$PRIV/allCountries.txt}"
FEATURES="${FEATURES:-P,S,H,PASS,PK}"
MINPOP="${MINPOP:-1}"
ALTMAX="${ALTMAX:-240}"
PATCH="$PRIV/dem-etopo1.patch.sql"
LOG="${LOG:-$PRIV/rebuild.log}"

if [ "$PRUEFEN" -eq 1 ]; then
    ok=0
    det=""
    zeile() { det="$det$1
"; }
    zeile "Skript:  $ROOT/tools/rebuild-orte.sh"
    zeile "Daten:   $PRIV"
    if [ -d "$PRIV" ] && [ -w "$PRIV" ]; then zeile "         schreibbar: ja"; else zeile "         schreibbar: NEIN"; ok=1; fi
    if [ -n "$PHP" ]; then zeile "PHP:     $PHP${PHP_VERSION:+ (PHP $PHP_VERSION)}"; else zeile "PHP:     NICHT GEFUNDEN (PHP=/pfad/php setzen)"; ok=1; fi
    if [ -f "$GEONAMES" ]; then
        b=$(wc -c < "$GEONAMES" 2>/dev/null | tr -d ' ') || b="?"
        zeile "Quelle:  $GEONAMES ($b Bytes)"
        if [ "$b" != "?" ] && [ "$b" -lt 1000000 ]; then zeile "         zu klein fuer allCountries.txt"; ok=1; fi
    else
        zeile "Quelle:  FEHLT - $GEONAMES"; ok=1
    fi
    if [ "$MIT_DEM" -eq 1 ]; then
        if [ -f "$GRID" ]; then zeile "Gitter:  $GRID ($(wc -c < "$GRID" | tr -d ' ') Bytes)"; else zeile "Gitter:  FEHLT - $GRID (Schritt 5 wird uebersprungen, --ohne-dem setzt es still)"; fi
    else
        zeile "Gitter:  uebersprungen (--ohne-dem)"
    fi
    if [ "$MIT_IATA" -eq 1 ]; then zeile "iata:    wird nach dem Import neu gefuellt"; else zeile "iata:    uebersprungen (--ohne-iata)"; fi
    zusatz=""
    if [ -n "$IMPORT_ARGS" ]; then zusatz=", zusaetzlich: $IMPORT_ARGS"; fi
    zeile "Plan:    TRUNCATE orte -> Vollimport ($FEATURES, min-pop $MINPOP, alt-max $ALTMAX$zusatz)"
    zeile "Warnung: waehrend des Laufs liefert die Ortssuche nichts/Teilbestand"
    if [ -f "$PATCH" ]; then zeile "Patch:   alt vorhanden: $PATCH"; fi
    if [ "$ok" -eq 0 ]; then ergebnis="Bereit:  ja - Start mit: /bin/sh $ROOT/tools/rebuild-orte.sh"; else ergebnis="Bereit:  NEIN - Details darunter"; fi
    echo "== $(date '+%Y-%m-%d %H:%M:%S') rebuild-orte --pruefen (schreibt nichts)"
    echo "$ergebnis"
    printf '%s' "$det"
    exit "$ok"
fi

[ -n "$PHP" ] || { echo "FEHLER: kein PHP gefunden." >&2; exit 1; }
[ -f "$GEONAMES" ] || { echo "FEHLER: allCountries.txt fehlt ($GEONAMES)." >&2; exit 1; }
if [ "$JA" -ne 1 ]; then
    echo "ACHTUNG: alle Zeilen in \`orte\` werden geloescht und neu eingelesen."
    echo "         Waehrend des Laufs ist die Ortssuche nicht verfuegbar."
    echo "         Vorher Backup machen (phpMyAdmin: Export der Tabelle orte)."
    printf 'Wirklich starten? (ja/nein): '
    antwort=""
    read -r antwort || antwort=""
    case "$antwort" in
        ja|j|JA|Ja) ;;
        *) echo "abgebrochen - nichts geaendert"; exit 1 ;;
    esac
fi

mkdir -p "$PRIV" 2>/dev/null || true
if [ ! -t 1 ] && [ "${REBUILD_GELOGGT:-0}" != "1" ]; then
    if : >>"$LOG" 2>/dev/null; then
        REBUILD_GELOGGT=1
        export REBUILD_GELOGGT
        exec >>"$LOG" 2>&1
        echo "== $(date '+%Y-%m-%d %H:%M:%S') Start rebuild-orte (Log: $LOG)"
    fi
fi

t0=$(date '+%s' 2>/dev/null) || t0=0
echo "== $(date '+%Y-%m-%d %H:%M:%S') 1/3 Vollimport mit TRUNCATE ($PHP${PHP_VERSION:+ (PHP $PHP_VERSION)}, $GEONAMES)"
if [ -n "$IMPORT_ARGS" ]; then
    # shellcheck disable=SC2086
    set -- $IMPORT_ARGS
else
    set --
fi
"$PHP" "$ROOT/tools/import-geonames.php" --geonames "$GEONAMES" --fresh \
    --features "$FEATURES" --min-pop "$MINPOP" --alt-max "$ALTMAX" \
    "$@"

if [ "$MIT_IATA" -eq 1 ]; then
    echo "== $(date '+%Y-%m-%d %H:%M:%S') 2/3 iata neu fuellen"
    "$PHP" "$ROOT/tools/fill-iata.php"
else
    echo "== $(date '+%Y-%m-%d %H:%M:%S') 2/3 iata uebersprungen (--ohne-iata)"
fi

if [ "$MIT_DEM" -eq 1 ] && [ -f "$GRID" ]; then
    echo "== $(date '+%Y-%m-%d %H:%M:%S') 3/3 Hoehen-Patch schreiben: $PATCH"
    "$PHP" "$ROOT/tools/fill-dem-etopo1.php" --grid "$GRID" --out "$PATCH"
    echo "   Patch bereitstellen: phpMyAdmin -> Datenbank -> Tab SQL/Import -> $PATCH"
else
    echo "== $(date '+%Y-%m-%d %H:%M:%S') 3/3 Hoehen uebersprungen (--ohne-dem oder Gitter fehlt)"
fi

t1=$(date '+%s' 2>/dev/null) || t1=0
echo "== $(date '+%Y-%m-%d %H:%M:%S') fertig nach $((t1 - t0)) s"
echo "   Kontrolle: SELECT COUNT(*) FROM orte;  und  ort-db.php?q=Zurigo"
[ -f "$PATCH" ] && echo "   offen: Hoehen-Patch einspielen ($PATCH)"
exit 0
