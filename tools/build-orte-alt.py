#!/usr/bin/env python3
"""
build-orte-alt.py – Tabelle orte_alt (id, geonameid, name) aus GeoNames alternateNamesV2 aufbauen.

Einmalig ausführen (z. B. auf dem Server), damit tools/sync-ort-db-daily.py die alt-Spalte
der Ort-DB per --altmod/--altdel täglich neu aufbauen kann:

  python3 tools/build-orte-alt.py --altnames alternateNamesV2.zip --out orte-alt.sql
  mysql -u USER -p notfallblatt < orte-alt.sql

Auswahl pro Ort (nicht einfach alles):
  - Vorzugsnamen (isPreferredName) zuerst, dann die Sprachen aus --langs (Standard de,fr,it,en,rm),
    dann alle übrigen Sprachen; kurze Namen vor langen
  - historische Namen (isHistoric), reine Zahlen (PLZ/Codes), leere und überlange Namen
    (> --max-len Zeichen) werden übersprungen; Dubletten (Akzente/Gross-Kleinschreibung egal)
    fallen weg – so enthält alt nur noch brauchbare Suchnamen
  - höchstens --max-per-entry Namen pro Ort (Standard 12) und zusammen höchstens
    --max-total Zeichen (Standard 240) – alt passt damit in VARCHAR(255) und
    GROUP_CONCAT (group_concat_max_len) schneidet nichts ab

Quelle: https://download.geonames.org/export/dump/alternateNamesV2.zip
  (isolanguage 'link'/'post'/'wkdt' werden ausgelassen – wie im convenience-Feld 'alternatenames'
   der geoname-Tabelle; iata/icao bleiben enthalten, werden aber von fill-iata-altnames.py
   direkt als Spalte genutzt.)
Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

Hinweis: orte-alt.sql wird gross (mehrere hundert MB) – über die Standardausgabe erzeugen oder
als Release-Asset auslagern, nicht ins Git committen.

Nach dem Einspielen die alt-Spalte einmal neu aufbauen (sonst bleibt der alte, magere Stand):
  mysql -u USER -p notfallblatt -e "SET SESSION group_concat_max_len = 4096;
    UPDATE orte SET alt = COALESCE((SELECT GROUP_CONCAT(name ORDER BY name SEPARATOR ',')
    FROM orte_alt WHERE orte_alt.geonameid = orte.geonameid), '');"
"""
import argparse
import io
import re
import sys
import unicodedata
import zipfile

SKIP_ISO = ('link', 'post', 'wkdt')
NUM_RE = re.compile(r'^[\d\s.,-]+$')


def norm(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', '', s.lower())


def iter_lines(path):
    if path.lower().endswith('.zip'):
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.lower().endswith('.txt'))
            with z.open(name) as raw:
                for line in io.TextIOWrapper(raw, encoding='utf-8', errors='replace'):
                    yield line
    else:
        with open(path, encoding='utf-8', errors='replace') as f:
            for line in f:
                yield line


def read_altnames(path, langs, max_per_entry, max_len, max_total, stats):
    rank = {l: i for i, l in enumerate(langs)}
    other = len(langs)
    per_gid = {}
    for line in iter_lines(path):
        p = line.rstrip('\n').split('\t')
        if len(p) < 4:
            stats['kaputt'] += 1
            continue
        aid, gid, iso = p[0].strip(), p[1].strip(), p[2].strip().lower()
        name = ' '.join(p[3].split())
        if not aid.isdigit() or not gid.isdigit() or not name:
            stats['kaputt'] += 1
            continue
        if iso in SKIP_ISO:
            stats['iso_uebersprungen'] += 1
            continue
        if len(p) > 7 and p[7].strip() == '1':
            stats['historisch'] += 1
            continue
        if len(name) > max_len or NUM_RE.match(name):
            stats['unbrauchbar'] += 1
            continue
        pref = 0 if (len(p) > 4 and p[4].strip() == '1') else 1
        coll = 1 if (len(p) > 6 and p[6].strip() == '1') else 0
        key = (pref, rank.get(iso, other), coll, len(name), name.casefold())
        lst = per_gid.setdefault(gid, [])
        nl = norm(name)
        if any(n == nl for n, _k, _i, _s in lst):
            stats['dublette'] += 1
            continue
        lst.append((nl, key, aid, name))
        if len(lst) > max_per_entry or laenge(lst) > max_total:
            lst.sort(key=lambda x: x[1])
            while lst and (len(lst) > max_per_entry or laenge(lst) > max_total):
                lst.pop()
                stats['gekappt'] += 1
    for lst in per_gid.values():
        lst.sort(key=lambda x: x[1])
    return per_gid


