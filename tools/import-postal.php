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
 * import-postal.php – Version 2026-12-16.1
 * GeoNames Postal Codes (allCountries.zip -> allCountries.txt) in Tabelle `plz`.
 * Quelle: https://download.geonames.org/export/zip/allCountries.zip  (CC BY 4.0)
 * Aufruf:
 *   php tools/import-postal.php --holen                (laedt allCountries.zip, entpackt, importiert)
 *   php tools/import-postal.php --holen --behalten     (Dateien danach liegen lassen)
 *   php tools/import-postal.php --file /pfad/allCountries.txt   (nur importieren)
 *
 * In Plesk als geplante Aufgabe vom Typ "PHP-Skript ausfuehren": Skriptpfad
 * httpdocs/tools/import-postal.php, Argumente --holen. Download und Entpacken
 * macht das Skript selbst - es braucht also kein curl, unzip oder rm in der
 * Aufgabenzeile (die Zeile bleibt dadurch kurz und ohne Shell-Fallstricke).
 * Zielverzeichnis in dieser Reihenfolge: ../../private (ausserhalb des Web-Roots),
 * ../geschuetzt (frueher ../private), System-Temp; --behalten laesst ZIP und
 * Textdatei dort liegen.
 * DB-Zugang: db-schreiben.local.php (Schreib-User) oder db-lesen.local.php, gesucht an sechs Stellen.
 */
// Versionsstempel: steht in der ersten Ausgabezeile. Bei jeder Aenderung
// mitziehen - tools/pruef-dateien.php vergleicht Konstante und Kopfzeile.
const SKRIPT_VERSION = '2026-12-16.1';
echo 'import-postal.php Version ' . SKRIPT_VERSION . "\n";

$opts = getopt('', ['file:', 'holen', 'behalten', 'help']);
$hatFile = !empty($opts['file']);
$hatHolen = isset($opts['holen']);
if (isset($opts['help']) || (!$hatFile && !$hatHolen)) {
    echo "Aufruf: php tools/import-postal.php --holen [--behalten]\n"
        . "        php tools/import-postal.php --file /pfad/allCountries.txt\n";
    exit(!$hatFile && !$hatHolen ? 2 : 0);
}
$file = $hatFile ? (string) $opts['file'] : postal_holen(isset($opts['behalten']));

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
$pdo->exec('TRUNCATE TABLE plz');
$stmt = $pdo->prepare('INSERT IGNORE INTO plz (plz, cc, name, admin1, lat, lon) VALUES (?,?,?,?,?,?)');
$fh = fopen($file, 'r');
if (!$fh) { fwrite(STDERR, "nicht lesbar: $file\n"); exit(1); }
$pdo->beginTransaction();
$n = 0;
$neu = 0;
while (($line = fgets($fh)) !== false) {
    $p = explode("\t", rtrim($line, "\n"));
    // GeoNames Postal-Codes-Spalten: 0 Land, 1 PLZ, 2 Ort, 3 admin1, 4 admin1-Code,
    // 5 admin2, 6 admin2-Code, 7 admin3, 8 admin3-Code, 9 lat, 10 lon, 11 Genauigkeit.
    // Reihenfolge muss zur Spaltenliste oben passen (plz, cc, name, admin1, lat, lon) -
    // vertauscht landet der Ländercode in `plz` und die PLZ abgeschnitten in `cc CHAR(2)`,
    // dann kollabiert der Primaerschluessel (plz, cc) auf wenige Zeilen.
    if (count($p) < 11) { continue; }
    $admin1 = trim((string) ($p[3] ?? ''));
    $stmt->execute([
        strtoupper(trim((string) $p[1])),
        strtoupper(trim((string) $p[0])),
        trim((string) $p[2]),
        $admin1 === '' ? null : $admin1,
        (float) $p[9],
        (float) $p[10],
    ]);
    $neu += $stmt->rowCount();
    if (++$n % 10000 === 0) { $pdo->commit(); $pdo->beginTransaction(); echo "$n…\n"; }
}
$pdo->commit();
fclose($fh);
echo 'FERTIG: ' . $neu . ' PLZ importiert (' . $n . " Zeilen gelesen, Rest Dubletten je PLZ/Land)\n";
if ($neu < 100000) {
    echo "Hinweis: das sind zu wenige Zeilen - Zieldatei und Spaltenzuordnung pruefen.\n";
}

