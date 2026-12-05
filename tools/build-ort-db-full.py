#!/usr/bin/env python3
"""build-ort-db-full.py – vereinigt ort-db.sql mit allCountries.txt zu einer grossen ort-db.sql.

Speicherschonend: Der GeoNames-Dump und die bestehende SQL-DB landen in einer
temporaeren SQLite-Datei auf Disk (Matching per Index), das Ergebnis wird
batchweise gestreamt. Damit sind auch Millionen Eintraege (Klassen S, H ...) moeglich.

Aufruf:
  python3 tools/build-ort-db-full.py --sql ort-db.sql --geonames allCountries.txt \
      --features P,S,H,PASS,PK --min-pop 1 --out ort-db-full.sql
"""
import argparse
import os
import re
import sqlite3
import sys
import unicodedata

_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz'


def norm(s: str) -> str:
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'[^a-z0-9 ]+', ' ', s.lower())
    return re.sub(r'\s+', ' ', s).strip()[:140]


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


def unesc(s: str) -> str:
    return s.replace("\\'", "'").replace('\\\\', '\\')


RX16 = re.compile(
    r"\('((?:[^'\\]|\\.)*)','(?:[^'\\]|\\.)*',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),"
    r"\s*'([A-Za-z]{2})',\s*(NULL|-?\d+),(?:\s*(?:NULL|\d+))?,\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*',"
    r"\s*(?:NULL|\d+)?,\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*',"
    r"\s*(NULL|[A-Z]{3}),\s*'[^']*',\s*(NULL|'[^']*')\)")

COLS = ('cc', 'norm', 'rlat', 'rlon', 'name', 'lat', 'lon', 'dem', 'pop', 'tz', 'admin1',
        'geonameid', 'feat', 'admin2', 'alt', 'iata', 'lastmod')


