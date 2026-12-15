<?php

// Nur auf der Konsole: Testwerkzeug zu delta-parse.php/geo-util.php.
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * test-import-delta.php – Version 2026-12-15.3
 * Selbsttest fuer den Tagesdelta-Import (ohne DB, ohne Netz).
 *
 * Prueft tools/geo-util.php (Geohash/norm wie die Python-Werkzeuge) und
 * tools/delta-parse.php (19-Spalten-Zeilen, Datums-Kandidaten, Filter, Loeschzeilen).
 *
 * Aufruf:  php tools/test-import-delta.php      (Exit 0 = alles ok, laeuft in der CI)
 */
require_once __DIR__ . '/geo-util.php';
require_once __DIR__ . '/delta-parse.php';

$failures = 0;

function ok($name, $cond)
{
    global $failures;
    if ($cond) {
        echo "PASS  $name\n";
    } else {
        $failures++;
        echo "FAIL  $name\n";
    }
}

$zeile = implode("\t", ['2657896', 'Zuerich', 'Zuerich', 'Zurich,Zurigo', '47.377', '8.542', 'P', 'PPLA',
    'CH', '', 'ZH', '', '', '', '400000', '', '429', 'Europe/Zurich', '2026-12-11']);

ok('nf_gh_encode wie die Python-Werkzeuge (47.5/8.5 -> u0qn1rje8)', nf_gh_encode(47.5, 8.5) === 'u0qn1rje8');
ok('nf_gh_encode Zuerich (47.3769/8.5417 -> u0qjd2eyk)', nf_gh_encode(47.3769, 8.5417) === 'u0qjd2eyk');
ok('nf_gh_encode mit kuerzerer Genauigkeit (5 Zeichen)', nf_gh_encode(47.5, 8.5, 5) === 'u0qn1');
ok('nf_norm_sql: klein, Leerraum zusammengefasst', nf_norm_sql('  Test   Ort ') === 'test ort' && nf_norm_sql('Zuerich') === 'zuerich');
ok('nf_norm_sql kappt auf 140 Zeichen (wie die Spalte norm)', strlen(nf_norm_sql(str_repeat('a', 200))) === 140);

$kand = nf_delta_datum_kandidaten('2026-12-12', 3);
ok('Datums-Kandidaten: heute, gestern, vor-gestern', $kand === ['2026-12-12', '2026-12-11', '2026-12-10']);
$kand8 = nf_delta_datum_kandidaten(null, 8);
ok('Datums-Kandidaten: Standard 8 Tage, beginnend heute (UTC)', count($kand8) === 8 && $kand8[0] === gmdate('Y-m-d'));

$z = nf_delta_zeile($zeile);
ok('nf_delta_zeile liest die 19 Spalten', $z !== null && $z['id'] === 2657896 && $z['name'] === 'Zuerich'
    && $z['alt'] === 'Zurich,Zurigo' && $z['cls'] === 'P' && $z['code'] === 'PPLA' && $z['cc'] === 'CH'
    && $z['pop'] === 400000 && $z['dem'] === 429 && $z['tz'] === 'Europe/Zurich' && $z['mod'] === '2026-12-11');
ok('nf_delta_zeile: zu wenig Spalten -> null', nf_delta_zeile(implode("\t", array_slice(explode("\t", $zeile), 0, 18))) === null);
ok('nf_delta_zeile: kaputte geonameid -> null', nf_delta_zeile('abc' . substr($zeile, 7)) === null);
ok('nf_delta_zeile: leere Hoehe/Einwohner -> null statt 0', (function () use ($zeile) {
    $p = explode("\t", $zeile);
    $p[14] = '';
    $p[16] = '';
    $z2 = nf_delta_zeile(implode("\t", $p));
    return $z2 !== null && $z2['pop'] === null && $z2['dem'] === null;
})());

ok('Filter: Siedlung mit Einwohnern kommt durch', nf_delta_gewuenscht($z, ['P', 'S', 'H', 'PASS', 'PK'], 1) === true);
ok('Filter: Siedlung ohne Einwohner faellt weg (min-pop)', (function () use ($z) {
    $z2 = $z;
    $z2['pop'] = 0;
    return nf_delta_gewuenscht($z2, ['P', 'S', 'H', 'PASS', 'PK'], 1) === false
        && nf_delta_gewuenscht($z2, ['P', 'S', 'H', 'PASS', 'PK'], 0) === true;
})());
ok('Filter: Wald (Klasse V) und Berg (T ohne PK) fallen weg, Gipfel-Code PK kommt durch', (function () use ($z) {
    $wald = $z;
    $wald['cls'] = 'V';
    $wald['code'] = 'FRST';
    $berg = $z;
    $berg['cls'] = 'T';
    $berg['code'] = 'MT';
    $gipfel = $z;
    $gipfel['cls'] = 'T';
    $gipfel['code'] = 'PK';
    return nf_delta_gewuenscht($wald) === false && nf_delta_gewuenscht($berg) === false && nf_delta_gewuenscht($gipfel) === true;
})());
ok('Filter: null-Zeile kommt nicht durch', nf_delta_gewuenscht(null) === false);

ok('nf_delta_loeschid liest geonameid aus der deletes-Datei', nf_delta_loeschid("8888888\tAltort\tgeloescht") === 8888888
    && nf_delta_loeschid("x\ty") === null && nf_delta_loeschid('') === null);

$src = file_get_contents(__DIR__ . '/import-delta.php');
ok('import-delta.php: DELETE + INSERT je geonameid, alt/alt2/alt3 ueber alt-auswahl.php, Spaltenbreite aus INFORMATION_SCHEMA',
    strpos($src, 'DELETE FROM orte WHERE geonameid = ?') !== false
    && strpos($src, 'INSERT INTO orte (') !== false
    && strpos($src, 'nf_alt_teile(') !== false
    && strpos($src, 'CHARACTER_MAXIMUM_LENGTH') !== false
    && strpos($src, 'nf_delta_gewuenscht(') !== false
    && strpos($src, 'inTransaction()') !== false);
ok('import-delta.php: sucht private/db-schreiben.local.php zuerst (Schreib-User), prueft die Schreibrechte vorab statt mit SELECT-Rechten zu scheitern',
    strpos($src, "'/../../private/db-schreiben.local.php'") !== false
    && strpos($src, "'/../geschuetzt/db-schreiben.local.php'") !== false
    && strpos($src, 'db-schreiben.example.php') !== false
    && strpos($src, 'keine Zugangsdatei gefunden') !== false
    && strpos($src, 'keine Schreibrechte auf orte') !== false
    && strpos($src, 'DELETE FROM orte WHERE geonameid = -1') !== false
    && strpos($src, 'rollBack') !== false
    && strpos($src, 'GRANT INSERT, DELETE ON ') !== false);
ok('import-delta.php: laedt von download.geonames.org und raeumt ohne --keep auf',
    strpos($src, 'download.geonames.org/export/dump/') !== false && strpos($src, '@unlink(') !== false);

echo $failures === 0 ? "\nALLE PRUEFUNGEN OK\n" : "\n" . $failures . " PRUEFUNG(EN) FEHLGESCHLAGEN\n";
exit($failures === 0 ? 0 : 1);
