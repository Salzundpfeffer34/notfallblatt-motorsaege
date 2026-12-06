#!/usr/bin/env python3
"""
sync-ort-db-daily.py – ort-db.sql per GeoNames-Tagesdeltas inkrementell aktualisieren.

Quellen (täglich neu bei GeoNames): https://download.geonames.org/export/dump/
  modifications-<YYYY-MM-DD>.txt : alle gestern geänderten Einträge (volles 19-Felder-Format, tab-getrennt)
  deletes-<YYYY-MM-DD>.txt       : geonameId <tab> name <tab> comment
Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

Aufruf:
  python3 tools/sync-ort-db-daily.py --mod modifications-2026-12-05.txt --del deletes-2026-12-05.txt --out sync-2026-12-05.patch.sql

Patch einspielen:  mysql -u USER -p notfallblatt < sync-2026-12-05.patch.sql
  (Löschungen: DELETE nach geonameid; Änderungen: DELETE + INSERT mit allen 16 Spalten.
   norm/geohash werden wie in tools/upgrade-ort-db.py berechnet.)
"""
import argparse
import re
import sys
import unicodedata


def esc(s):
    return s.replace('\\', '\\\\').replace("'", "\\'")


def norm_sql(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'[^a-z0-9 ]+', ' ', s.lower())
    return re.sub(r'\s+', ' ', s).strip()[:140]


_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'


def geohash(lat, lon, prec=9):
    li, lo = [-90.0, 90.0], [-180.0, 180.0]
    h, bits, bit, even = [], 0, 0, True
    while len(h) < prec:
        if even:
            mid = (lo[0] + lo[1]) / 2
            if lon >= mid:
                bits = (bits << 1) | 1
                lo[0] = mid
            else:
                bits <<= 1
                lo[1] = mid
        else:
            mid = (li[0] + li[1]) / 2
            if lat >= mid:
                bits = (bits << 1) | 1
                li[0] = mid
            else:
                bits <<= 1
                li[1] = mid
        even = not even
        if bit == 4:
            h.append(_BASE32[bits])
            bits = 0
            bit = 0
        else:
            bit += 1
    return ''.join(h)


def sqlstr(s):
    s = (s or '').strip()
    return "'" + esc(s) + "'" if s else "''"


def sqlint(s):
    s = (s or '').strip()
    return s if s.lstrip('-').isdigit() else 'NULL'


def geoname_row(p):
    """19-Felder-Zeile (allCountries-Format) -> 16-Spalten-Tupel (name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, gh, lastmod)."""
    lat = float(p[4])
    lon = float(p[5])
    dem = sqlint(p[16]) if len(p) > 16 else 'NULL'
    return ("(" + sqlstr(p[1]) + ',' + sqlstr(norm_sql(p[1])) +
            f',{lat:.6f},{lon:.6f},' + sqlstr(p[8]) + ',' + dem + ',' + sqlint(p[14]) + ','
            + sqlstr(p[17] if len(p) > 17 else '') + ',' + sqlstr(p[10]) + ',' + sqlint(p[0]) + ','
            + sqlstr(p[7]) + ',' + sqlstr(p[11]) + ',' + sqlstr(p[3]) + ',NULL,'
            + "'" + geohash(lat, lon) + "','" + esc((p[18] if len(p) > 18 else '').strip()) + "')")


COLS = 'name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, gh, lastmod'


def main():
    ap = argparse.ArgumentParser(description='Tagesdelta-Patch (GeoNames modifications/deletes) erzeugen')
    ap.add_argument('--mod', help='modifications-<date>.txt')
    ap.add_argument('--del', dest='delfile', help='deletes-<date>.txt')
    ap.add_argument('--out', required=True)
    ap.add_argument('--batch', type=int, default=500)
    args = ap.parse_args()
    if not args.mod and not args.delfile:
        ap.error('mindestens --mod oder --del angeben')

    dels = []
    if args.delfile:
        with open(args.delfile, encoding='utf-8', errors='replace') as f:
            for line in f:
                p = line.split('\t')
                if p and p[0].strip().isdigit():
                    dels.append(p[0].strip())

    mods = []
    if args.mod:
        with open(args.mod, encoding='utf-8', errors='replace') as f:
            for line in f:
                p = line.rstrip('\n').split('\t')
                if len(p) >= 19 and p[0].strip().isdigit():
                    mods.append(p)

    with open(args.out, 'w', encoding='utf-8') as f:
        f.write('-- ort-db-Tagesdelta (GeoNames modifications/deletes)\n'
                '-- Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)\n'
                '-- Einspielen: mysql -u USER -p notfallblatt < ' + args.out.split('/')[-1] + '\n'
                '-- Erzeugt von tools/sync-ort-db-daily.py\n')
        for i in range(0, len(dels), 1000):
            f.write('DELETE FROM orte WHERE geonameid IN (' + ','.join(dels[i:i + 1000]) + ');\n')
        for p in mods:
            f.write('DELETE FROM orte WHERE geonameid = ' + p[0].strip() + ';\n')
        for i in range(0, len(mods), args.batch):
            vals = ','.join(geoname_row(p) for p in mods[i:i + args.batch])
            f.write(f'INSERT INTO orte ({COLS}) VALUES\n{vals};\n')

    print(f'Delta: {len(dels)} Löschungen, {len(mods)} Änderungen/Neu → {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
