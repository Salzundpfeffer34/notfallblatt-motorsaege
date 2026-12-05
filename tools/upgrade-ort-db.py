#!/usr/bin/env python3
"""upgrade-ort-db.py – Ort-DB mit dem offiziellen GeoNames-Dump (allCountries.txt)
erweitern: volle Präzision (6 Dezimalstellen), Höhen (dem) und zusätzliche
Feature-Klassen (z. B. FRST Wald, PEAK Gipfel, PASS Pass – fürs Forst-Thema).

Matching: zuerst über (Ländercode, normalisierter Name / ASCII-Name), bei
Mehrdeutigkeit derjenige Kandidat, der den gespeicherten (gerundeten)
Koordinaten am nächsten liegt; Fallback: reiner Koordinaten-Match (<= 0.002°).
Bestehende (kuratierte) Einträge bleiben erhalten und gewinnen an Präzision;
neue GeoNames-Einträge der gewählten Feature-Klassen werden angehängt.

Aufruf (auf einem Rechner mit Netz):
    curl -O https://download.geonames.org/export/dump/allCountries.txt
    # nur bisherige Siedlungen (P), Präzision + dem:
    python3 tools/upgrade-ort-db.py --sql ort-db.sql --geonames allCountries.txt \
        --out-js js/ort-db.js --out-sql ort-db.sql
    # erweitert um Wald/Gipfel/Pass:
    python3 tools/upgrade-ort-db.py --sql ort-db.sql --geonames allCountries.txt \
        --features P,FRST,PEAK,PASS --out-js js/ort-db.js --out-sql ort-db.sql

Lizenz: GeoNames - Namensnennung: (c) GeoNames, https://www.geonames.org - Lizenz CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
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


def parse_sql_entries(path):
    """Liest Eintraege aus ort-db.sql – aktuelles 9-Felder-Format
    aktuelles 16-Felder-Format (name,norm,lat,lon,cc,dem,pop,tz,admin1,geonameid,
    feat,admin2,alt,iata,gh,lastmod), 9-Felder-Format (...,gh,lastmod,iata) und
    aeltestes ('name',lat,lon,'CC'[,dem]). iata bleibt erhalten."""
    rx16 = re.compile(
        r"\('((?:[^'\\]|\\.)*)','(?:[^'\\]|\\.)*',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),"
        r"\s*'([A-Za-z]{2})',\s*(NULL|-?\d+),(?:\s*(?:NULL|\d+))?,\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*',"
        r"\s*(?:NULL|\d+)?,\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*',\s*'(?:[^'\\]|\\.)*',"
        r"\s*(NULL|[A-Z]{3}),\s*'[^']*',\s*(NULL|'[^']*')\)")
    rx9 = re.compile(
        r"\('((?:[^'\\]|\\.)*)','(?:[^'\\]|\\.)*',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),"
        r"\s*'([A-Za-z]{2})',\s*(NULL|-?\d+),\s*'[^']*',\s*(NULL|'[^']*'),\s*(NULL|[A-Z]{3})\)")
    rx4 = re.compile(
        r"\('((?:[^'\\]|\\.)*)',\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?),"
        r"\s*'([A-Za-z]{2})'(?:,\s*(-?\d+))?\)")
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            m16s = list(rx16.finditer(line))
            if m16s:
                for m in m16s:
                    out.append({
                        'name': m.group(1).replace("\\'", "'").replace('\\\\', '\\'),
                        'lat': float(m.group(2)),
                        'lon': float(m.group(3)),
                        'cc': m.group(4).upper(),
                        'dem': int(m.group(5)) if m.group(5) != 'NULL' else None,
                        'iata': m.group(6) if m.group(6) != 'NULL' else None,
                    })
                continue
            m9s = list(rx9.finditer(line))
            if m9s:
                for m in m9s:
                    out.append({
                        'name': m.group(1).replace("\\'", "'").replace('\\\\', '\\'),
                        'lat': float(m.group(2)),
                        'lon': float(m.group(3)),
                        'cc': m.group(4).upper(),
                        'dem': int(m.group(5)) if m.group(5) != 'NULL' else None,
                        'iata': m.group(7) if m.group(7) != 'NULL' else None,
                    })
            else:
                for m in rx4.finditer(line):
                    out.append({
                        'name': m.group(1).replace("\\'", "'").replace('\\\\', '\\'),
                        'lat': float(m.group(2)),
                        'lon': float(m.group(3)),
                        'cc': m.group(4).upper(),
                        'dem': int(m.group(5)) if m.group(5) is not None else None,
                        'iata': None,
                    })
    return out


def load_geonames(path, features, min_pop):
    """allCountries.txt: nur gewünschte Feature-Codes (p[7]); bei Klasse P zusätzlich min. Population.
    Index nach (cc, norm(name)) sowie nach cc für den Koordinaten-Fallback."""
    feats = {f.strip().upper() for f in features.split(',') if f.strip()}
    by_name = {}
    by_cc = {}
    per_feat = {}
    with open(path, encoding='utf-8') as f:
        for line in f:
            p = line.rstrip('\n').split('\t')
            if len(p) < 17 or (p[6].upper() not in feats and p[7].upper() not in feats):
                continue
            if p[6] == 'P':
                try:
                    if int(p[14] or 0) < min_pop:
                        continue
                except ValueError:
                    pass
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
            pop = None
            if p[14].strip():
                try:
                    pop = int(p[14])
                except ValueError:
                    pass
            alts = [a.strip() for a in p[3].split(',') if a.strip()][:3]
            alt = ','.join(a[:40] for a in alts)
            # IATA-Code (3 Grossbuchstaben) aus ALLEN Alternativnamen von AIRP-Eintraegen
            iata = None
            if p[7].upper() == 'AIRP':
                for a in p[3].split(','):
                    a = a.strip()
                    if len(a) == 3 and a.isalpha() and a.isupper():
                        iata = a
                        break

            rec = {'name': p[1], 'lat': lat, 'lon': lon, 'dem': dem, 'feat': p[7].upper(), 'iata': iata,
                   'pop': pop, 'tz': p[17].strip() if len(p) > 17 else '', 'admin1': p[10].strip(),
                   'geonameid': p[0], 'admin2': p[11].strip() if len(p) > 11 else '', 'alt': alt,
                   'lastmod': p[18].strip() if len(p) > 18 else ''}
            cc = p[8].upper()
            for k in {norm(p[1]), norm(p[2])} - {''}:
                by_name.setdefault((cc, k), []).append(rec)
            by_cc.setdefault(cc, []).append(rec)
            per_feat[rec['feat']] = per_feat.get(rec['feat'], 0) + 1
    return by_name, by_cc, per_feat


def dist_deg(a, b, c, d):
    return (a - c) ** 2 + (b - d) ** 2


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sql', required=True)
    ap.add_argument('--geonames', required=True)
    ap.add_argument('--out-js', required=True)
    ap.add_argument('--out-sql', required=True)
    ap.add_argument('--features', default='P',
                    help='GeoNames-Feature-Codes, kommasepariert (Default: P = Siedlungen; z. B. P,FRST,PEAK,PASS)')
    ap.add_argument('--min-pop', type=int, default=10,
                    help='min. Einwohner für Feature-Klasse P (Default: 10)')
    args = ap.parse_args()

    entries = parse_sql_entries(args.sql)
    by_name, by_cc, per_feat = load_geonames(args.geonames, args.features, args.min_pop)
    print(f'DB-Einträge: {len(entries)} | GeoNames-Treffer pro Feature: {per_feat}')

    # Gitter-Index (cc, lat/lon gerundet auf 3 Dez.) fuer den Koordinaten-Fallback (O(1) statt linear)
    by_grid = {}
    for cc, recs in by_cc.items():
        for g in recs:
            by_grid.setdefault((cc, round(g['lat'], 3), round(g['lon'], 3)), []).append(g)

    def near_cands(cc, lat, lon):
        out = []
        for dlat in (-0.003, 0.0, 0.003):
            for dlon in (-0.003, 0.0, 0.003):
                out.extend(by_grid.get((cc, round(lat + dlat, 3), round(lon + dlon, 3)), []))
        return [g for g in out if abs(g['lat'] - lat) <= 0.002 and abs(g['lon'] - lon) <= 0.002]

    matched = upgraded = dem_filled = 0
    out_entries = []
    for e in entries:
        best = None
        cands = by_name.get((e['cc'], norm(e['name'])), [])
        if not cands:
            cands = near_cands(e['cc'], e['lat'], e['lon'])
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
            e['pop'] = best.get('pop')
            e['tz'] = best.get('tz', '')
            e['admin1'] = best.get('admin1', '')
            e['geonameid'] = best.get('geonameid', '')
            e['feat'] = best.get('feat', '')
            e['admin2'] = best.get('admin2', '')
            e['alt'] = best.get('alt', '')
            e['lastmod'] = best.get('lastmod', '')
            if not e.get('iata') and best.get('iata'):
                e['iata'] = best['iata']
            if abs(best['lat'] - old_lat) > 5e-7 or abs(best['lon'] - old_lon) > 5e-7:
                upgraded += 1
        out_entries.append(e)

    print(f'gematcht: {matched} ({100.0 * matched / max(1, len(entries)):.1f}%) | '
          f'Koordinaten präzisiert: {upgraded} | dem neu gefüllt: {dem_filled}')

    # neue GeoNames-Einträge anhängen, die in der DB noch fehlen
    existing_keys = {(e['cc'], norm(e['name'])) for e in entries}
    existing_grid = {(e['cc'], round(e['lat'], 3), round(e['lon'], 3)) for e in entries}
    added = 0
    added_feat = {}
    for cc, recs in by_cc.items():
        for g in recs:
            if (cc, norm(g['name'])) in existing_keys:
                continue
            near = any((cc, round(g['lat'] + dlat, 3), round(g['lon'] + dlon, 3)) in existing_grid
                       for dlat in (-0.003, 0.0, 0.003) for dlon in (-0.003, 0.0, 0.003))
            if near:
                continue
            existing_keys.add((cc, norm(g['name'])))
            existing_grid.add((cc, round(g['lat'], 3), round(g['lon'], 3)))
            entries.append({'name': g['name'], 'lat': round(g['lat'], 6), 'lon': round(g['lon'], 6),
                            'cc': cc, 'dem': g['dem'], 'pop': g.get('pop'), 'tz': g.get('tz', ''),
                            'admin1': g.get('admin1', ''), 'geonameid': g.get('geonameid', ''),
                            'feat': g.get('feat', ''), 'admin2': g.get('admin2', ''), 'alt': g.get('alt', ''),
                            'lastmod': g.get('lastmod', ''), 'iata': g.get('iata')})
            added += 1
            added_feat[g['feat']] = added_feat.get(g['feat'], 0) + 1
    print(f'neu angehängt: {added} {added_feat} | gesamt: {len(entries)}')
    out_entries = entries

    def clean(s):
        return str(s if s is not None else '').replace('|', ' ').replace('\n', ' ').replace('\r', ' ')
    def extra(e):
        pop = str(e['pop']) if e.get('pop') is not None else ''
        tz = clean(e.get('tz', ''))
        admin1 = clean(e.get('admin1', ''))
        geonameid = clean(e.get('geonameid', ''))
        feat = clean(e.get('feat', ''))
        admin2 = clean(e.get('admin2', ''))
        alt = clean(e.get('alt', ''))
        return '|'.join([pop, tz, admin1, geonameid, feat, admin2, alt])
    lines = [] if args.out_js == '-' else ['|'.join([e['name'],
                       f"{e['lat']:.6f}", f"{e['lon']:.6f}",
                       e['cc'], str(e['dem']) if e['dem'] is not None else '', extra(e)])
             for e in out_entries] if args.out_js != '-' else []
    header = (
        '/* Offline-Ortsdatenbank fuer Reverse-Geocoding ohne Netz (loadOrtDb in js/sonne-mond.js).\n'
        '   Format pro Zeile: Name|lat|lon|CC|dem|pop|tz|admin1|geonameid|feat|admin2|alt (ISO2; lat/lon 6 Dezimalstellen,\n'
        '   dem = Meereshoehe in m, pop = Einwohner, tz = Zeitzone, admin1/admin2 = Verwaltungseinheiten,\n'
        '   geonameid = stabiler GeoNames-Schluessel, feat = Feature-Code (PPL/FRST/PEAK ...), alt = Alternativnamen;\n'
        '   Felder leer, wenn unbekannt).\n'
        '   Wird NUR bei Bedarf geladen (offline / Nominatim nicht erreichbar).\n'
        f'   Generiert aus {args.sql} + GeoNames allCountries.txt (CC BY 4.0).\n'
        f'   {len(out_entries)} Eintraege. */\n')
    if args.out_js != '-':
        with open(args.out_js, 'w', encoding='utf-8') as f:
            f.write(header + 'var ORT_DB = ' + json.dumps('\n'.join(lines), ensure_ascii=False) + ';\n')

    def esc(s):
        return s.replace('\\', '\\\\').replace("'", "\\'")
    with open(args.out_sql, 'w', encoding='utf-8') as f:
        f.write('-- ort-db.sql – Schema + Daten fuer die MySQL-Ortsdatenbank (Endpunkt ort-db.php).\\n')
        f.write('-- Import:  mysql -u USER -p DATENBANK < ort-db.sql   (phpMyAdmin; evtl. max_allowed_packet erhoehen)\\n')
        f.write('-- DB-User nur mit SELECT-Recht auf diese Tabelle anlegen (Least Privilege):\\n')
        f.write("--   CREATE USER 'notfallblatt'@'localhost' IDENTIFIED BY '<passwort>';\\n")
        f.write("--   GRANT SELECT ON notfallblatt.orte TO 'notfallblatt'@'localhost';\\n")
        f.write('-- Koordinaten abgeglichen mit GeoNames allCountries.txt und auf 6 Dezimalstellen gerundet;\\n')
        f.write('-- Lizenz: GeoNames - Namensnennung: (c) GeoNames, https://www.geonames.org - Lizenz CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); Natural Earth public domain.\\n')
        f.write('CREATE DATABASE IF NOT EXISTS notfallblatt CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n')
        f.write('USE notfallblatt;\nDROP TABLE IF EXISTS orte;\n')
        f.write('CREATE TABLE orte (\n  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(120) NOT NULL,\n'
                '  norm VARCHAR(140) NULL,\n'
                '  lat DECIMAL(9,6) NOT NULL,\n  lon DECIMAL(10,6) NOT NULL,\n  cc CHAR(2) NOT NULL,\n'
                '  dem SMALLINT NULL,\n  pop INT UNSIGNED NULL,\n  tz VARCHAR(64) NULL,\n  admin1 VARCHAR(20) NULL,\n'
                '  geonameid INT UNSIGNED NULL,\\n  feat VARCHAR(6) NULL,\\n  admin2 VARCHAR(20) NULL,\\n  alt VARCHAR(255) NULL,\\n  iata CHAR(3) NULL,\\n'
                '  gh CHAR(9) NULL,\n  lastmod DATE NULL,\n'
                '  KEY idx_cc (cc),\\n  KEY idx_norm (norm),\\n  KEY idx_gh (gh),\\n  KEY idx_lat (lat),\\n  KEY idx_lon (lon),\\n  KEY idx_iata (iata)\\n'
                ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n')
        f.write(f'-- {len(out_entries)} Datensaetze:\n')
        B = 500
        for i in range(0, len(out_entries), B):
            vals = ','.join(
                "('" + esc(e['name']) + "','" + esc(norm_sql(e['name'])) + f"',{e['lat']:.6f},{e['lon']:.6f},'{e['cc']}',"
                + (str(e['dem']) if e['dem'] is not None else 'NULL') + ','
                + (str(e['pop']) if e.get('pop') is not None else 'NULL') + ","
                + "'" + esc(str(e.get('tz', ''))) + "',"
                + "'" + esc(str(e.get('admin1', ''))) + "',"
                + (str(e['geonameid']) if str(e.get('geonameid', '')).isdigit() else 'NULL') + ","
                + "'" + esc(str(e.get('feat', ''))) + "',"
                + "'" + esc(str(e.get('admin2', ''))) + "',"
                + "'" + esc(str(e.get('alt', ''))) + "',"
                + (("'" + esc(str(e['iata'])) + "'") if e.get('iata') else 'NULL') + ","
                + "'" + esc(geohash(e['lat'], e['lon'])) + "',"
                + (f"'{esc(str(e.get('lastmod', '')))}'" if str(e.get('lastmod', '')).strip() else 'NULL') + ')'
                for e in out_entries[i:i + B])
            f.write(f'INSERT INTO orte (name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, iata, gh, lastmod) VALUES\\n{vals};\\n')
    print(f'geschrieben: {args.out_js}, {args.out_sql}')


if __name__ == '__main__':
    sys.exit(main())
