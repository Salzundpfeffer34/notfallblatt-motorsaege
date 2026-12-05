#!/bin/sh
# fetch-ort-db-asset.sh – lädt die aktuelle ort-db.sql als GitHub-Release-Asset
# (Tag: ort-db-sql) in das angegebene Verzeichnis. Fallback: bei Fehler bleibt die
# bestehende Datei unangetastet (offline/kein Asset -> alte Version).
#
# Einsatz z. B. als "Zusätzliche Bereitstellungsaktion" im Plesk-Git-Deploy:
#   sh /var/www/vhosts/fotoweb.li/httpdocs/tools/fetch-ort-db-asset.sh /var/www/vhosts/fotoweb.li/httpdocs
#
# Voraussetzung: Release mit Tag "ort-db-sql" und Asset "ort-db.sql" anlegen, z. B.:
#   gh release create ort-db-sql --repo Salzundpfeffer34/notfallblatt-motorsaege \
#     --title "ort-db.sql (MySQL-Dump)" --notes "GeoNames CC BY 4.0, (c) GeoNames" --files ort-db.sql
set -eu

REPO="Salzundpfeffer34/notfallblatt-motorsaege"
TAG="ort-db-sql"
DEST_DIR="${1:-.}"
DEST="$DEST_DIR/ort-db.sql"

cd "$DEST_DIR"
url=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/tags/$TAG" 2>/dev/null \
      | grep -m1 '"browser_download_url".*ort-db\.sql' | cut -d'"' -f4 || true)

if [ -n "$url" ] && curl -fsSL -o ort-db.sql.new "$url"; then
    mv ort-db.sql.new "$DEST"
    echo "ort-db.sql aktualisiert ($(wc -c < "$DEST") Bytes)"
else
    rm -f ort-db.sql.new
    echo "Release-Asset nicht erreichbar – bestehende ort-db.sql bleibt erhalten"
fi
