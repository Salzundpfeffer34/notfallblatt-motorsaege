<?php
/*
 * run-import.php – Version 2026-12-15.1
 * Web-Wrapper für tools/import-geonames.php (Voll-Import allCountries.txt).
 *
 * Die Versionsnummer steht in dieser ersten Kommentarzeile. Bewusst KEIN
 * eigenes const SKRIPT_VERSION: diese Datei bindet tools/import-geonames.php
 * ein, und dort heisst die Konstante bereits so – zwei gleiche Konstanten
 * wuerden eine Warnung ausloesen. Die im Browser angezeigte Version stammt
 * darum aus der eingebundenen Datei; tools/pruef-dateien.php liest hier die
 * Kopfzeile (Eintrag mit leerem Konstanten-Namen).
 *
 * Aufruf:  https://<domain>/run-import.php?fresh=1   (einmalig: alte Tabelle leeren)
 *          https://<domain>/run-import.php?nur_alt=1 (nur alt/alt2 der bestehenden Zeilen nachziehen)
 *          danach nur noch: https://<domain>/run-import.php
 *
 * - arbeiten in Zeitbudget-Paketen (maxtime=40 s), nie Proxy-Timeout (504)
 * - Fortschritt wird in .import-state gespeichert: bei Abbruch/Sleep einfach dieselbe
 *   URL neu öffnen, es geht nahtlos weiter (INSERT IGNORE + UNIQUE(geonameid) = idempotent)
 * - SICHERHEIT: Import läuft nur mit IMPORT_WEB_TOKEN (hier eintragen!) und ist nach
 *   dem Lauf zu löschen oder umzubenennen.
 */
if (function_exists('opcache_reset')) { opcache_reset(); }
set_time_limit(0);
ini_set('memory_limit', '1G');
ini_set('display_errors', '1');
error_reporting(E_ALL);

define('IMPORT_WEB_TOKEN', 'HIER-LANGES-GEHEIMES-TOKEN-EINTRAGEN');

$base = dirname($_SERVER['SCRIPT_FILENAME']);
$stateFile = $base . '/.import-state';
$off = isset($_GET['off']) ? max(0, (int) $_GET['off'])
     : (is_file($stateFile) ? (int) trim(file_get_contents($stateFile)) : 0);

$_GET = array(
    'geonames' => $base . '/../private/allCountries.txt',
    'features' => 'P,S,H,PASS,PK',
    'min-pop'  => '1',
    'batch'    => '500',
    'fresh'    => isset($_GET['fresh']) ? '1' : '',   // nur explizit leeren!
    'nur-alt'  => isset($_GET['nur_alt']) ? '1' : '',  // nur alt/alt2 nachziehen (UPDATE statt INSERT)
    'token'    => IMPORT_WEB_TOKEN,
    'offset'   => (string) $off,
    'maxtime'  => '40',
);

chdir($base . '/tools');
ob_start();
include $base . '/tools/import-geonames.php';
$out = ob_get_clean();

preg_match('/Zeile (\d+)/', $out, $m);
$next = isset($m[1]) ? (int) $m[1] : $off + 50000;
$done = (strpos($out, 'FERTIG') !== false);
if ($done) { @unlink($stateFile); } else { file_put_contents($stateFile, (string) $next); }

echo '<html><head><meta charset="utf-8">';
if (!$done) { echo '<meta http-equiv="refresh" content="1; url=run-import.php">'; }
echo '</head><body><pre>' . htmlspecialchars($out) . '</pre>';
echo $done ? '<b>FERTIG - alle Pakete importiert</b>' : 'weiter in 1 s (ab Zeile ' . $next . ')…';
echo '</body></html>';
