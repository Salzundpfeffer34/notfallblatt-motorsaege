<?php
/*
 * run-import.php – Web-Wrapper für tools/import-geonames.php (Voll-Import allCountries.txt).
 *
 * Aufruf:  https://<domain>/run-import.php?fresh=1   (einmalig: alte Tabelle leeren)
 *          danach nur noch: https://<domain>/run-import.php
 *
 * - Zeitbudget-Pakete (maxtime=40 s) -> kein 504
 * - State-Datei .import-state + Log import.log (in ../private/) -> Abbruch/Sleep egal,
 *   einfach dieselbe URL neu öffnen, es geht nahtlos weiter
 * - flock auf .import-lock -> nie zwei parallele Läufe
 * - Fortschrittsbalken in % (aus Zeilenstand / Gesamtzeilen)
 * - SICHERHEIT: nur mit IMPORT_WEB_TOKEN; nach dem Lauf löschen/umbenennen.
 */
if (function_exists('opcache_reset')) { opcache_reset(); }
set_time_limit(0);
ini_set('memory_limit', '1G');
ini_set('display_errors', '1');
error_reporting(E_ALL);

define('IMPORT_WEB_TOKEN', 'HIER-LANGES-GEHEIMES-TOKEN-EINTRAGEN');

$base = dirname($_SERVER['SCRIPT_FILENAME']);
$priv = $base . '/../private';
$stateFile = $priv . '/.import-state';
$logFile   = $priv . '/import.log';
$lockFile  = $priv . '/.import-lock';

// Doppel-Lauf verhindern
$lock = fopen($lockFile, 'c');
if (!flock($lock, LOCK_EX | LOCK_NB)) {
    echo '<html><body><b>Import läuft bereits</b> – diese Seite einfach offen lassen oder neu laden.</body></html>';
    exit;
}

$off = isset($_GET['off']) ? max(0, (int) $_GET['off'])
     : (is_file($stateFile) ? (int) trim(file_get_contents($stateFile)) : 0);

$geonamesFile = $priv . '/allCountries.txt';
$totalLines = 0;
if (is_file($geonamesFile)) {
    $cntFile = $priv . '/.import-linecount';
    if (is_file($cntFile)) { $totalLines = (int) trim(file_get_contents($cntFile)); }
    else {
        $fh = fopen($geonamesFile, 'r'); $n = 0;
        while (fgets($fh) !== false) { $n++; }
        fclose($fh);
        file_put_contents($cntFile, (string) $n);
        $totalLines = $n;
    }
}

$_GET = array(
    'geonames' => $geonamesFile,
    'features' => 'P,S,H,PASS,PK',
    'min-pop'  => '1',
    'batch'    => '500',
    'fresh'    => isset($_GET['fresh']) ? '1' : '',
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
if ($done) { @unlink($stateFile); @unlink($priv . '/.import-linecount'); }
else { file_put_contents($stateFile, (string) $next); }
file_put_contents($logFile, date('c') . " off=$off next=$next " . ($done ? 'FERTIG' : 'chunk') . "\n" . $out . "\n", FILE_APPEND);

$pct = ($totalLines > 0) ? min(100, round($next / $totalLines * 100, 1)) : 0;
$bar = str_repeat('#', (int) floor($pct / 5)) . str_repeat('-', 20 - (int) floor($pct / 5));

echo '<html><head><meta charset="utf-8">';
if (!$done) { echo '<meta http-equiv="refresh" content="1; url=run-import.php">'; }
echo '<style>body{font-family:monospace;background:#111;color:#eee} .bar{color:#4caf50;font-size:20px} pre{background:#000;padding:8px}</style>';
echo '</head><body>';
echo '<h3>Ort-DB Import</h3>';
echo '<div class="bar">[' . $bar . '] ' . $pct . ' %</div>';
echo '<div>Zeile ' . $next . ' / ' . $totalLines . ($done ? ' — <b>FERTIG</b>' : ' — naechstes Paket in 1 s…') . '</div>';
echo '<pre>' . htmlspecialchars($out) . '</pre></body></html>';
flock($lock, LOCK_UN);
