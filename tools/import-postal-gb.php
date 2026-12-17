#!/usr/bin/env php
<?php
/*
 * import-postal-gb.php – Version 2026-12-16.9
 * ONSPD (ONS Postcode Directory, Open Government Licence v3.0) in die Tabelle `plz`
 * nachfuehren – fuer Grossbritannien (cc='GB'). GeoNames postalCodes enthaelt fuer GB nur
 * Outward Codes (z. B. "SW1A"), der ONSPD enthaelt alle ~1,7 Mio. Postcode-Units
 * (z. B. "SW1A1AA") mit WGS84-lat/long.
 *
 * Quelle: https://geoportal.statistics.gov.uk/datasets/ons-postcode-directory-latest
 * (Download-Link aendert sich pro Release – ONSPD_URL unten anpassen; zuverlaessiger
 * ist --file mit dem manuell heruntergeladenen ZIP/CSV.)
 *
 * Aufruf:
 *   php tools/import-postal-gb.php --holen                 (laedt ONSPD-ZIP, entpackt, importiert)
 *   php tools/import-postal-gb.php --holen --behalten        (ZIP/CSV danach liegen lassen)
 *   php tools/import-postal-gb.php --file /pfad/ONSPD.csv   (nur CSV importieren)
 *   php tools/import-postal-gb.php --file /pfad/ONSPD.zip   (ZIP wird selbst entpackt)
 *
 * Import: DELETE nur fuer cc='GB' (alle anderen Laender bleiben stehen!), dann
 * INSERT IGNORE paketweise. Spalten werden ueber die Kopfzeile gesucht:
 *   pcds  Postcode ohne Leerzeichen (Fallback: pcd2 ohne Leerzeichen)
 *   lat, long  WGS84-Koordinaten
 *   name: erste vorhandene Spalte aus admin_district, cty, parish, rgion, sonst 'GB'
 *   admin1: ctry – E92000001..E92000004 werden auf England/Scotland/Wales/Northern Ireland
 *           umgeschrieben, Klartext wird direkt uebernommen
 * Nach ERFOLGREICHEM Lauf verschiebt sich das Skript selbst aus dem Webroot nach
 * ../../private/ (ausserhalb des httpdocs - auch ohne .htaccess nicht erreichbar).
 * Mit --bleiben bleibt es liegen. Git-Hinweis: damit die verschobene Datei den
 * Server-Tree nicht dirty macht, dort einmalig in .git/info/exclude eintragen:
 *   tools/import-postal-gb.php
 * (naechster Lauf: Datei nach git pull erneut nach httpdocs/tools/ kopieren oder
 *  die Plesk-Aufgabe auf die private Kopie zeigen lassen)
 *
 * DB-Zugang: db-schreiben.local.php (Schreib-User) oder db-lesen.local.php, gesucht an
 * denselben sechs Stellen wie die uebrigen Werkzeuge (../../private, ../geschuetzt, Docroot).
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit(1); }

const SKRIPT_VERSION = '2026-12-16.9';
// Stand: ONSPD August 2026 (vierteljaehrlich, pro Release aktualisieren – Item-ID der Datensatzseite
// https://geoportal.statistics.gov.uk/datasets/ons-postcode-directory-latest)
const ONSPD_URL = 'https://www.arcgis.com/sharing/rest/content/items/9e5a92a3cfb14dc7ad43d6ea7a7b8c7f/data';
echo 'import-postal-gb.php Version ' . SKRIPT_VERSION . "\n";

$opts = getopt('', ['file:', 'holen', 'behalten', 'bleiben', 'frisch', 'help']);
$hatFile = !empty($opts['file']);
$hatHolen = isset($opts['holen']);
if (isset($opts['help']) || (!$hatFile && !$hatHolen)) {
    echo "Aufruf: php tools/import-postal-gb.php --holen [--behalten] [--bleiben]\n"
       . "        php tools/import-postal-gb.php --file /pfad/ONSPD.zip|ONSPD.csv [--bleiben]\n"
       . "        --bleiben: Skript nach dem Lauf NICHT aus dem Webroot verschieben\n"
       . "        --frisch: GB komplett neu importieren (DELETE + Fortschritt zuruecksetzen); Standard: fortsetzen\n"
       . "        Resume ohne erneuten Download: erst '--holen --behalten', dann mehrfach\n"
       . "        '--file /var/www/vhosts/<domain>/private/onspd-gb/ONSPD.zip'\n";
    exit(!$hatFile && !$hatHolen ? 2 : 0);
}

// Schreib-Zugang: db-schreiben.local.php bevorzugt (Schreib-User), sonst db-lesen.local.php.
// Läuft das Skript aus httpdocs/tools/ oder nach dem Selbst-Umzug aus private/?
$privateDir = basename(__DIR__) === 'private' ? __DIR__ : __DIR__ . '/../../private';
$zusKandidaten = [
    $privateDir . '/db-schreiben.local.php',
    $privateDir . '/db-lesen.local.php',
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
    fwrite(STDERR, "FEHLER: keine Zugangsdatei - gesucht wurde an:\n" . $gesucht
        . "  Vorlage: tools/db-schreiben.example.php (Schreib-User) / tools/db-lesen.example.php (Lese-User) | Diagnose: php tools/pruef-umgebung.php\n");
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

$file = $hatFile ? (string) $opts['file'] : onspd_holen(isset($opts['behalten']));

// Eingabe ist ZIP -> ALLE .csv-Eintraege entpacken (ONSPD multi_csv: eine Datei pro
// Outward-Area, z. B. multi_csv/ONSPD_AUG_2026_UK_AB.csv, ..._B.csv usw.); sonst eine Datei.
$dateien = [];
if (preg_match('/\.zip$/i', $file)) {
    $zipDatei = $file;
    if (!class_exists('ZipArchive')) {
        fwrite(STDERR, "FEHLER: ZipArchive fehlt - bitte manuell entpacken und --file *.csv verwenden\n");
        exit(1);
    }
    $zip = new ZipArchive();
    if ($zip->open($file) !== true) {
        fwrite(STDERR, "FEHLER: kann $file nicht oeffnen\n");
        exit(1);
    }
    $csvNamen = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = (string) $zip->getNameIndex($i);
        if (substr($name, -4) === '.csv' && preg_match('/(^|\/)ONSPD_.*\.csv$/i', $name)) { $csvNamen[] = $name; }
    }
    if (!$csvNamen) {
        fwrite(STDERR, "FEHLER: keine .csv im Archiv\n");
        $zip->close();
        exit(1);
    }
    $zielDir = sys_get_temp_dir() . '/onspd-gb';
    // extractTo behaelt die Archivstruktur bei (Unterordner wie multi_csv/ bleiben erhalten).
    if (!$zip->extractTo($zielDir, $csvNamen)) {
        fwrite(STDERR, 'FEHLER: entpacken fehlgeschlagen (' . count($csvNamen) . " CSVs)\n");
        $zip->close();
        exit(1);
    }
    $zip->close();
    foreach ($csvNamen as $name) {
        $f = $zielDir . '/' . $name;
        if (is_file($f)) { $dateien[] = $f; }
    }
    if (!$dateien) {
        fwrite(STDERR, "FEHLER: entpackte CSVs fehlen unter $zielDir\n");
        exit(1);
    }
    if (!isset($opts['behalten'])) {
        register_shutdown_function(function () use ($dateien, $zielDir, $zipDatei) {
            foreach ($dateien as $f) { @unlink($f); }
            @rmdir($zielDir . '/multi_csv');
            @rmdir($zielDir . '/Data');
            @rmdir($zielDir);
            @unlink($zipDatei);
        });
    }
    echo 'Entpackt: ' . count($dateien) . " CSVs nach $zielDir\n";
} else {
    $dateien[] = $file;
}

$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec("CREATE TABLE IF NOT EXISTS plz (
  plz VARCHAR(12) NOT NULL,
  cc CHAR(2) NOT NULL,
  name VARCHAR(200) NOT NULL,
  admin1 VARCHAR(20) NULL,
  lat DECIMAL(9,6) NULL,
  lon DECIMAL(10,6) NULL,
  PRIMARY KEY (plz, cc),
  KEY idx_cc_latlon (cc, lat, lon)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
// Index fuer die PLZ-Nachbarsuche (ortDbPlzNear) bei bestehenden Tabellen nachziehen:
try { $pdo->exec('ALTER TABLE plz ADD KEY idx_cc_latlon (cc, lat, lon)'); } catch (Throwable $e) { /* existiert bereits */ }

