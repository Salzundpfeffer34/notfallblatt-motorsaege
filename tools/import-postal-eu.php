#!/usr/bin/env php
<?php
/*
 * import-postal-eu.php – Version 2026-12-17.1
 * Amtliche Postleitzahlen für CH (und AT) in die Tabelle `plz` nachfuehren.
 * GeoNames postalCodes deckt CH/AT nur lueckenhaft ab (CH: 4-stellige PLZ mit
 * Ortsangaben, aber ohne saubere Zuordnung; AT aehnlich).
 *
 * FR-Quelle (--holen): La Poste "Base officielle des codes postaux" (Hexasmal) als CSV.
 * ES (Correos, Formular-Download), BE (data.gov.be / bpost) und NL (PDOK PC4, Atom-ZIP):
 *   als CSV/JSON per --file; Spalten werden per Kopfzeile erkannt
 *   (plz/zip/cp/code_postal, ort/gemeinde/name/commune, lat, lon; Koordinaten fehlen
 *   manchmal -> NULL, bestehende GeoNames-Koordinaten bleiben via Upsert erhalten).
 *
 * Aufruf:
 *   php tools/import-postal-eu.php --land ch --holen            (CH, Download)
 *   php tools/import-postal-eu.php --land at --file PLZ.csv    (AT, manuell geladen)
 *   Optionen: --behalten (Download liegen lassen), --bleiben (kein Selbst-Umzug)
 *
 * Import: DELETE nur des gewaehlten Landes (cc), dann INSERT IGNORE paketweise (kleine
 * Tabellen, daher kompletter Neuaufbau pro Lauf). Nach ERFOLGREICHEM Lauf verschiebt sich
 * das Skript selbst nach ../../private/ (aus dem Webroot), wie import-postal-gb.php.
 *
 * DB-Zugang: db-schreiben.local.php / db-lesen.local.php an denselben sechs Stellen.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit(1); }

const SKRIPT_VERSION = '2026-12-17.1';
const FR_URL = 'https://datanova.laposte.fr/data-fair/api/v1/datasets/laposte-hexasmal/metadata-attachments/base-officielle-codes-postaux.csv'; // La Poste: Base officielle des codes postaux
echo 'import-postal-eu.php Version ' . SKRIPT_VERSION . "\n";

$opts = getopt('', ['land:', 'file:', 'holen', 'behalten', 'bleiben', 'help']);
$land = strtolower((string) ($opts['land'] ?? 'fr'));
if (!in_array($land, ['fr', 'es', 'be', 'nl'], true)) { fwrite(STDERR, "FEHLER: --land fr|es|be|nl\n"); exit(2); }
$cc = strtoupper($land);
$hatFile = !empty($opts['file']);
$hatHolen = isset($opts['holen']);
if (isset($opts['help']) || (!$hatFile && !$hatHolen)) {
    echo "Aufruf: php tools/import-postal-eu.php --land ch --holen [--behalten] [--bleiben]\n"
       . "        php tools/import-postal-eu.php --land at --file /pfad/PLZ.csv|PLZ.json [--bleiben]\n"
       . "        --bleiben: Skript nach dem Lauf NICHT aus dem Webroot verschieben\n";
    exit(!$hatFile && !$hatHolen ? 2 : 0);
}
if ($hatHolen && $land !== 'fr') { fwrite(STDERR, "FEHLER: --holen gibt es nur fuer FR (es/be/nl bitte als --file)\n"); exit(2); }

// Schreib-Zugang: db-schreiben.local.php bevorzugt, sonst db-lesen.local.php.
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
    fwrite(STDERR, "FEHLER: keine Zugangsdatei gefunden (private/, ../geschuetzt, Docroot) – siehe tools/pruef-umgebung.php\n");
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

$file = $hatFile ? (string) $opts['file'] : fr_holen(isset($opts['behalten']));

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
try { $pdo->exec('ALTER TABLE plz ADD KEY idx_cc_latlon (cc, lat, lon)'); } catch (Throwable $e) { /* existiert bereits */ }

// Upsert statt DELETE: bestehende Koordinaten (z. B. aus dem GeoNames-Import) bleiben
// erhalten, wenn die neue CSV keine liefert (COALESCE). Namen/admin1 werden aktualisiert.
echo "Importiere $file (Upsert, bestehende $cc-Koordinaten bleiben erhalten) ...\n";

