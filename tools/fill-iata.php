#!/usr/bin/env php
<?php
/*
 * fill-iata.php – iata-Spalte aus den Alternativnamen der AIRP-Einträge füllen.
 * GeoNames listet den IATA-Code als einen der kommagetrennten Namen (z. B. "ZRH").
 *
 * Neuimporte brauchen dieses Skript nicht mehr: import-geonames.php und
 * import-delta.php setzen `iata` bei AIRP direkt aus dem alternatenames-Feld
 * (nf_alt_iata()), weil die alt-Auswahl reine Kennungen inzwischen aussortiert.
 * Es bleibt als Reparatur fuer Altbestaende, in denen der Code noch in `alt` steht.
 * Aufruf (Cron/SSH): php tools/fill-iata.php   (DB-Zugang aus ort-db.local.php)
 */
// Import-/Admin-Credentials bevorzugt aus import.local.php (Admin-User, in .gitignore), sonst ort-db.local.php
if (is_file(__DIR__ . '/../import.local.php')) { require __DIR__ . '/../import.local.php'; }
if (is_file(__DIR__ . '/../ort-db.local.php')) { require __DIR__ . '/../ort-db.local.php'; }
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
