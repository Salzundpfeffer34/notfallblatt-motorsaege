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
 * fill-iata.php – Version 2026-12-15.3
 * iata-Spalte aus den Alternativnamen der AIRP-Einträge füllen.
 * GeoNames listet den IATA-Code als einen der kommagetrennten Namen (z. B. "ZRH").
 *
 * Neuimporte brauchen dieses Skript nicht mehr: import-geonames.php und
 * import-delta.php setzen `iata` bei AIRP direkt aus dem alternatenames-Feld
 * (nf_alt_iata()), weil die alt-Auswahl reine Kennungen inzwischen aussortiert.
 * Es bleibt als Reparatur fuer Altbestaende, in denen der Code noch in `alt` steht.
 * Aufruf (Cron/SSH): php tools/fill-iata.php   (DB-Zugang: db-schreiben.local.php oder db-lesen.local.php)
 */
// Versionsstempel: steht in der ersten Ausgabezeile. Bei jeder Aenderung
// mitziehen - tools/pruef-dateien.php vergleicht Konstante und Kopfzeile.
const SKRIPT_VERSION = '2026-12-15.3';
echo 'fill-iata.php Version ' . SKRIPT_VERSION . "\n";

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

$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);
$cols = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'")->fetchAll(PDO::FETCH_COLUMN);
if (!in_array('iata', array_map('strtolower', $cols ?: []))) { echo "Spalte iata fehlt – zuerst importieren\n"; exit(1); }

$rows = $pdo->query("SELECT geonameid, alt FROM orte WHERE feat = 'AIRP' AND (iata IS NULL OR iata = '')")->fetchAll(PDO::FETCH_ASSOC);
echo count($rows) . " AIRP-Eintraege ohne iata\n";
$stmt = $pdo->prepare('UPDATE orte SET iata = ? WHERE geonameid = ?');
$n = 0;
foreach ($rows as $r) {
    foreach (explode(',', (string) $r['alt']) as $a) {
        $a = strtoupper(trim($a));
        if (preg_match('/^[A-Z]{3}$/', $a)) { $stmt->execute([$a, (int) $r['geonameid']]); $n++; break; }
    }
}
echo "FERTIG: $n iata-Codes gesetzt (z. B. ZRH)\n";
