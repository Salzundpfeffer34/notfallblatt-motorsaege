<?php

// Nur auf der Konsole: Bibliothek (Geohash/norm) fuer den Tagesdelta-Import.
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * geo-util.php – Version 2026-12-15.2
 * Gemeinsame Rechen-Helfer fuer die Ort-DB-Werkzeuge.
 *
 * Die Versionsnummer steht in dieser ersten Kommentarzeile (kein const
 * SKRIPT_VERSION: die Datei ist eine Bibliothek und wird eingebunden).
 *
 * nf_gh_encode(): Geohash (9 Zeichen, gleiche Basis32 wie tools/upgrade-ort-db.py und
 *                 tools/sync-ort-db-daily.py – der Wert landet in orte.gh und wird von
 *                 ort-db.php fuer die Umkreissuche genutzt).
 * nf_norm_sql():  Vergleichsform fuer orte.norm (akzentfrei, klein, ohne Sonderzeichen).
 *
 * Beide sind 1:1 die Funktionen aus tools/import-geonames.php (dort heissen sie
 * gh_encode/norm_sql); dieses Modul gibt es, damit neue Werkzeuge sie nicht nochmals
 * anders implementieren. Die Testwerte in tools/test-import-delta.php sichern, dass
 * beide Implementierungen dasselbe liefern.
 */

if (!function_exists('nf_gh_encode')) {
    function nf_gh_encode($lat, $lon, $prec = 9)
    {
        $b = '0123456789bcdefghjkmnpqrstuvwxyz';
        $li = [-90.0, 90.0];
        $lo = [-180.0, 180.0];
        $h = '';
        $bits = 0;
        $bit = 0;
        $even = true;
        $prec = max(1, (int) $prec);
        while (strlen($h) < $prec) {
            if ($even) {
                $mid = ($lo[0] + $lo[1]) / 2;
                if ($lon >= $mid) { $bits = ($bits << 1) | 1; $lo[0] = $mid; } else { $bits <<= 1; $lo[1] = $mid; }
            } else {
                $mid = ($li[0] + $li[1]) / 2;
                if ($lat >= $mid) { $bits = ($bits << 1) | 1; $li[0] = $mid; } else { $bits <<= 1; $li[1] = $mid; }
            }
            $even = !$even;
            if ($bit === 4) { $h .= $b[$bits]; $bits = 0; $bit = 0; } else { $bit++; }
        }
        return $h;
    }
}

if (!function_exists('nf_norm_sql')) {
    function nf_norm_sql($s)
    {
        $s = (string) $s;
        if (class_exists('Normalizer')) {
            $n = Normalizer::normalize($s, Normalizer::FORM_D);
            if ($n !== false) { $s = preg_replace('/\p{Mn}+/u', '', $n); }
        } else {
            $t = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
            if ($t !== false) { $s = $t; }
        }
        $s = preg_replace('/[^a-z0-9 ]+/', ' ', strtolower((string) $s));
        $s = preg_replace('/\s+/', ' ', (string) $s);
        return substr(trim((string) $s), 0, 140);
    }
}
