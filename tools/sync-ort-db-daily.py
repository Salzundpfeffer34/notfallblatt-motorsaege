#!/usr/bin/env python3
"""
sync-ort-db-daily.py – ort-db.sql per GeoNames-Tagesdeltas inkrementell aktualisieren.

Quellen (täglich neu bei GeoNames): https://download.geonames.org/export/dump/
  modifications-<YYYY-MM-DD>.txt : alle gestern geänderten Einträge (volles 19-Felder-Format, tab-getrennt)
  deletes-<YYYY-MM-DD>.txt       : geonameId <tab> name <tab> comment
Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

Aufruf:
  python3 tools/sync-ort-db-daily.py --mod modifications-2026-12-05.txt --del deletes-2026-12-05.txt --out sync-2026-12-05.patch.sql
  python3 tools/sync-ort-db-daily.py --altmod alternateNamesModifications-2026-12-05.txt --altdel alternateNamesDeletes-2026-12-05.txt --out altsync-2026-12-05.patch.sql

Patch einspielen:  mysql -u USER -p notfallblatt < sync-2026-12-05.patch.sql
  (Löschungen: DELETE nach geonameid; Änderungen: DELETE + INSERT mit allen 16 Spalten.
   norm/geohash werden wie in tools/upgrade-ort-db.py berechnet.
   --altmod/--altdel pflegen zusätzlich die Tabelle orte_alt (einmalig mit tools/build-orte-alt.py
   aus alternateNamesV2 befüllt) und bauen die alt-Spalte der betroffenen Orte neu auf.)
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


ALT_NUM = re.compile(r'^[\d\s.,-]+$')
ALT_CODE = re.compile(r'^[A-Z]{2,5}$')


def alt_norm(s):
    """Vergleichsform fuer Alternativnamen: Akzente strippen, klein, nur a-z0-9
    (wie nf_alt_norm() in tools/alt-auswahl.php, damit dieselben Schreibweisen
    als Dublette gelten)."""
    s = unicodedata.normalize('NFD', str(s or '')).replace('\u00df', 'ss')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z0-9]+', '', s.lower())


def alt_latein_anteil(s):
    """Anteil druckbarer ASCII-Bytes (0..1000) – gleiche Heuristik wie
    nf_alt_latein_anteil() in tools/alt-auswahl.php: 0 bei Kyrillisch/CJK,
    hoch bei "Zürich". Fremdschriftliche Namen sollen die kurzen, tippbaren
    Exonyme nicht aus dem Budget verdraengen."""
    s = str(s or '')
    if not s:
        return 0
    bytes_ = len(s.encode('utf-8'))
    ascii_ = sum(1 for ch in s if ' ' <= ch <= '~')
    return int(round(1000 * ascii_ / bytes_))


def alt_kandidaten(feld, hauptname, max_name=60, max_namen=24):
    """Bereinigte, PRIORISIERTE Namensliste (Hauptname, Dubletten, reine Zahlen,
    Kennungen, Kleinschreib-Umschriften und ueberlange raus) – gleiche Regeln und Reihenfolge wie
    nf_alt_kandidaten() in tools/alt-auswahl.php: gleicher Anfangsbuchstabe wie
    der Hauptname, natuerliche Gross-/Kleinschreibung, lateinische Schrift,
    kurz vor lang, dann alphabetisch. Ohne diese Sortierung schneidet das
    Budget bei alphabetischen Listen die kurzen Exonyme weg (Zurich/Zurigo
    hinter "Lago de Zurigo"/"Cirishko Ezero", die alphabetisch vorher kommen)."""
    eigen = alt_norm(hauptname)
    eigenanfang = eigen[0] if eigen else ''
    alle, seen = [], set()
    for roh in str(feld or '').split(','):
        if len(alle) >= 500:
            break
        name = ' '.join(str(roh).replace('|', ' ').split())
        if not name or len(name) > max_name or ALT_NUM.match(name):
            continue
        if ALT_CODE.match(name):
            continue
        # Kleinschreib-Umschriften ("zyryk" bei Zuerich) raus; Namen wie
        # "al-Qahira" haben einen Grossbuchstaben und bleiben.
        if not any(ch.isupper() for ch in name):
            continue
        n = alt_norm(name)
        if not n or n == eigen or n in seen:
            continue
        seen.add(n)
        alle.append(name)
    alle.sort(key=lambda n: (
        0 if (eigenanfang and alt_norm(n)[0] == eigenanfang) else 1,
        0 if (n[:1].isupper() and n[1:2].islower()) else 1,
        -alt_latein_anteil(n),
        len(n),
        n,
    ))
    return alle[:max_namen]


def alt_auswahl(feld, hauptname, budget=240, max_name=60, max_namen=12):
    """Alternativnamen fuer die Spalte orte.alt (VARCHAR(255)) auswaehlen:
    ohne Hauptname selbst, ohne Dubletten, ohne rein numerische und ohne
    ueberlange Namen; hoechstens `budget` Zeichen inkl. Kommas und `max_namen`
    Namen. Kein Name wird zerteilt – was nicht mehr ganz passt, faellt weg."""
    if budget <= 0:
        return ''
    out, total = [], 0
    for name in alt_kandidaten(feld, hauptname, max_name, max_namen):
        laenge = len(name) + (1 if out else 0)
        if total + laenge > budget:
            continue
        out.append(name)
        total += laenge
    return ','.join(out)


def alt_teile(feld, hauptname, budget=240, max_name=60, max_namen=36):
    """Alternativnamen auf drei Spalten verteilen (orte.alt, orte.alt2, orte.alt3, je
    VARCHAR(255)): jeder Name kommt in die erste Spalte, in der er noch ganz Platz
    hat, sonst faellt er weg. Rueckgabe: (alt, alt2, alt3) – wie nf_alt_teile() in
    tools/alt-auswahl.php."""
    if budget <= 0:
        return '', '', ''
    spalten = ['', '', '']
    laengen = [0, 0, 0]
    anzahl = [0, 0, 0]
    for name in alt_kandidaten(feld, hauptname, max_name, max_namen):
        for k in (0, 1, 2):
            laenge = len(name) + (1 if anzahl[k] else 0)
            if laengen[k] + laenge > budget:
                continue
            spalten[k] = (spalten[k] + ',' if spalten[k] else '') + name
            laengen[k] += laenge
            anzahl[k] += 1
            break
    return spalten[0], spalten[1], spalten[2]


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


def geoname_row(p, alt_max=240):
    """19-Felder-Zeile (allCountries-Format) -> 18-Spalten-Tupel (name, norm, lat, lon,
    cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, alt2, alt3, iata, gh, lastmod)."""
    lat = float(p[4])
    lon = float(p[5])
    dem = sqlint(p[16]) if len(p) > 16 else 'NULL'
    alt1, alt2, alt3 = alt_teile(p[3], p[1], alt_max)
    return ("(" + sqlstr(p[1]) + ',' + sqlstr(norm_sql(p[1])) +
            f',{lat:.6f},{lon:.6f},' + sqlstr(p[8]) + ',' + dem + ',' + sqlint(p[14]) + ','
            + sqlstr(p[17] if len(p) > 17 else '') + ',' + sqlstr(p[10]) + ',' + sqlint(p[0]) + ','
            + sqlstr(p[7]) + ',' + sqlstr(p[11]) + ',' + sqlstr(alt1) + ','
            + sqlstr(alt2) + ',' + sqlstr(alt3) + ',NULL,'
            + "'" + geohash(lat, lon) + "','" + esc((p[18] if len(p) > 18 else '').strip()) + "')")


COLS = 'name, norm, lat, lon, cc, dem, pop, tz, admin1, geonameid, feat, admin2, alt, alt2, alt3, iata, gh, lastmod'


def main():
    ap = argparse.ArgumentParser(description='Tagesdelta-Patch (GeoNames modifications/deletes) erzeugen')
    ap.add_argument('--mod', help='modifications-<date>.txt')
    ap.add_argument('--del', dest='delfile', help='deletes-<date>.txt')
    ap.add_argument('--alt-max', type=int, default=240,
                    help='max. Zeichen im alt-Feld (Spalte orte.alt VARCHAR(255); Default 240)')
    ap.add_argument('--altmod', help='alternateNamesModifications-<date>.txt')
    ap.add_argument('--altdel', dest='altdelfile', help='alternateNamesDeletes-<date>.txt')
    ap.add_argument('--out', required=True)
    ap.add_argument('--batch', type=int, default=500)
    args = ap.parse_args()
    if not args.mod and not args.delfile and not args.altmod and not args.altdelfile:
        ap.error('mindestens --mod/--del/--altmod/--altdel angeben')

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

    # Alternativnamen-Deltas -> Tabelle orte_alt (id, geonameid, name); link/post wie im
    # convenience-Feld 'alternatenames' der geoname-Tabelle ausgeschlossen
    SKIP_ISO = ('link', 'post')
    altdels = []          # alternateNameIds zum Löschen
    altmods = []          # (id, gid, name) zum Neu-Einfügen
    alt_gids = set()      # betroffene geonameids für den alt-Rebuild
    if args.altdelfile:
        with open(args.altdelfile, encoding='utf-8', errors='replace') as f:
            for line in f:
                p = line.rstrip('\n').split('\t')
                if len(p) >= 2 and p[0].strip().isdigit() and p[1].strip().isdigit():
                    altdels.append(p[0].strip())
                    alt_gids.add(p[1].strip())
    if args.altmod:
        with open(args.altmod, encoding='utf-8', errors='replace') as f:
            for line in f:
                p = line.rstrip('\n').split('\t')
                if len(p) >= 4 and p[0].strip().isdigit() and p[1].strip().isdigit():
                    altdels.append(p[0].strip())  # alte Version der ID entfernen
                    alt_gids.add(p[1].strip())
                    iso = p[2].strip().lower()
                    name = p[3].strip()
                    if iso not in SKIP_ISO and name:
                        altmods.append((p[0].strip(), p[1].strip(), name))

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
            vals = ','.join(geoname_row(p, args.alt_max) for p in mods[i:i + args.batch])
            f.write(f'INSERT INTO orte ({COLS}) VALUES\n{vals};\n')
        if altdels or altmods:
            f.write('SET SESSION group_concat_max_len = 4096;\n')
            for i in range(0, len(altdels), 1000):
                f.write('DELETE FROM orte_alt WHERE id IN (' + ','.join(altdels[i:i + 1000]) + ');\n')
            for i in range(0, len(altmods), args.batch):
                vals = ','.join('(' + aid + ',' + gid + ",'" + esc(nm) + "')" for aid, gid, nm in altmods[i:i + args.batch])
                f.write('INSERT INTO orte_alt (id, geonameid, name) VALUES\n' + vals + ';\n')
            gids = sorted(alt_gids, key=int)
            for i in range(0, len(gids), 1000):
                f.write('UPDATE orte SET alt = COALESCE((SELECT GROUP_CONCAT(name ORDER BY name SEPARATOR \',\') FROM orte_alt WHERE orte_alt.geonameid = orte.geonameid), \'\') WHERE geonameid IN ('
                        + ','.join(gids[i:i + 1000]) + ');\n')

    print(f'Delta: {len(dels)} Löschungen, {len(mods)} Änderungen/Neu, {len(altdels)} Alt-Namen gelöscht, {len(altmods)} Alt-Namen neu, {len(alt_gids)} Orte mit alt-Rebuild → {args.out}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
