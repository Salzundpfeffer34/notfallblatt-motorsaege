#!/bin/sh
# fetch-ort-db-asset.sh – Volldump ort-db.sql als GitHub-Release-Asset ziehen (Backup/Neuinstallation).
# Asset: Release-Tag "ort-db-sql", Asset-Name "ort-db.sql" (~863 MB, >100 MB Git-Limit -> Asset).
# Aufruf (Server, z. B. per Plesk-Cron):
#   sh tools/fetch-ort-db-asset.sh [Zielpfad]
# Default-Ziel: ./ort-db.sql (atomar via .tmp + mv; alte Datei bleibt bei Fehler erhalten).
set -e
REPO="Salzundpfeffer34/notfallblatt-motorsaege"
TAG="ort-db-sql"
ASSET="ort-db.sql"
DEST="${1:-ort-db.sql}"
URL="https://github.com/${REPO}/releases/download/${TAG}/${ASSET}"
echo "lade ${URL} ..."
curl -fL --retry 3 -o "${DEST}.tmp" "${URL}"
mv "${DEST}.tmp" "${DEST}"
echo "OK: ${DEST} ($(wc -c < "${DEST}") Bytes)"