// Eingabe laden: .json (Array of Objects oder GeoJSON FeatureCollection) oder CSV.
$header = null;
$jsonLines = null;
if (preg_match('/\.json$/i', $file)) {
    $raw = (string) @file_get_contents($file);
    $j = json_decode($raw, true);
    if (!is_array($j)) { fwrite(STDERR, "FEHLER: $file ist kein valides JSON\n"); exit(1); }
    if (isset($j['features'])) {  // GeoJSON
        $recs = [];
        foreach ($j['features'] as $ft) {
            $r = is_array($ft['properties'] ?? null) ? $ft['properties'] : [];
            if (isset($ft['geometry']['coordinates'])) { $r['lon'] = $ft['geometry']['coordinates'][0]; $r['lat'] = $ft['geometry']['coordinates'][1]; }
            $recs[] = $r;
        }
        $j = $recs;
    }
    if (!isset($j[0]) || !is_array($j[0])) {
        // kein nacktes Array: erstes Unter-Array von Objekten suchen (z. B. {"data": [...]})
        foreach ($j as $v) {
            if (is_array($v) && isset($v[0]) && is_array($v[0])) { $j = $v; break; }
        }
    }
    if (!isset($j[0]) || !is_array($j[0])) { fwrite(STDERR, "FEHLER: JSON in $file enthaelt kein Array von Objekten\n"); exit(1); }
    $header = array_keys($j[0]);
    $jsonLines = array_map(function ($r) use ($header) {
        $out = [];
        foreach ($header as $h) { $out[] = $r[$h] ?? null; }
        return $out;
    }, $j);
} else {
    $fh = fopen($file, 'r');
    if (!$fh) { fwrite(STDERR, "nicht lesbar: $file\n"); exit(1); }
    // Kopfzeile: #-Kommentarzeilen ueberspringen, dann Spalten per Namen finden.
    while (($line = fgets($fh)) !== false) {
        if (substr(ltrim($line), 0, 1) === '#') { continue; }
        $tmp = rtrim($line, "\r\n");
        $header = str_getcsv($tmp, (substr_count($tmp, ';') > substr_count($tmp, ',')) ? ';' : ',');
        break;
    }
    if (!$header) { fwrite(STDERR, "FEHLER: keine Kopfzeile in $file\n"); exit(1); }
}
$col = array_change_key_case(array_flip(array_map('trim', $header)), CASE_LOWER);
function spalte(array $col, array $namen): int {
    foreach ($namen as $n) { if (isset($col[$n])) { return $col[$n]; } }
    return -1;
}
$iPlz  = spalte($col, ['plz', 'zip', 'pcds', 'postcode', 'code_postal', 'codigo_postal', 'cp', 'postal_code', 'code postal']);
$iName = spalte($col, ['post_district', 'ort', 'gemeinde', 'town', 'city', 'name', 'ortschaft', 'commune', 'ville', 'localite', 'municipality', 'municipio', 'gemeente']);
$iLat  = spalte($col, ['lat', 'latitude']);
$iLon  = spalte($col, ['lng', 'lon', 'long', 'longitude']);
$iCc   = spalte($col, ['country_code', 'cc', 'land']);
$iAdm1 = spalte($col, ['region', 'kanton', 'admin1', 'bundesland', 'admin1_code', 'departement', 'province', 'gewest', 'region_code']);
if ($iPlz < 0) {
    fwrite(STDERR, "FEHLER: keine PLZ-Spalte in $file – Spalten: " . implode(',', $header) . "\n");
    exit(1);
}