// Fortschritt ueberlebt abgebrochene Laeufe (Plesk-Task-Timeout): verarbeitete CSVs werden
// in private/import-postal-gb.progress.json markiert und beim naechsten Lauf uebersprungen.
// INSERT IGNORE macht Nach-/Doppellaeufe idempotent. Nur --frisch loescht GB komplett neu.
$progressPfad = $privateDir . '/import-postal-gb.progress.json';
$fortschritt = [];
if (!isset($opts['frisch']) && is_file($progressPfad)) {
    $j = json_decode((string) @file_get_contents($progressPfad), true);
    if (is_array($j)) { $fortschritt = $j; }
}
if (isset($opts['frisch'])) {
    $pdo->exec("DELETE FROM plz WHERE cc = 'GB'");
    $fortschritt = [];
    @unlink($progressPfad);
    echo "--frisch: GB wird komplett neu importiert\n";
} else {
    echo 'Fortsetzen: ' . count($fortschritt) . " CSVs bereits verarbeitet (ohne --frisch wird GB nicht geloescht)\n";
}
// Bulk-Load-Optimierung: Sekundaerindex (idx_cc_latlon) waehrend des Ladens aus, am Ende
// wieder an (rebuild). unique_checks aus. Spart auf Shared Hosting den Grossteil der Zeit.
try { $pdo->exec('ALTER TABLE plz DISABLE KEYS'); $pdo->exec('SET SESSION unique_checks=0'); } catch (Throwable $e) {}
// Sammel-INSERT: 10000 Zeilen pro Statement statt Einzel-Execute (Shared Hosting: sonst
// ~7 Zeilen/s und der Lauf stirbt am Task-/PHP-Timeout bei ~150k von 1,7 Mio Zeilen).
function insertBatch(PDO $pdo, array $rows): int {
    if (!$rows) { return 0; }
    $vals = [];
    $params = [];
    foreach ($rows as $r) {
        $vals[] = '(?,?,?,?,?,?)';
        foreach ($r as $v) { $params[] = $v; }
    }
    $st = $pdo->prepare('INSERT IGNORE INTO plz (plz, cc, name, admin1, lat, lon) VALUES ' . implode(',', $vals));
    $st->execute($params);
    return $st->rowCount();
}

