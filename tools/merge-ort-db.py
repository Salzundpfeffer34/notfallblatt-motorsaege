#!/usr/bin/env python3
"""merge-ort-db.py – harmonisiert die Ort-DB-SQL-Dateien zu EINER Datei (ort-db.sql).

Basis ist die Datei mit den meisten Eintraegen (ort-db.sql, 446583 Eintraege,
4-Feld-Format name|lat|lon|cc); Eintraege aus der zweiten Datei (ort-db-10.sql,
8-Feld-Format mit norm/dem/gh/lastmod, 6 Dezimalstellen) werden dazugemerged:
  - Dubletten-Schluessel: cc + norm(name) + lat/lon auf 3 Dezimalstellen gerundet.
  - Bei Treffer: Name der Basis bleibt erhalten, lat/lon werden auf die genaueren
    6 Dezimalstellen gehoben, dem/gh/lastmod werden uebernommen.
  - Eintraege nur aus der zweiten Datei werden angehängt (inkl. Alternativnamen
    ueber eigene Namen – die bleiben als eigene Zeilen erhalten).
  - norm/gh werden fuer alle Eintraege berechnet, wenn sie fehlen.

Aufruf:  python3 tools/merge-ort-db.py            (Default: --base ort-db.sql --extra ort-db-10.sql --out ort-db.sql)
         python3 tools/merge-ort-db.py --out ort-db-merged.sql
"""
import argparse
import os
import re
import sys
import unicodedata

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


def norm_sql(s: str) -> str:
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'[^a-z0-9 ]+', ' ', s.lower())
    return re.sub(r'\s+', ' ', s).strip()[:140]


def unesc(s: str) -> str:
    return s.replace("\\'", "'").replace('\\\\', '\\')


RX_BASE = re.compile(
    r"\('((?:[^'\\]|\\.)*)',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),\s*'([A-Za-z]{2})'\)")
RX_EXTRA = re.compile(
    r"\('((?:[^'\\]|\\.)*)','((?:[^'\\]|\\.)*)',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),"
    r"\s*'([A-Za-z]{2})',\s*(NULL|-?\d+),\s*'((?:[^'\\]|\\.)*)',\s*(NULL|'[^']*')\)")


def parse_base(path):
    """4-Feld-Zeilen: ('name',lat,lon,'CC') -> Eintraege ohne norm/dem/gh."""
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            for m in RX_BASE.finditer(line):
                out.append({
                    'name': unesc(m.group(1)),
                    'lat': float(m.group(2)),
                    'lon': float(m.group(3)),
                    'cc': m.group(4).upper(),
                    'dem': None, 'gh': None, 'lastmod': None,
                })
    return out


def parse_extra(path):
    """8-Feld-Zeilen: ('name','norm',lat,lon,'cc',dem,'gh',lastmod)."""
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            for m in RX_EXTRA.finditer(line):
                out.append({
                    'name': unesc(m.group(1)),
                    'norm': unesc(m.group(2)),
                    'lat': float(m.group(3)),
                    'lon': float(m.group(4)),
                    'cc': m.group(5).upper(),
                    'dem': int(m.group(6)) if m.group(6) != 'NULL' else None,
                    'gh': unesc(m.group(7)) or None,
                    'lastmod': m.group(8)[1:-1] if m.group(8) != 'NULL' else None,
                })
    return out


def key_of(e):
    return (e['cc'], norm_sql(e['name']), round(e['lat'], 3), round(e['lon'], 3))


