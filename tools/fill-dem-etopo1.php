#!/usr/bin/env php
<?php

// Nur auf der Konsole. Dieses Werkzeug laedt den SCHREIB-Benutzer und setzt
// TRUNCATE/ALTER/Massen-UPDATEs ab - es darf nie ueber HTTP laufen.
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * fill-dem-etopo1.php – Version 2026-12-15.3
 * dem = -9999 ("unbekannt") und NULL per ETOPO1-Gitter füllen (PHP/Cron-Version).
 *
 * Gleiche Gitter-Mathematik wie js/etopo1.js (int16 LE, 21601x10801, 1/60°, NODATA -32768).
 * Liest direkt aus der MySQL-Tabelle `orte` (dem <= -9999 oder NULL) und schreibt
 * einen UPDATE-Patch nach private/dem-etopo1.patch.sql.
 *
 * Aufruf (Cron/SSH):
 *   php tools/fill-dem-etopo1.php --grid /var/www/vhosts/fotoweb.li/httpdocs/etopo1_ice_g_i2.bin \
 *        --out /var/www/vhosts/fotoweb.li/private/dem-etopo1.patch.sql
 * Optionen: --sea-null (Meerestiefe als NULL statt negativer Wert), --batch 1000
 *
 * DB-Zugang: db-schreiben.local.php (Schreib-User) oder db-lesen.local.php, gesucht an sechs Stellen.
 * Patch einspielen: phpMyAdmin (DB wählen, Tab SQL) oder mysql-CLI.
 */

// Versionsstempel: steht in der ersten Ausgabezeile. Bei jeder Aenderung
// mitziehen - tools/pruef-dateien.php vergleicht Konstante und Kopfzeile.
const SKRIPT_VERSION = '2026-12-15.3';
echo 'fill-dem-etopo1.php Version ' . SKRIPT_VERSION . "\n";

$opts = getopt('', ['grid:', 'out:', 'sea-null', 'batch:', 'help']);
foreach ($_GET as $k => $v) { if (!isset($opts[$k])) { $opts[$k] = ($v === '' ? true : $v); } }
if (isset($opts['help']) || empty($opts['grid']) || empty($opts['out'])) {
    echo "Aufruf: php tools/fill-dem-etopo1.php --grid etopo1_ice_g_i2.bin --out dem-etopo1.patch.sql [--sea-null] [--batch 1000]\n";
    exit(empty($opts['grid']) ? 2 : 0);
}
$gridFile = $opts['grid'];
$outFile = $opts['out'];
$seaNull = isset($opts['sea-null']);
$batch = max(1, (int) ($opts['batch'] ?? 1000));

// Schreib-Zugang: db-schreiben.local.php bevorzugt (Schreib-User), sonst db-lesen.local.php (SELECT-only).
// Gesucht wird an denselben sechs Stellen wie in den uebrigen Werkzeugen: ausserhalb des
// Web-Roots (../../private), in httpdocs/geschuetzt (per .htaccess gesperrt) und im Docroot.
$zusKandidaten = [
    __DIR__ . '/../../private/db-schreiben.local.php',
    __DIR__ . '/../geschuetzt/db-schreiben.local.php',
    __DIR__ . '/../db-schreiben.local.php',
    __DIR__ . '/../../private/db-lesen.local.php',
    __DIR__ . '/../geschuetzt/db-lesen.local.php',
    __DIR__ . '/../db-lesen.local.php',
];
$zusDatei = '';
foreach ($zusKandidaten as $k) {
    if (is_file($k)) { $zusDatei = $k; require $k; break; }
}
if ($zusDatei === '') {
    $gesucht = '';
    foreach ($zusKandidaten as $k) { $gesucht .= '  ' . $k . "\n"; }
    $bd = (string) ini_get('open_basedir');
    fwrite(STDERR, "FEHLER: keine Zugangsdatei - gesucht wurde an:\n" . $gesucht
        . '  open_basedir: ' . ($bd === '' ? '(leer)' : $bd) . "\n"
        . "  Vorlage: tools/db-schreiben.example.php (Schreib-User) / tools/db-lesen.example.php (Lese-User) | Diagnose: php tools/pruef-umgebung.php\n");
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

const NCOL = 21601, NROW = 10801, CELL = 1 / 60, NODATA = -32768;

$fh = fopen($gridFile, 'r');
if (!$fh) { fwrite(STDERR, "Gitter nicht lesbar: $gridFile\n"); exit(1); }
$gridSize = filesize($gridFile);
if ($gridSize < NCOL * NROW * 2) { fwrite(STDERR, "Gitter zu klein: $gridSize\n"); exit(1); }

function etopo1Elev($fh, float $lat, float $lon): ?int {
    $row = (int) round((90.0 - $lat) / CELL);
    $col = (int) round(($lon + 180.0) / CELL);
    if ($row < 0) $row = 0; if ($row >= NROW) $row = NROW - 1;
    if ($col < 0) $col = 0; if ($col >= NCOL) $col = NCOL - 1;
    if (fseek($fh, ($row * NCOL + $col) * 2) !== 0) { return null; }
    $b = fread($fh, 2);
    if (strlen($b) < 2) { return null; }
    $v = unpack('s', $b)[1];           // int16 little-endian
    return $v === NODATA ? null : $v;
}

$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);

$rows = $pdo->query('SELECT geonameid, lat, lon FROM orte WHERE dem IS NULL OR dem <= -9999')->fetchAll(PDO::FETCH_ASSOC);
echo count($rows) . " Eintraege mit dem=-9999/NULL gefunden\n";

$out = fopen($outFile, 'w');
fwrite($out, "-- dem-etopo1.patch.sql – Höhen aus ETOPO1 (Ice Surface) für dem=-9999/NULL\n");
fwrite($out, "-- (c) GeoNames CC BY 4.0 Daten, ETOPO1 NOAA public domain\n");
fwrite($out, "SET autocommit=0;\nSTART TRANSACTION;\n");
$n = 0; $buf = [];
foreach ($rows as $r) {
    $e = etopo1Elev($fh, (float) $r['lat'], (float) $r['lon']);
    if ($e === null) { continue; }
    if ($seaNull && $e < 0) { $e = null; }
    $gid = (int) $r['geonameid'];
    $buf[] = 'UPDATE orte SET dem = ' . ($e === null ? 'NULL' : $e) . " WHERE geonameid = $gid;";
    $n++;
    if (count($buf) >= $batch) {
        fwrite($out, implode("\n", $buf) . "\n");
        $buf = [];
        if ($n % 20000 === 0) { echo "$n Updates…\n"; }
    }
}
if ($buf) { fwrite($out, implode("\n", $buf) . "\n"); }
fwrite($out, "COMMIT;\n");
fclose($out);
fclose($fh);
echo "FERTIG: $n UPDATEs nach $outFile\n";