function spalte(array $col, array $namen): int {
    foreach ($namen as $n) { if (isset($col[$n])) { return $col[$n]; } }
    return -1;
}
$laender = ['E92000001' => 'England', 'E92000002' => 'Wales', 'E92000003' => 'Scotland', 'E92000004' => 'Northern Ireland'];

set_time_limit(0);
$pdo->beginTransaction();
$n = 0;
$neu = 0;
$buf = [];
foreach ($dateien as $file) {
    $kurz = basename($file);
    if (isset($fortschritt[$kurz])) { continue; }  // bereits verarbeitet -> ueberspringen
    $fh = fopen($file, 'r');
    if (!$fh) { fwrite(STDERR, "nicht lesbar: $file\n"); continue; }
    // Kopfzeile pro Datei lesen und Spalten per Namen finden (ONSPD-Spaltennamen siehe Kopfkommentar).
    $header = fgetcsv($fh);
    if (!$header) { fclose($fh); continue; }
    $col = array_change_key_case(array_flip(array_map('trim', $header)), CASE_LOWER);
    $iPcd  = spalte($col, ['pcds', 'pcd2', 'postcode']);
    $iLat  = spalte($col, ['lat', 'latitude']);
    $iLon  = spalte($col, ['long', 'lon', 'longitude']);
    $iName = spalte($col, ['admin_district', 'cty', 'parish', 'rgion']);
    $iCtry = spalte($col, ['ctry', 'country']);
    if ($iName < 0 || $iCtry < 0) {
        fwrite(STDERR, "Hinweis: $kurz – Spalten fuer name/ctry fehlen, Fallback name='GB', admin1='United Kingdom'. Gefundene Spalten: " . implode(',', $header) . "\n");
    }
    if ($iPcd < 0 || $iLat < 0 || $iLon < 0) {
        fwrite(STDERR, "uebersprungen (kein ONSPD-CSV): $kurz – Spalten: " . implode(',', $header) . "\n");
        fclose($fh);
        continue;
    }
    while (($line = fgetcsv($fh)) !== false) {
        $n++;
        $pcd = strtoupper(preg_replace('/\s+/', '', trim((string) ($line[$iPcd] ?? ''))));
        if ($pcd === '' || strlen($pcd) > 12) { continue; }
        $lat = (float) ($line[$iLat] ?? 0);
        $lon = (float) ($line[$iLon] ?? 0);
        if (abs($lat) > 90.0 || abs($lon) > 180.0) { continue; }
        $name = $iName >= 0 ? trim((string) ($line[$iName] ?? '')) : '';
        if ($name === '') { $name = 'GB'; }
        $ctry = $iCtry >= 0 ? trim((string) ($line[$iCtry] ?? '')) : '';
        $admin1 = $laender[$ctry] ?? ($ctry !== '' ? $ctry : 'United Kingdom');
        if ($admin1 !== null && strlen($admin1) > 20) { $admin1 = substr($admin1, 0, 20); }
        $buf[] = [$pcd, 'GB', $name, $admin1, $lat, $lon];
        if (count($buf) >= 10000) {
            $neu += insertBatch($pdo, $buf);
            $buf = [];
        }
        if ($n % 50000 === 0) { $pdo->commit(); $pdo->beginTransaction(); echo "$n…\n"; flush(); }
    }
    fclose($fh);
    if ($buf) { $neu += insertBatch($pdo, $buf); $buf = []; }
    $fortschritt[$kurz] = true;
    @file_put_contents($progressPfad, json_encode($fortschritt));
    echo $kurz . " verarbeitet (bisher $n Zeilen, " . count($fortschritt) . '/' . count($dateien) . " Dateien)\n";
}
$pdo->commit();
try { $pdo->exec('ALTER TABLE plz ENABLE KEYS'); } catch (Throwable $e) {}
echo 'FERTIG: ' . $neu . ' GB-PLZ importiert (' . $n . " Zeilen gelesen)\n";

