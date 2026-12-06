#!/usr/bin/env python3
"""
build-orte-alt.py – Tabelle orte_alt (id, geonameid, name) aus GeoNames alternateNamesV2 aufbauen.

Einmalig ausführen (z. B. auf dem Server), damit tools/sync-ort-db-daily.py die alt-Spalte
der Ort-DB per --altmod/--altdel täglich neu aufbauen kann:

  python3 tools/build-orte-alt.py --altnames alternateNamesV2.zip --out orte-alt.sql
  mysql -u USER -p notfallblatt < orte-alt.sql

Quelle: https://download.geonames.org/export/dump/alternateNamesV2.zip
  (isolanguage 'link' und 'post' werden ausgelassen – wie im convenience-Feld 'alternatenames'
   der geoname-Tabelle; iata/icao bleiben enthalten, werden aber von fill-iata-altnames.py
   direkt als Spalte genutzt.)
Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

Hinweis: orte-alt.sql wird gross (mehrere hundert MB) – als Release-Asset auslagern oder
direkt auf dem Server erzeugen, nicht ins Git committen.
"""
import argparse
import sys
import zipfile

SKIP_ISO = ('link', 'post')


def read_altnames(path):
    if path.lower().endswith('.zip'):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.lower().endswith('.txt'))
            with z.open(name) as f:
                text = f.read().decode('utf-8', 'replace')
    else:
        with open(path, encoding='utf-8', errors='replace') as f:
            text = f.read()
    for line in text.splitlines():
        p = line.split('\t')
        if len(p) >= 4 and p[0].strip().isdigit() and p[1].strip().isdigit():
            iso = p[2].strip().lower()
            name = p[3].strip()
            if iso not in SKIP_ISO and name:
                yield p[0].strip(), p[1].strip(), name


def esc(s):
    return s.replace('\\', '\\\\').replace("'", "\\'")


def main():
    ap = argparse.ArgumentParser(description='orte_alt aus alternateNamesV2 erzeugen (einmalig)')
    ap.add_argument('--altnames', required=True, help='alternateNamesV2.zip oder .txt')
    ap.add_argument('--out', required=True, help='Ausgabe-SQL (orte-alt.sql)')
    ap.add_argument('--batch', type=int, default=500)
    args = ap.parse_args()

    n = 0
    with open(args.out, 'w', encoding='utf-8') as f:
        f.write('-- orte-alt.sql – Alternativnamen-Tabelle (aus GeoNames alternateNamesV2, ohne link/post)\n'
                '-- Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)\n'
                '-- Einmalig: mysql -u USER -p notfallblatt < orte-alt.sql\n'
                '-- DB-User braucht dafür INSERT/CREATE (Admin), danach nur noch SELECT: GRANT SELECT ON notfallblatt.orte_alt TO \'notfallblatt\'@\'localhost\';\n'
                'CREATE TABLE IF NOT EXISTS orte_alt (\n'
                '  id INT UNSIGNED PRIMARY KEY,\n'
                '  geonameid INT UNSIGNED NOT NULL,\n'
                '  name VARCHAR(400) NOT NULL,\n'
                '  KEY idx_oa_gid (geonameid)\n'
                ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n')
        buf = []
        for aid, gid, name in read_altnames(args.altnames):
            buf.append('(' + aid + ',' + gid + ",'" + esc(name) + "')")
            n += 1
            if len(buf) >= args.batch:
                f.write('INSERT INTO orte_alt (id, geonameid, name) VALUES\n' + ','.join(buf) + ';\n')
                buf = []
        if buf:
            f.write('INSERT INTO orte_alt (id, geonameid, name) VALUES\n' + ','.join(buf) + ';\n')
    print(f'orte-alt.sql: {n} Alternativnamen geschrieben → {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
