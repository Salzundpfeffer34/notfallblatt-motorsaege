#!/usr/bin/env php
<?php
/*
 * pruef-plz-coords.php – Version 2026-12-17.1
 * Koordinaten der plz-Tabelle gegen die bessere Quelle pruefen:
 *  - Offline: naechste Siedlung (feat PPL*) aus der Tabelle `orte` im selben Land.
 *  - Optional live (--live): Nominatim-Reverse der PLZ-Koordinate, Abgleich des Namens.
 * Liegt die Abweichung ueber --schwelle km (Default 3), wird die Zeile gemeldet;
 * mit --schreiben wird die PLZ-Koordinate auf die Siedlungs-Koordinate korrigiert
 * (GeoNames-PPL ist die genauere Quelle; PLZ-Mittelpunkte aus Massenimporten driften).
 *
 * Aufruf:
 *   php tools/pruef-plz-coords.php                     (nur Bericht, alle Laender)
 *   php tools/pruef-plz-coords.php --cc FR,ES           (nur diese Laender)
 *   php tools/pruef-plz-coords.php --schreiben         (Korrektur schreiben)
 *   php tools/pruef-plz-coords.php --live --limit 200   (Nominatim-Stichprobe, max 200)
 *   Optionen: --schwelle 3 (km), --limit 1000
 *
 * DB-Zugang: db-schreiben.local.php / db-lesen.local.php an denselben Stellen wie die
 * Import-Tools. Nominatim nur mit --live und Ruecksicht auf die Nutzungsbedingungen
 * (max 1 req/s, eigener User-Agent).
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit(1); }

const SKRIPT_VERSION = '2026-12-17.1';
echo 'pruef-plz-coords.php Version ' . SKRIPT_VERSION . "\n";

$opts = getopt('', ['cc:', 'schwelle:', 'limit:', 'schreiben', 'live', 'help']);
if (isset($opts['help'])) {
    echo "Aufruf: php tools/pruef-plz-coords.php [--cc FR,ES] [--schwelle 3] [--limit 1000] [--schreiben] [--live]\n";
    exit(0);
}
$ccs = [];
if (!empty($opts['cc'])) {
    foreach (explode(',', strtoupper((string) $opts['cc'])) as $c) {
        $c = strtoupper(trim($c));
        if (preg_match('/^[A-Z]{2}$/', $c)) { $ccs[] = $c; }
    }
}
$schwelle = isset($opts['schwelle']) && is_numeric($opts['schwelle']) ? (float) $opts['schwelle'] : 3.0;
$limit = isset($opts['limit']) && is_numeric($opts['limit']) ? (int) $opts['limit'] : 1000;
$schreiben = isset($opts['schreiben']);
$live = isset($opts['live']);

$privateDir = basename(__DIR__) === 'private' ? __DIR__ : __DIR__ . '/../../private';
$zusKandidaten = [
    $privateDir . '/db-schreiben.local.php',
    $privateDir . '/db-lesen.local.php',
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
    fwrite(STDERR, "FEHLER: keine Zugangsdatei gefunden (private/, ../geschuetzt, Docroot)\n");
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

$sql = 'SELECT plz, cc, name, lat, lon FROM plz WHERE lat IS NOT NULL AND lon IS NOT NULL';
$args = [];
if ($ccs) { $sql .= ' AND cc IN (' . implode(',', array_fill(0, count($ccs), '?')) . ')'; $args = $ccs; }
$sql .= ' ORDER BY cc, plz LIMIT ' . $limit;
$st = $pdo->prepare($sql);
$st->execute($args);
$rows = $st->fetchAll(PDO::FETCH_ASSOC);
echo count($rows) . " PLZ-Zeilen geprueft (Schwelle {$schwelle} km" . ($schreiben ? ', --schreiben aktiv' : ', nur Bericht') . ")\n";

$findStmt = $pdo->prepare('SELECT name, lat, lon, 6371.0 * ACOS(LEAST(1.0,
        COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon))
        + SIN(RADIANS(?)) * SIN(RADIANS(lat)))) AS distKm
    FROM orte
    WHERE cc = ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
    ORDER BY (COALESCE(feat, "") LIKE "PPL%") DESC, distKm ASC
    LIMIT 5');
$upd = $pdo->prepare('UPDATE plz SET lat = ?, lon = ? WHERE plz = ? AND cc = ?');

$abweichend = 0;
$korrigiert = 0;
$liveGeprueft = 0;
foreach ($rows as $r) {
    $lat = (float) $r['lat'];
    $lon = (float) $r['lon'];
    $dLat = 0.6;
    $dLon = 0.6 / max(0.01, cos(deg2rad($lat)));
    $findStmt->execute([$lat, $lon, $lat, $r['cc'], $lat - $dLat, $lat + $dLat, $lon - $dLon, $lon + $dLon]);
    $cand = $findStmt->fetchAll(PDO::FETCH_ASSOC);
    if (!$cand) { continue; }
    $best = $cand[0];
    $dist = (float) $best['distKm'];
    if ($dist <= $schwelle) { continue; }
    $abweichend++;
    echo 'ABWEICHUNG ' . $r['cc'] . ' ' . $r['plz'] . ' (' . $r['name'] . '): PLZ-Koordinnings ' . $lat . ',' . $lon
        . ' vs naechste Siedlung "' . $best['name'] . '" ' . round($dist, 2) . " km\n";
    if ($schreiben) {
        $upd->execute([(float) $best['lat'], (float) $best['lon'], $r['plz'], $r['cc']]);
        $korrigiert += $upd->rowCount();
        echo "  -> korrigiert auf " . $best['lat'] . ',' . $best['lon'] . " (" . $best['name'] . ")\n";
    }
    if ($live && $liveGeprueft < 200) {
        $liveGeprueft++;
        $url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=' . $lat . '&lon=' . $lon . '&accept-language=de';
        $ctx = stream_context_create(['http' => ['header' => 'User-Agent: notfallblatt-plz-check/1.0', 'timeout' => 10]]);
        $j = json_decode((string) @file_get_contents($url, false, $ctx), true);
        $disp = is_array($j) && isset($j['display_name']) ? (string) $j['display_name'] : '(keine Antwort)';
        echo "  live Nominatim-Reverse: " . mb_substr($disp, 0, 120) . "\n";
        usleep(1100000); // Nominatim: max 1 req/s
    }
}
echo "FERTIG: $abweichend abweichend (>{$schwelle} km), $korrigiert korrigiert" . ($live ? ", $liveGeprueft live geprueft" : '') . "\n";