/**
 * Laedt allCountries.zip von GeoNames, entpackt die .txt und gibt deren Pfad zurueck.
 * Ohne --behalten werden ZIP und Textdatei nach dem Lauf wieder entfernt
 * (register_shutdown_function, laeuft auch bei exit()/Fehler).
 */
function postal_holen(bool $behalten): string
{
    $url = 'https://download.geonames.org/export/zip/allCountries.zip';
    $ziel = '';
    foreach ([__DIR__ . '/../../private', __DIR__ . '/../geschuetzt', sys_get_temp_dir()] as $k) {
        if (is_dir($k) && is_writable($k)) { $ziel = rtrim($k, '/') . '/postal'; break; }
    }
    if ($ziel === '') {
        fwrite(STDERR, "FEHLER: kein schreibbares Zielverzeichnis (private/ oder System-Temp)\n");
        exit(1);
    }
    if (!is_dir($ziel) && !@mkdir($ziel, 0775, true)) {
        fwrite(STDERR, "FEHLER: kann $ziel nicht anlegen\n");
        exit(1);
    }
    $zipDatei = $ziel . '/allCountries.zip';
    echo 'Lade ' . $url . " ...\n";
    flush();
    $ok = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $fh = @fopen($zipDatei, 'wb');
        if ($ch !== false && $fh !== false) {
            curl_setopt($ch, CURLOPT_FILE, $fh);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_FAILONERROR, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 600);
            $ok = curl_exec($ch) === true;
            if (!$ok) { fwrite(STDERR, 'curl: ' . curl_error($ch) . "\n"); }
            curl_close($ch);
            fclose($fh);
        }
    }
    if (!$ok && ini_get('allow_url_fopen')) {
        $in = @fopen($url, 'rb');
        $aus = @fopen($zipDatei, 'wb');
        if ($in !== false && $aus !== false) {
            $ok = stream_copy_to_stream($in, $aus) > 0;
        }
        if (is_resource($in)) { fclose($in); }
        if (is_resource($aus)) { fclose($aus); }
    }
    $groesse = is_file($zipDatei) ? (int) filesize($zipDatei) : 0;
    if (!$ok || $groesse < 1000000) {
        fwrite(STDERR, 'FEHLER: Download fehlgeschlagen oder zu klein (' . $groesse . " Bytes)\n"
            . "  Ersatz: ZIP von Hand holen und --file /pfad/allCountries.txt verwenden\n");
        exit(1);
    }
    echo 'Geladen: ' . $groesse . " Bytes\n";
    if (!class_exists('ZipArchive')) {
        fwrite(STDERR, "FEHLER: ZipArchive fehlt - bitte entpacken und --file verwenden\n");
        exit(1);
    }
    $zip = new ZipArchive();
    if ($zip->open($zipDatei) !== true) {
        fwrite(STDERR, "FEHLER: kann $zipDatei nicht oeffnen\n");
        exit(1);
    }
    $treffer = '';
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = (string) $zip->getNameIndex($i);
        if (substr($name, -4) === '.txt') { $treffer = $name; break; }
    }
    if ($treffer === '') {
        fwrite(STDERR, "FEHLER: keine .txt im Archiv\n");
        exit(1);
    }
    if (!$zip->extractTo($ziel, $treffer)) {
        fwrite(STDERR, "FEHLER: entpacken fehlgeschlagen ($treffer)\n");
        exit(1);
    }
    $zip->close();
    $txt = $ziel . '/' . basename($treffer);
    echo 'Entpackt: ' . $txt . ' (' . (is_file($txt) ? filesize($txt) : '?') . " Bytes)\n";
    flush();
    if (!$behalten) {
        @unlink($zipDatei);
        register_shutdown_function(function () use ($txt) {
            @unlink($txt);
            @rmdir(dirname($txt));
        });
    }
    return $txt;
}