def laenge(lst):
    return sum(len(n) for _nl, _k, _i, n in lst) + max(0, len(lst) - 1)


def esc(s):
    return s.replace('\\', '\\\\').replace("'", "\\'")


def main():
    ap = argparse.ArgumentParser(description='orte_alt aus alternateNamesV2 erzeugen (einmalig)')
    ap.add_argument('--altnames', required=True, help='alternateNamesV2.zip oder .txt')
    ap.add_argument('--out', required=True, help='Ausgabe-SQL (orte-alt.sql)')
    ap.add_argument('--batch', type=int, default=500)
    ap.add_argument('--langs', default='de,fr,it,en,rm',
                    help='Sprachen in dieser Reihenfolge bevorzugen (Standard de,fr,it,en,rm)')
    ap.add_argument('--max-per-entry', type=int, default=12, help='max. Namen pro Ort (Standard 12)')
    ap.add_argument('--max-len', type=int, default=60, help='max. Laenge eines Namens (Standard 60)')
    ap.add_argument('--max-total', type=int, default=240,
                    help='max. Gesamtlaenge aller Namen pro Ort (Standard 240, damit alt in VARCHAR(255) passt)')
    args = ap.parse_args()

    langs = [l.strip().lower() for l in args.langs.split(',') if l.strip()]
    stats = {'kaputt': 0, 'iso_uebersprungen': 0, 'historisch': 0, 'unbrauchbar': 0,
             'dublette': 0, 'gekappt': 0}
    per_gid = read_altnames(args.altnames, langs, args.max_per_entry, args.max_len, args.max_total, stats)

    n = 0
    with open(args.out, 'w', encoding='utf-8') as f:
        f.write('-- orte-alt.sql – Alternativnamen-Tabelle (aus GeoNames alternateNamesV2, ohne link/post,\n'
                '-- ohne historische/rein numerische/ueberlange Namen, ohne Dubletten, max '
                + str(args.max_per_entry) + ' pro Ort; Sprachen zuerst: ' + ','.join(langs) + ')\n'
                '-- Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)\n'
                '-- Einmalig: mysql -u USER -p notfallblatt < orte-alt.sql\n'
                '-- Danach die alt-Spalte neu aufbauen (siehe Kopf-Doku dieses Skripts).\n'
                '-- DB-User braucht dafuer INSERT/CREATE (Admin), danach nur noch SELECT: '
                "GRANT SELECT ON notfallblatt.orte_alt TO 'notfallblatt'@'localhost';\n"
                'CREATE TABLE IF NOT EXISTS orte_alt (\n'
                '  id INT UNSIGNED PRIMARY KEY,\n'
                '  geonameid INT UNSIGNED NOT NULL,\n'
                '  name VARCHAR(400) NOT NULL,\n'
                '  KEY idx_oa_gid (geonameid)\n'
                ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;\n')
        buf = []
        for gid in sorted(per_gid, key=int):
            for _nl, _key, aid, name in per_gid[gid]:
                buf.append('(' + aid + ',' + gid + ",'" + esc(name) + "')")
                n += 1
                if len(buf) >= args.batch:
                    f.write('INSERT INTO orte_alt (id, geonameid, name) VALUES\n' + ','.join(buf) + ';\n')
                    buf = []
        if buf:
            f.write('INSERT INTO orte_alt (id, geonameid, name) VALUES\n' + ','.join(buf) + ';\n')
    print('orte-alt.sql: ' + str(n) + ' Alternativnamen aus ' + str(len(per_gid)) + ' Orten -> '
          + args.out + ' (uebersprungen: ' + str(stats['historisch']) + ' historisch, '
          + str(stats['unbrauchbar']) + ' unbrauchbar, ' + str(stats['dublette']) + ' Dubletten, '
          + str(stats['gekappt']) + ' gekappt, ' + str(stats['iso_uebersprungen']) + ' link/post)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