def iata_from_alts(feat, alts_raw):
    if feat != 'AIRP':
        return None
    for a in alts_raw.split(','):
        a = a.strip()
        if len(a) == 3 and a.isalpha() and a.isupper():
            return a
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sql', default='ort-db.sql')
    ap.add_argument('--geonames', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--features', default='P,S,H,PASS,PK')
    ap.add_argument('--min-pop', type=int, default=1)
    args = ap.parse_args()

    feats = {f.strip().upper() for f in args.features.split(',') if f.strip()}
    tmpdb = f'/tmp/ortdb-build-{os.getpid()}.db'
    if os.path.exists(tmpdb):
        os.remove(tmpdb)
    con = sqlite3.connect(tmpdb)
    con.execute('PRAGMA journal_mode=OFF')
    con.execute('PRAGMA synchronous=OFF')
    con.execute('PRAGMA cache_size=-200000')
    collist = ','.join(COLS)
    con.execute(f'CREATE TABLE gn({collist})')
    con.execute(f'CREATE TABLE cur({collist})')

    def row(cc, name, lat, lon, dem, pop, tz, admin1, gid, feat, admin2, alt, iata, lastmod):
        return (cc, norm(name), int(round(lat * 1000)), int(round(lon * 1000)), name,
                round(lat, 6), round(lon, 6), dem, pop, tz, admin1, gid, feat, admin2, alt, iata, lastmod)

    # 1) GeoNames-Dump streamen
    n = 0
    batch = []
    with open(args.geonames, encoding='utf-8') as f:
        for line in f:
            p = line.rstrip('\n').split('\t')
            if len(p) < 17:
                continue
            cls, code = p[6].upper(), p[7].upper()
            if cls not in feats and code not in feats:
                continue
            if cls == 'P':
                try:
                    if int(p[14] or 0) < args.min_pop:
                        continue
                except ValueError:
                    pass
            try:
                lat, lon = float(p[4]), float(p[5])
            except ValueError:
                continue
            dem = int(p[16]) if p[16].strip() else None
            pop = int(p[14]) if p[14].strip() else None
            alts = [a.strip() for a in p[3].split(',') if a.strip()][:3]
            batch.append(row(p[8].upper(), p[1], lat, lon, dem, pop,
                             p[17].strip() if len(p) > 17 else '', p[10].strip(),
                             p[0], code, p[11].strip() if len(p) > 11 else '',
                             ','.join(a[:40] for a in alts),
                             iata_from_alts(code, p[3]),
                             p[18].strip() if len(p) > 18 else ''))
            n += 1
            if len(batch) >= 20000:
                con.executemany(f'INSERT INTO gn VALUES ({",".join("?" * len(COLS))})', batch)
                batch = []
    if batch:
        con.executemany(f'INSERT INTO gn VALUES ({",".join("?" * len(COLS))})', batch)
    con.execute('CREATE INDEX idx_gn_name ON gn(cc, norm)')
    con.execute('CREATE INDEX idx_gn_grid ON gn(cc, rlat, rlon)')
    con.commit()
    print(f'GeoNames gefiltert: {n}')

    # 2) bestehende SQL-DB streamen
    m = 0
    batch = []
    with open(args.sql, encoding='utf-8') as f:
        content = f.read()  # Datei kann eine einzige Megazeile sein -> gesamter Content scannen
        for mt in RX16.finditer(content):
                name = unesc(mt.group(1))
                lat, lon = float(mt.group(2)), float(mt.group(3))
                cc = mt.group(4).upper()
                dem = int(mt.group(5)) if mt.group(5) != 'NULL' else None
                iata = mt.group(6) if mt.group(6) != 'NULL' else None
                batch.append(row(cc, name, lat, lon, dem, None, '', '', '', '', '', '', iata, None))
                m += 1
    if batch:
        con.executemany(f'INSERT INTO cur VALUES ({",".join("?" * len(COLS))})', batch)
    con.execute('CREATE INDEX idx_cur_name ON cur(cc, norm)')
    con.execute('CREATE INDEX idx_cur_grid ON cur(cc, rlat, rlon)')
    con.commit()
    print(f'bestehende DB: {m}')

    # 3) Matching: pro cur-Eintrag najchsten gn-Treffer (Name, sonst Koord-Gitter) -> Felder aktualisieren
    updated = 0
    # streamend aktualisieren
    upd_sql = ('UPDATE cur SET lat=?, lon=?, rlat=?, rlon=?, dem=COALESCE(?, dem), pop=COALESCE(?, pop), '
               'tz=COALESCE(NULLIF(?, ""), tz), admin1=COALESCE(NULLIF(?, ""), admin1), geonameid=COALESCE(NULLIF(?, ""), geonameid), '
               'feat=COALESCE(NULLIF(?, ""), feat), admin2=COALESCE(NULLIF(?, ""), admin2), alt=COALESCE(NULLIF(?, ""), alt), '
               'iata=COALESCE(?, iata), lastmod=COALESCE(NULLIF(?, ""), lastmod) WHERE rowid=?')
    batch = []
    for r in con.execute('SELECT rowid, cc, norm, rlat, rlon, name, lat, lon FROM cur'):
        rid, cc, nm, rlat, rlon, name, lat, lon = r
        cands = con.execute('SELECT lat, lon, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, lastmod '
                            'FROM gn WHERE cc=? AND norm=?', (cc, nm)).fetchall()
        if not cands:
            cands = con.execute('SELECT lat, lon, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, lastmod '
                                'FROM gn WHERE cc=? AND rlat BETWEEN ? AND ? AND rlon BETWEEN ? AND ?',
                                (cc, rlat - 3, rlat + 3, rlon - 3, rlon + 3)).fetchall()
            cands = [c for c in cands if abs(c[0] - lat) <= 0.002 and abs(c[1] - lon) <= 0.002]
        if not cands:
            continue
        best = min(cands, key=lambda c: (c[0] - lat) ** 2 + (c[1] - lon) ** 2)
        blat, blon = round(best[0], 6), round(best[1], 6)
        batch.append((blat, blon, int(round(blat * 1000)), int(round(blon * 1000)),
                      best[2], best[3], best[4] or '', best[5] or '', best[6] or '', best[7] or '',
                      best[8] or '', best[9] or '', best[10], best[11] or '', rid))
        updated += 1
        if len(batch) >= 20000:
            con.executemany(upd_sql, batch)
            batch = []
    if batch:
        con.executemany(upd_sql, batch)
    con.commit()
    print(f'gematcht/aktualisiert: {updated}')

    # 4) neue gn-Eintraege anhaengen (Name nicht in cur UND nicht nah an cur-Gitter)
    con.execute('CREATE TEMP TABLE curgrid AS SELECT DISTINCT cc, rlat, rlon FROM cur')
    con.execute('CREATE INDEX idx_cg ON curgrid(cc, rlat, rlon)')
    con.execute('CREATE TABLE new AS SELECT g.* FROM gn g '
                'WHERE NOT EXISTS (SELECT 1 FROM cur c WHERE c.cc = g.cc AND c.norm = g.norm) '
                'AND NOT EXISTS (SELECT 1 FROM curgrid g2 WHERE g2.cc = g.cc '
                'AND g2.rlat BETWEEN g.rlat - 3 AND g.rlat + 3 AND g2.rlon BETWEEN g.rlon - 3 AND g.rlon + 3)')
    con.commit()
    added = con.execute('SELECT COUNT(*) FROM new').fetchone()[0]
    total = m + added
    print(f'neu: {added} | gesamt: {total}')

    # 5) Ergebnis streamen
    def esc(s):
        return str(s).replace('\\', '\\\\').replace("'", "\\'")

    with open(args.out, 'w', encoding='utf-8') as f:
        f.write('-- ort-db.sql – Schema + Daten fuer die MySQL-Ortsdatenbank (Endpunkt ort-db.php).\n')
        f.write('-- Import:  mysql -u USER -p DATENBANK < ort-db.sql   (phpMyAdmin; evtl. max_allowed_packet erhoehen)\n')
        f.write('-- DB-User nur mit SELECT-Recht auf diese Tabelle anlegen (Least Privilege):\n')
        f.write("--   CREATE USER 'notfallblatt'@'localhost' IDENTIFIED BY '<passwort>';\n")
        f.write("--   GRANT SELECT ON notfallblatt.orte TO 'notfallblatt'@'localhost';\n")
        f.write('-- Gebaut aus ort-db.sql + GeoNames allCountries.txt (Features: %s, min-pop %d);\n' % (args.features, args.min_pop))
        f.write('-- Lizenz: GeoNames - Namensnennung: (c) GeoNames, https://www.geonames.org - Lizenz CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); Natural Earth public domain.\n')
        f.write('CREATE DATABASE IF NOT EXISTS notfallblatt CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n')
        f.write('USE notfallblatt;\nDROP TABLE IF EXISTS orte;\n')
        f.write('CREATE TABLE orte (\n  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(120) NOT NULL,\n'
                '  norm VARCHAR(140) NULL,\n'
                '  lat DECIMAL(9,6) NOT NULL,\n  lon DECIMAL(10,6) NOT NULL,\n  cc CHAR(2) NOT NULL,\n'
                '  dem SMALLINT NULL,\n  pop INT UNSIGNED NULL,\n  tz VARCHAR(64) NULL,\n  admin1 VARCHAR(20) NULL,\n'
                '  geonameid INT UNSIGNED NULL,\n  feat VARCHAR(6) NULL,\n  admin2 VARCHAR(20) NULL,\n  alt VARCHAR(255) NULL,\n'
                '  iata CHAR(3) NULL,\n  gh CHAR(9) NULL,\n  lastmod DATE NULL,\n'
                '  KEY idx_cc (cc),\n  KEY idx_norm (norm),\n  KEY idx_gh (gh),\n  KEY idx_lat (lat),\n  KEY idx_lon (lon),\n  KEY idx_iata (iata)\n'
                ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n')
        f.write(f'-- {total} Datensaetze:\n')
        cols_sql = 'name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, gh, lastmod'
        B = 500
        cur_out = con.execute(f'SELECT {collist} FROM cur UNION ALL SELECT {collist} FROM new')
        buf = []
        for r in cur_out:
            (cc, nm, rlat, rlon, name, lat, lon, dem, pop, tz, admin1, gid, feat, admin2, alt, iata, lastmod) = r
            buf.append("('" + esc(name) + "','" + esc(nm) + f"',{lat:.6f},{lon:.6f},'{cc}',"
                       + (str(dem) if dem is not None else 'NULL') + ','
                       + (str(pop) if pop is not None else 'NULL') + ','
                       + "'" + esc(tz or '') + "'," + "'" + esc(admin1 or '') + "',"
                       + (str(gid) if gid else 'NULL') + ","
                       + "'" + esc(feat or '') + "'," + "'" + esc(admin2 or '') + "'," + "'" + esc(alt or '') + "',"
                       + (("'" + esc(iata) + "'") if iata else 'NULL') + ","
                       + "'" + geohash(lat, lon) + "',"
                       + (("'" + esc(lastmod) + "'") if lastmod else 'NULL') + ')')
            if len(buf) >= B:
                f.write(f'INSERT INTO orte ({cols_sql}) VALUES\n' + ','.join(buf) + ';\n')
                buf = []
        if buf:
            f.write(f'INSERT INTO orte ({cols_sql}) VALUES\n' + ','.join(buf) + ';\n')
    con.close()
    os.remove(tmpdb)
    print(f'geschrieben: {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