// Härtung: nach erfolgreichem Lauf sich selbst aus dem Webroot verschieben
// (httpdocs/tools -> ../../private). Mit --bleiben abschaltbar.
if (!isset($opts['bleiben'])) {
    $zielDir = $privateDir;
    if (is_dir($zielDir) && is_writable($zielDir)) {
        $ziel = $zielDir . '/import-postal-gb.php';
        if (is_file($ziel)) { @unlink($ziel); }
        if (@rename(__FILE__, $ziel) || (@copy(__FILE__, $ziel) && @unlink(__FILE__))) {
            echo 'Skript nach ' . realpath($ziel) . " verschoben (aus dem Webroot entfernt).\n";
            echo "Vor dem naechsten Lauf erneut deployen (git pull) und nach httpdocs/tools/ kopieren.\n";
        } else {
            echo "Hinweis: Selbst-Umzug nach $zielDir fehlgeschlagen - bitte manuell verschieben.\n";
        }
    }
}
if ($neu < 1000000) {
    echo "Hinweis: zu wenige Zeilen – erwartete ~1,7 Mio. ONSPD-Zeilen; Zieldatei und Spaltenzuordnung pruefen.\n";
}

/**
 * Laedt das ONSPD-ZIP von ONSPD_URL, entpackt die CSV und gibt deren Pfad zurueck.
 * Ohne --behalten werden ZIP und CSV nach dem Lauf wieder entfernt.
 */
function onspd_holen(bool $behalten): string
{
    $ziel = '';
    foreach ([$privateDir, __DIR__ . '/../geschuetzt', sys_get_temp_dir()] as $k) {
        if (is_dir($k) && is_writable($k)) { $ziel = rtrim($k, '/') . '/onspd-gb'; break; }
    }
    if ($ziel === '') {
        fwrite(STDERR, "FEHLER: kein schreibbares Zielverzeichnis (private/ oder System-Temp)\n");
        exit(1);
    }
    if (!is_dir($ziel) && !@mkdir($ziel, 0775, true)) {
        fwrite(STDERR, "FEHLER: kann $ziel nicht anlegen\n");
        exit(1);
    }
    $zipDatei = $ziel . '/ONSPD.zip';
    echo 'Lade ' . ONSPD_URL . " ...\n";
    flush();
    $ok = false;
    if (function_exists('curl_init')) {
        $ch = curl_init(ONSPD_URL);
        $fh = @fopen($zipDatei, 'wb');
        if ($ch !== false && $fh !== false) {
            curl_setopt($ch, CURLOPT_FILE, $fh);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_FAILONERROR, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 1800);
            $ok = curl_exec($ch) === true;
            if (!$ok) { fwrite(STDERR, 'curl: ' . curl_error($ch) . "\n"); }
            curl_close($ch);
            fclose($fh);
        }
    }
    if (!$ok && ini_get('allow_url_fopen')) {
        $in = @fopen(ONSPD_URL, 'rb');
        $aus = @fopen($zipDatei, 'wb');
        if ($in !== false && $aus !== false) {
            $ok = stream_copy_to_stream($in, $aus) > 0;
        }
        if (is_resource($in)) { fclose($in); }
        if (is_resource($aus)) { fclose($aus); }
    }
    $groesse = is_file($zipDatei) ? (int) filesize($zipDatei) : 0;
    if (!$ok || $groesse < 10000000) {
        fwrite(STDERR, 'FEHLER: Download fehlgeschlagen oder zu klein (' . $groesse . " Bytes) – ONSPD_URL oben pro Release aktualisieren.\n"
            . "  Ersatz: ZIP von Hand holen (https://geoportal.statistics.gov.uk/datasets/ons-postcode-directory-latest) und --file /pfad/ONSPD.zip verwenden\n");
        exit(1);
    }
    echo 'Geladen: ' . $groesse . " Bytes\n";
    return $zipDatei;
}
