#!/usr/bin/env python3
"""upgrade-ort-db.py – Ort-DB mit dem offiziellen GeoNames-Dump (allCountries.txt)
auf volle Präzision (6 Dezimalstellen, ~0,1 m nominal) und Höhen (dem) heben.

Matching: zuerst über (Ländercode, normalisierter Name / ASCII-Name), bei
Mehrdeutigkeit derjenige Kandidat, der den gespeicherten (gerundeten)
Koordinaten am nächsten liegt; Fallback: reiner Koordinaten-Match (<= 0.002°).

Aufruf (auf einem Rechner mit Netz):
    curl -O https://download.geonames.org/export/dump/allCountries.txt
    python3 tools/upgrade-ort-db.py \
        --sql ort-db-10.sql --geonames allCountries.txt \
        --out-js js/ort-db.js --out-sql ort-db-11.sql

Lizenz: GeoNames CC BY 4.0 (Namensnennung beim Verteilen der Daten beachten).
"""
import argparse
import json
import re
import sys
import unicodedata


def norm(s: str) -> str:
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', '', s.lower())


def parse_sql_entries(path):
    """Liest ('name',lat,lon,'CC',dem)-Tupel aus einer ort-db-*.sql-Datei."""
    rx = re.compile(
        r"\('((?:[^'\\]|\\.)*)',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),"
        r"\s*'([A-Za-z]{2})'(?:,\s*(-?\d+))?\)")
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            for m in rx.finditer(line):
                name = m.group(1).replace("\\'", "'").replace('\\\\', '\\')
                out.append({
                    'name': name,
                    'lat': float(m.group(2)),
                    'lon': float(m.group(3)),
                    'cc': m.group(4).upper(),
                    'dem': int(m.group(5)) if m.group(5) is not None else None,
                })
    return out


def load_geonames(path):
    """allCountries.txt: nur Feature-Klasse P (Siedlungen). Index nach (cc, norm(name))."""
    by_name = {}
    by_cc = {}
    with open(path, encoding='utf-8') as f:
        for line in f:
            p = line.rstrip('\n').split('\t')
            if len(p) < 17 or p[6] != 'P':
                continue
            try:
                lat, lon = float(p[4]), float(p[5])
            except ValueError:
                continue
            dem = None
            if p[16].strip():
                try:
                    dem = int(p[16])
                except ValueError:
                    pass
            rec = {'name': p[1], 'lat': lat, 'lon': lon, 'dem': dem}
            cc = p[8].upper()
            for k in {norm(p[1]), norm(p[2])} - {''}:
                by_name.setdefault((cc, k), []).append(rec)
            by_cc.setdefault(cc, []).append(rec)
    return by_name, by_cc


def dist_deg(a, b, c, d):
    return (a - c) ** 2 + (b - d) ** 2


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sql', required=True)
    ap.add_argument('--geonames', required=True)
    ap.add_argument('--out-js', required=True)
    ap.add_argument('--out-sql', required=True)
    args = ap.parse_args()

    entries = parse_sql_entries(args.sql)
    by_name, by_cc = load_geonames(args.geonames)
    print(f'DB-Einträge: {len(entries)} | GeoNames P: {sum(len(v) for v in by_cc.values())}')

    matched = upgraded = dem_filled = 0
    out_entries = []
    for e in entries:
        best = None
        cands = by_name.get((e['cc'], norm(e['name'])), [])
        if not cands:
            for g in by_cc.get(e['cc'], []):
                if abs(g['lat'] - e['lat']) <= 0.002 and abs(g['lon'] - e['lon']) <= 0.002:
                    cands.append(g)
        if cands:
            best = min(cands, key=lambda g: dist_deg(e['lat'], e['lon'], g['lat'], g['lon']))
        if best is not None:
            matched += 1
            old_lat, old_lon = e['lat'], e['lon']
            e['lat'], e['lon'] = round(best['lat'], 6), round(best['lon'], 6)
            if best['dem'] is not None:
                if e['dem'] is None:
                    dem_filled += 1
                e['dem'] = best['dem']
            if abs(best['lat'] - old_lat) > 5e-7 or abs(best['lon'] - old_lon) > 5e-7:
                upgraded += 1
        out_entries.append(e)

    print(f'gematcht: {matched} ({100.0 * matched / max(1, len(entries)):.1f}%) | '
          f'Koordinaten präzisiert: {upgraded} | dem neu gefüllt: {dem_filled}')

    lines = ['|'.join([e['name'],
                       f"{e['lat']:.6f}", f"{e['lon']:.6f}",
                       e['cc'], str(e['dem']) if e['dem'] is not None else ''])
             for e in out_entries]
    header = (
        '/* Offline-Ortsdatenbank fuer Reverse-Geocoding ohne Netz (loadOrtDb in js/sonne-mond.js).\n'
        '   Format pro Zeile: Name|lat|lon|CC|dem (ISO2; lat/lon mit 6 Dezimalstellen, dem = Meereshoehe in m).\n'
        '   Wird NUR bei Bedarf geladen (offline / Nominatim nicht erreichbar).\n'
        f'   Generiert aus {args.sql} + GeoNames allCountries.txt (CC BY 4.0).\n'
        f'   {len(out_entries)} Eintraege. */\n')
    with open(args.out_js, 'w', encoding='utf-8') as f:
        f.write(header + 'var ORT_DB = ' + json.dumps('\n'.join(lines), ensure_ascii=False) + ';\n')

    def esc(s):
        return s.replace('\\', '\\\\').replace("'", "\\'")
    with open(args.out_sql, 'w', encoding='utf-8') as f:
        f.write('-- ort-db-11.sql – wie ort-db-10.sql, aber lat/lon mit 6 Dezimalstellen (GeoNames allCountries, CC BY 4.0)\n')
        f.write('CREATE DATABASE IF NOT EXISTS notfallblatt CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n')
        f.write('USE notfallblatt;\nDROP TABLE IF EXISTS orte;\n')
        f.write('CREATE TABLE orte (\n  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(120) NOT NULL,\n'
                '  lat DECIMAL(9,6) NOT NULL,\n  lon DECIMAL(10,6) NOT NULL,\n  cc CHAR(2) NOT NULL,\n'
                '  dem SMALLINT NULL,\n  KEY idx_cc (cc),\n  KEY idx_lat (lat),\n  KEY idx_lon (lon)\n'
                ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n')
        f.write(f'-- {len(out_entries)} Datensaetze:\n')
        B = 500
        for i in range(0, len(out_entries), B):
            vals = ','.join(
                "('" + esc(e['name']) + f"',{e['lat']:.6f},{e['lon']:.6f},'{e['cc']}',"
                + (str(e['dem']) if e['dem'] is not None else 'NULL') + ')'
                for e in out_entries[i:i + B])
            f.write(f'INSERT INTO orte (name, lat, lon, cc, dem) VALUES\n{vals};\n')
    print(f'geschrieben: {args.out_js}, {args.out_sql}')


if __name__ == '__main__':
    sys.exit(main())