def esc(s: str) -> str:
    return s.replace('\\', '\\\\').replace("'", "\\'")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='ort-db.sql')
    ap.add_argument('--extra', default='ort-db-10.sql')
    ap.add_argument('--out', default='ort-db.sql')
    args = ap.parse_args()

    base = parse_base(args.base)
    base_count = len(base)
    extra = parse_extra(args.extra) if os.path.exists(args.extra) else []
    index = {key_of(e): i for i, e in enumerate(base)}
    added = 0
    upgraded = 0
    for e in extra:
        k = key_of(e)
        if k in index:
            b = base[index[k]]
            b['lat'], b['lon'] = e['lat'], e['lon']
            if e['dem'] is not None:
                b['dem'] = e['dem']
            if e['gh']:
                b['gh'] = e['gh']
            if e['lastmod']:
                b['lastmod'] = e['lastmod']
            upgraded += 1
        else:
            base.append(e)
            index[k] = len(base) - 1
            added += 1

    for e in base:
        if not e.get('norm'):
            e['norm'] = norm_sql(e['name'])
        if not e.get('gh'):
            e['gh'] = geohash(e['lat'], e['lon'])

    tmp = args.out + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write('-- ort-db.sql – Schema + Daten fuer die MySQL-Ortsdatenbank (Endpunkt ort-db.php).\n')
        f.write('-- Import:  mysql -u USER -p DATENBANK < ort-db.sql   (phpMyAdmin; evtl. max_allowed_packet erhoehen)\n')
        f.write('-- DB-User nur mit SELECT-Recht auf diese Tabelle anlegen (Least Privilege):\n')
        f.write("--   CREATE USER 'notfallblatt'@'localhost' IDENTIFIED BY '<passwort>';\n")
        f.write("--   GRANT SELECT ON notfallblatt.orte TO 'notfallblatt'@'localhost';\n")
        f.write('-- Harmonisiert aus ort-db.sql (446583 Eintraege, Basis) + ort-db-10.sql (445123 Eintraege):\n')
        f.write('--   Dubletten-Abgleich ueber cc + norm(name) + lat/lon (3 Dezimalstellen); bei Treffer bleiben\n')
        f.write('--   die Basis-Namen erhalten, lat/lon werden auf 6 Dezimalstellen gehoben, dem/gh/lastmod uebernommen.\n')
        f.write('--   GeoNames allCountries (Feature-Klasse P) + kuratierte Orte; lat/lon DECIMAL(9,6)/(10,6) mit 6 Dezimalstellen.\n')
        f.write('-- Spalten: dem = Meereshoehe in m (NULL = unbekannt), norm = Name kleingeschrieben/akzentfrei (idx_norm),\n')
        f.write('--   gh = Geohash(9) der Koordinate (idx_gh), lastmod = Aenderungsdatum (NULL bis Volldump-Abgleich),\n')
        f.write('--   iata = IATA-Flughafencode (CHAR(3), z. B. ZRH; NULL wenn kein Flughafen/unbekannt; idx_iata).\n')
        f.write('-- Lizenz: GeoNames - Namensnennung: (c) GeoNames, https://www.geonames.org - Lizenz CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); Natural Earth public domain.\n')
        f.write('CREATE DATABASE IF NOT EXISTS notfallblatt CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n')
        f.write('USE notfallblatt;\nDROP TABLE IF EXISTS orte;\n')
        f.write('CREATE TABLE orte (\n  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(120) NOT NULL,\n'
                '  norm VARCHAR(140) NULL,\n'
                '  lat DECIMAL(9,6) NOT NULL,\n  lon DECIMAL(10,6) NOT NULL,\n  cc CHAR(2) NOT NULL,\n'
                '  dem SMALLINT NULL,\n  gh CHAR(9) NULL,\n  lastmod DATE NULL,\n  iata CHAR(3) NULL,\n'
                '  KEY idx_cc (cc),\n  KEY idx_norm (norm),\n  KEY idx_gh (gh),\n  KEY idx_lat (lat),\n  KEY idx_lon (lon),\n  KEY idx_iata (iata)\n'
                ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci;\n')
        f.write(f'-- {len(base)} Datensaetze:\n')
        B = 500
        for i in range(0, len(base), B):
            vals = ','.join(
                "('" + esc(e['name']) + "','" + esc(e.get('norm') or norm_sql(e['name'])) +
                f"',{e['lat']:.6f},{e['lon']:.6f},'{e['cc']}',"
                + (str(e['dem']) if e.get('dem') is not None else 'NULL') + ','
                + "'" + esc(e.get('gh') or geohash(e['lat'], e['lon'])) + "',"
                + (("'" + esc(e['lastmod']) + "'") if e.get('lastmod') else 'NULL') + ','
                + (("'" + esc(e['iata']) + "'") if e.get('iata') else 'NULL') + ')'
                for e in base[i:i + B])
            f.write(f'INSERT INTO orte (name, norm, lat, lon, cc, dem, gh, lastmod, iata) VALUES\n{vals};\n')
    os.replace(tmp, args.out)
    print(f'basis={base_count} extra={len(extra)} merged={len(base)} '
          f'(davon {upgraded} Dubletten aktualisiert, {added} neu) -> {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
