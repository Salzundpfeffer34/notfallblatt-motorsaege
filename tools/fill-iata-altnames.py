#!/usr/bin/env python3
"""
fill-iata-altnames.py – iata-Spalte der Ort-DB direkt aus GeoNames alternateNamesV2 füllen.

Quelle: https://download.geonames.org/export/dump/alternateNamesV2.zip
  (Spalte isolanguage = 'iata' bzw. 'icao'; wir nehmen nur 'iata', 3 Grossbuchstaben).
Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

Aufruf:
  python3 tools/fill-iata-altnames.py --altnames alternateNamesV2.zip --out iata.patch.sql
  python3 tools/fill-iata-altnames.py --altnames alternateNamesV2.txt --out iata.patch.sql [--batch 1000]

Patch einspielen:  mysql -u USER -p notfallblatt < iata.patch.sql
  (schreibt nur leere iata-Zellen: ... AND (iata IS NULL OR iata = ''))
"""
import argparse
import re
import sys
import zipfile

IATA_RE = re.compile(r'^[A-Z]{3}$')


def read_altnames(path):
    if path.lower().endswith('.zip'):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.lower().endswith('.txt'))
            with z.open(name) as f:
                text = f.read().decode('utf-8', 'replace')
    else:
        with open(path, encoding='utf-8', errors='replace') as f:
            text = f.read()
    gid2iata = {}
    skipped = 0
    for line in text.splitlines():
        p = line.split('\t')
        if len(p) < 4:
            continue
        gid, iso, code = p[1].strip(), p[2].strip().lower(), p[3].strip().upper()
        if iso == 'iata' and IATA_RE.match(code) and gid.isdigit():
            gid2iata.setdefault(gid, code)
        else:
            skipped += 1
    return gid2iata, skipped


def main():
    ap = argparse.ArgumentParser(description='iata-Patch aus GeoNames alternateNamesV2 erzeugen')
    ap.add_argument('--altnames', required=True, help='alternateNamesV2.zip oder .txt')
    ap.add_argument('--out', required=True, help='Ausgabe-Patch-SQL')
    ap.add_argument('--batch', type=int, default=1000)
    args = ap.parse_args()

    gid2iata, skipped = read_altnames(args.altnames)
    print(f'alternateNamesV2: {len(gid2iata)} IATA-Codes (geonameid -> iata), {skipped} Zeilen übersprungen')

    with open(args.out, 'w', encoding='utf-8') as f:
        f.write('-- iata.patch.sql – iata-Spalte aus GeoNames alternateNamesV2 (isolanguage=iata)\n'
                '-- Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)\n'
                '-- Einspielen: mysql -u USER -p notfallblatt < iata.patch.sql\n'
                '-- Erzeugt von tools/fill-iata-altnames.py\n')
        items = sorted(gid2iata.items(), key=lambda kv: int(kv[0]))
        for i in range(0, len(items), args.batch):
            chunk = items[i:i + args.batch]
            f.write('UPDATE orte SET iata = CASE geonameid '
                    + ' '.join(f"WHEN {gid} THEN '{code}'" for gid, code in chunk)
                    + ' ELSE iata END WHERE geonameid IN ('
                    + ','.join(gid for gid, _ in chunk) + ") AND (iata IS NULL OR iata = '');\n")
    print(f'Patch geschrieben: {args.out} ({len(items)} Updates in {(len(items) + args.batch - 1) // args.batch} Batches)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
