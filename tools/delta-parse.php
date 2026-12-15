<?php

// Nur auf der Konsole: Bibliothek fuer den Tagesdelta-Import (wird von
// import-delta.php und test-import-delta.php eingebunden).
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * delta-parse.php – Version 2026-12-15.2
 * Reine Hilfsfunktionen fuer den Tagesdelta-Import (ohne DB, ohne Netz).
 *
 * Die Versionsnummer steht in dieser ersten Kommentarzeile (kein const
 * SKRIPT_VERSION: die Datei ist eine Bibliothek und wird eingebunden).
 *
 * Dateiformate von https://download.geonames.org/export/dump/ :
 *   modifications-<YYYY-MM-DD>.txt : 19 Spalten, tab-getrennt (wie allCountries.txt)
 *                                    geonameid, name, asciiname, alternatenames, lat, lon,
 *                                    fclass, fcode, cc, cc2, admin1..admin4, pop, elev, dem, tz, moddate
 *   deletes-<YYYY-MM-DD>.txt       : geonameid <tab> name <tab> kommentar
 *
 * Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0
 */

if (!function_exists('nf_delta_datum_kandidaten')) {
    /* Die Dumps heissen nach dem UTC-Tag; ist ein Tag (noch) nicht da, geht es rueckwaerts
       weiter. Rueckgabe: [heute, gestern, ...] als YYYY-MM-DD, laengster Zeitraum zuerst. */
    function nf_delta_datum_kandidaten($heute = null, $tage = 8)
    {
        $basis = ($heute === null || $heute === '') ? time() : strtotime((string) $heute);
        if ($basis === false) { $basis = time(); }
        $out = [];
        $tage = max(1, (int) $tage);
        for ($i = 0; $i < $tage; $i++) {
            $out[] = gmdate('Y-m-d', $basis - $i * 86400);
        }
        return $out;
    }
}

if (!function_exists('nf_delta_zeile')) {
    /* 19-Spalten-Zeile -> Array (null bei zu wenig Spalten oder kaputter geonameid). */
    function nf_delta_zeile($line)
    {
        $p = explode("\t", rtrim((string) $line, "\r\n"));
        if (count($p) < 19 || !ctype_digit(trim($p[0]))) {
            return null;
        }
        return [
            'id' => (int) $p[0],
            'name' => $p[1],
            'alt' => $p[3],
            'lat' => (float) $p[4],
            'lon' => (float) $p[5],
            'cls' => strtoupper($p[6]),
            'code' => strtoupper($p[7]),
            'cc' => $p[8],
            'admin1' => $p[10],
            'admin2' => $p[11],
            'admin3' => $p[12],
            'admin4' => $p[13],
            'pop' => trim($p[14]) === '' ? null : (int) $p[14],
            'dem' => trim($p[16]) === '' ? null : (int) $p[16],
            'tz' => $p[17],
            'mod' => substr(trim($p[18]), 0, 10),
        ];
    }
}

if (!function_exists('nf_delta_gewuenscht')) {
    /* Gleiche Auswahl wie der Voll-Import: nur diese Feature-Klassen/Codes, Klasse P
       erst ab $minPop Einwohnern (sonst wuerde der Delta-Lauf Zeilen anlegen, die der
       Voll-Import bewusst weggelassen hat). */
    function nf_delta_gewuenscht($z, $features = ['P', 'S', 'H', 'PASS', 'PK'], $minPop = 1)
    {
        if (!is_array($z)) {
            return false;
        }
        $feat = [];
        foreach ((array) $features as $f) {
            $feat[] = strtoupper(trim((string) $f));
        }
        if (!in_array($z['cls'], $feat, true) && !in_array($z['code'], $feat, true)) {
            return false;
        }
        if ($z['cls'] === 'P' && (int) $z['pop'] < (int) $minPop) {
            return false;
        }
        return true;
    }
}

if (!function_exists('nf_delta_loeschid')) {
    /* deletes-Datei: erste Spalte = geonameid. */
    function nf_delta_loeschid($line)
    {
        $p = explode("\t", rtrim((string) $line, "\r\n"));
        $id = trim((string) ($p[0] ?? ''));
        return ctype_digit($id) ? (int) $id : null;
    }
}