$pdo->beginTransaction();
$n = 0;
$neu = 0;
$buf = [];
while ($jsonLines !== null ? ($line = array_shift($jsonLines)) !== null : (($line = fgetcsv($fh)) !== false)) {
    $n++;
    $plz = strtoupper(preg_replace('/[^0-9A-Za-z -]/', '', trim((string) ($line[$iPlz] ?? ''))));
    if ($plz === '' || strlen($plz) > 12) { continue; }
    if ($iCc >= 0) {
        $rowCc = strtoupper(trim((string) ($line[$iCc] ?? '')));
        if ($rowCc !== '' && $rowCc !== $cc) { continue; }  // z. B. LI-Zeilen bei CH herausfiltern
    }
    $name = $iName >= 0 ? trim((string) ($line[$iName] ?? '')) : '';
    if ($name === '') { $name = $cc; }
    $admin1 = $iAdm1 >= 0 ? trim((string) ($line[$iAdm1] ?? '')) : null;
    if ($admin1 !== null && strlen($admin1) > 20) { $admin1 = substr($admin1, 0, 20); }
    $lat = $iLat >= 0 && is_numeric($line[$iLat] ?? null) ? (float) $line[$iLat] : null;
    $lon = $iLon >= 0 && is_numeric($line[$iLon] ?? null) ? (float) $line[$iLon] : null;
    if ($lat !== null && (abs($lat) > 90.0 || abs($lon) > 180.0)) { $lat = null; $lon = null; }
    $buf[] = [$plz, $cc, $name, $admin1, $lat, $lon];
    if (count($buf) >= 5000) {
        $vals = []; $params = [];
        foreach ($buf as $r) { $vals[] = '(?,?,?,?,?,?)'; foreach ($r as $v) { $params[] = $v; } }
        $st = $pdo->prepare('INSERT INTO plz (plz, cc, name, admin1, lat, lon) VALUES ' . implode(',', $vals) . '
            ON DUPLICATE KEY UPDATE name=VALUES(name), admin1=VALUES(admin1),
              lat=COALESCE(plz.lat, VALUES(lat)), lon=COALESCE(plz.lon, VALUES(lon))');
        $st->execute($params);
        $neu += $st->rowCount();
        $buf = [];
    }
}
if ($buf) {
    $vals = []; $params = [];
    foreach ($buf as $r) { $vals[] = '(?,?,?,?,?,?)'; foreach ($r as $v) { $params[] = $v; } }
    $st = $pdo->prepare('INSERT INTO plz (plz, cc, name, admin1, lat, lon) VALUES ' . implode(',', $vals) . '
        ON DUPLICATE KEY UPDATE name=VALUES(name), admin1=VALUES(admin1),
          lat=COALESCE(plz.lat, VALUES(lat)), lon=COALESCE(plz.lon, VALUES(lon))');
    $st->execute($params);
    $neu += $st->rowCount();
}
$pdo->commit();
if (isset($fh) && is_resource($fh)) { fclose($fh); }
echo 'FERTIG: ' . $neu . ' ' . $cc . '-PLZ importiert (' . $n . " Zeilen gelesen)\n";
if ($neu < 1000) {
    echo "Hinweis: zu wenige Zeilen – Zieldatei und Spaltenzuordnung pruefen.\n";
}

// Härtung: nach erfolgreichem Lauf sich selbst aus dem Webroot verschieben (wie import-postal-gb.php).
if (!isset($opts['bleiben'])) {
    $zielDir = $privateDir;
    if (is_dir($zielDir) && is_writable($zielDir)) {
        $ziel = $zielDir . '/import-postal-eu.php';
        if (is_file($ziel)) { @unlink($ziel); }
        if (@rename(__FILE__, $ziel) || (@copy(__FILE__, $ziel) && @unlink(__FILE__))) {
            echo 'Skript nach ' . realpath($ziel) . " verschoben (aus dem Webroot entfernt).\n";
        }
    }
}

/**
 * Laedt die CH-PLZ-CSV von FR_URL (weekly Mirror von post.ch pr_main).
 * Ohne --behalten wird die Datei nach dem Lauf entfernt.
 */
function fr_holen(bool $behalten): string
{
    $zielDir = '';
    foreach ([$privateDir, __DIR__ . '/../geschuetzt', sys_get_temp_dir()] as $k) {
        if (is_dir($k) && is_writable($k)) { $zielDir = rtrim($k, '/') . '/plz-' . strtolower($land); break; }
    }
    if ($zielDir === '' || (!is_dir($zielDir) && !@mkdir($zielDir, 0775, true))) {
        fwrite(STDERR, "FEHLER: kein schreibbares Zielverzeichnis\n");
        exit(1);
    }
    $csv = $zielDir . '/hexasmal.csv';
    echo 'Lade ' . FR_URL . " ...\n";
    $ok = false;
    if (function_exists('curl_init')) {
        $ch = curl_init(FR_URL);
        $fh = @fopen($csv, 'wb');
        if ($ch !== false && $fh !== false) {
            curl_setopt($ch, CURLOPT_FILE, $fh);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_FAILONERROR, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 300);
            $ok = curl_exec($ch) === true;
            curl_close($ch);
            fclose($fh);
        }
    }
    if (!$ok && ini_get('allow_url_fopen')) {
        $in = @fopen(FR_URL, 'rb');
        $aus = @fopen($csv, 'wb');
        if ($in !== false && $aus !== false) { $ok = stream_copy_to_stream($in, $aus) > 0; }
        if (is_resource($in)) { fclose($in); }
        if (is_resource($aus)) { fclose($aus); }
    }
    if (!$ok || !is_file($csv) || filesize($csv) < 10000) {
        fwrite(STDERR, "FEHLER: Download fehlgeschlagen – Ersatz: CSV von Hand holen und --file verwenden\n");
        exit(1);
    }
    echo 'Geladen: ' . filesize($csv) . " Bytes\n";
    if (!$behalten) {
        register_shutdown_function(function () use ($csv, $zielDir) { @unlink($csv); @rmdir($zielDir); });
    }
    return $csv;
}
