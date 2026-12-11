<?php
declare(strict_types=1);

/*
 * ort-db.php – naechster Ort im Umkreis aus MySQL/MariaDB (Haversine).
 *
 * Aufruf (nur same-origin, von sonne-mond.html / koordinaten):
 *   ort-db.php?lat=47.3779&lon=8.5403&maxkm=60
 *   -> 200 JSON {"name":"Zuerich","lat":47.377,"lon":8.542,"cc":"CH","distKm":0.16,"dem":457}
 *      (dem = Meereshoehe in m; null wenn unbekannt, Sentinel -9999 oder Schema ohne dem-Spalte)
 *   -> 404 JSON {"error":"..."} wenn kein Ort im Umkreis
 *   ort-db.php?q=zurich           -> Namenssuche (sucht auch in alt = Alternativnamen)
 *   -> 200 JSON [{"name":"Zürich","lat":47.3769,"lon":8.5417,"cc":"CH","dem":429,"alt":"Zurich,Zurigo"}, ...]
 *      (max. 10 Treffer; exakte/Praefix-Treffer zuerst; dem/alt nur wenn die Spalten existieren)
 *   ort-db.php?count=1  -> 200 JSON {"count":446583} (Kontrolle nach dem Import, 1 h gecacht)
 *   -> 400/500 JSON {"error":"..."} bei falschen Parametern / DB-Fehler
 *
 * Setup: ort-db.sql in eine MySQL/MariaDB-Datenbank importieren, dann Zugangsdaten
 * eintragen – empfohlen via ort-db.local.php AUF DEM SERVER (Plesk-Dateimanager/FTP/SSH;
 * liegt in .gitignore und wird bei Git-Deploys weder ueberschrieben noch committet):
 *   <?php
 *   define('DB_HOST', 'localhost');
 *   define('DB_NAME', 'fmueller_notfallblatt');
 *   define('DB_USER', 'fmueller_notfallblatt');
 *   define('DB_PASS', 'passwort');
 * Danach einmalig ort-db-index.sql einspielen (idx_lat_lon fuer die Umkreissuche).
 * Ohne PHP/MySQL (z. B. GitHub Pages) antwortet die Datei nicht – sonne-mond.html
 * faellt dann auf die lokale js/ort-db.js zurueck (Offline-Fallback).
 *
 * Umkreissuche: Bounding-Box auf (lat, lon) mit idx_lat_lon, Haversine-Feinschliff,
 * ORDER BY distKm LIMIT 1. Bewusst KEIN Geohash-Vorfilter mehr: eine einzelne
 * gh-Zelle (gh4 ca. 39x20 km) ist kleiner als der Suchradius und verliert Treffer
 * im Nachbarfeld, an der Zellgrenze auch den naechsten Ort. Am 180. Laengengrad
 * wird die Box in zwei Bereiche geteilt.
 *
 * Stabilitaet: Connect-/Read-Timeout, set_time_limit, display_errors aus (JSON bleibt
 * parsebar), Schema-Erkennung 1x pro Request (mit APCu DB_SCHEMA_TTL Sekunden),
 * Namenssuche ohne OR-Scan ueber die unindizierte alt-Spalte, COUNT(*) gecacht.
 *
 * Haertung: prepared statements (PDO), Parameter-Validierung, nosniff/CSP/no-store,
 * JSON-Ausgabe mit UNESCAPED_UNICODE, Logs nur mit SQLSTATE (nie Koordinaten).
 */

if (is_file(__DIR__ . '/ort-db.local.php')) {
    require __DIR__ . '/ort-db.local.php';
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }
const DEFAULT_MAXKM = 60.0;
const MAX_MAXKM = 500.0;
const DB_DEM_UNKNOWN = -9999;
const DB_CONNECT_TIMEOUT = 3;
const DB_READ_TIMEOUT = 5;
const DB_SCHEMA_TTL = 600;
const DB_COUNT_TTL = 3600;
const DB_TIME_LIMIT = 6;

// Warnungen duerfen die JSON-Antwort nicht verunreinigen; harte Zeitgrenze, damit
// kein PHP-Worker an einer haengenden Abfrage festhaengt (der Client bricht nach 4 s ab).
@ini_set('display_errors', '0');
@set_time_limit(DB_TIME_LIMIT);

function ortDbHeaders(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'");
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
}

function ortDbOut(int $code, array $payload): void
{
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function ortDbFail(int $code, string $msg): void
{
    ortDbOut($code, ['error' => $msg]);
}

// Nur Klassentyp + SQLSTATE loggen – nie Koordinaten, Host oder Zugangsdaten.
function ortDbLog(Throwable $e): void
{
    $code = $e instanceof PDOException ? (string) $e->getCode() : '';
    @error_log('ort-db: ' . get_class($e) . ($code !== '' ? ' SQLSTATE ' . $code : ''));
}

// Kleiner Cache (APCu, falls vorhanden) fuer Schema und COUNT(*) – spart auf
// Shared Hosting Metadaten- und Zaehlabfragen ueber Millionen Zeilen.
function ortDbCacheGet(string $key)
{
    if (!function_exists('apcu_fetch')) { return null; }
    $ok = false;
    $value = apcu_fetch('ortdb:' . $key, $ok);
    return $ok ? $value : null;
}

function ortDbCacheSet(string $key, $value, int $ttl): void
{
    if (function_exists('apcu_store')) { @apcu_store('ortdb:' . $key, $value, $ttl); }
}

function normQuery(string $q): string
{
    $s = function_exists('iconv') ? @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $q) : $q;
    if ($s === false) { $s = $q; }
    $s = strtolower($s);
    $s = preg_replace('/[^a-z0-9 ]+/', ' ', $s);
    return trim(preg_replace('/\s+/', ' ', $s));
}

// Spalten einmal pro Request ermitteln (frueher zwei INFORMATION_SCHEMA-Abfragen)
// und mit APCu DB_SCHEMA_TTL Sekunden zwischenspeichern.
function ortDbSchema(PDO $pdo): array
{
    static $schema = null;
    if ($schema !== null) { return $schema; }
    $cached = ortDbCacheGet('schema');
    if (is_array($cached)) {
        $schema = $cached;
        return $schema;
    }
    $found = [];
    try {
        $cols = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'")->fetchAll(PDO::FETCH_COLUMN);
        foreach (($cols ?: []) as $c) { $found[strtolower((string) $c)] = true; }
        ortDbCacheSet('schema', $found, DB_SCHEMA_TTL);
    } catch (Throwable $e) {
        ortDbLog($e);
    }
    $schema = [
        'norm' => isset($found['norm']),
        'alt' => isset($found['alt']),
        'dem' => isset($found['dem']),
        'lastmod' => isset($found['lastmod']),
    ];
    return $schema;
}

// dem = -9999 ist in den Daten das "Hoehe unbekannt"-Sentinel (ca. 700 Zeilen).
function ortDbDem($value): ?int
{
    if ($value === null) { return null; }
    $dem = (int) $value;
    return $dem === DB_DEM_UNKNOWN ? null : $dem;
}

// Umschliessendes Rechteck des Suchradius, am 180. Laengengrad in zwei Teile.
// Rueckgabe: Liste von [latMin, latMax, lonMin, lonMax].
function ortDbBbox(float $lat, float $lon, float $maxkm): array
{
    $dLat = $maxkm / 111.0;
    $dLon = $maxkm / (111.0 * max(0.01, cos(deg2rad($lat))));
    $latMin = max(-90.0, $lat - $dLat);
    $latMax = min(90.0, $lat + $dLat);
    $lonMin = $lon - $dLon;
    $lonMax = $lon + $dLon;
    $cand = [];
    if ($lonMin < -180.0) {
        $cand[] = [$latMin, $latMax, -180.0, min(180.0, $lonMax)];
        $cand[] = [$latMin, $latMax, max(-180.0, $lonMin + 360.0), 180.0];
    } elseif ($lonMax > 180.0) {
        $cand[] = [$latMin, $latMax, max(-180.0, $lonMin), 180.0];
        $cand[] = [$latMin, $latMax, -180.0, min(180.0, $lonMax - 360.0)];
    } else {
        $cand[] = [$latMin, $latMax, $lonMin, $lonMax];
    }
    $out = [];
    foreach ($cand as $r) {
        if ($r[0] >= $r[1] || $r[2] >= $r[3]) { continue; }
        $key = implode('|', array_map(static function (float $v): string { return (string) round($v, 6); }, $r));
        if (!isset($out[$key])) { $out[$key] = $r; }
    }
    return $out ? array_values($out) : [[$latMin, $latMax, $lonMin, $lonMax]];
}

function ortDbConnect(): PDO
{
    $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
    $opts = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => DB_CONNECT_TIMEOUT,
    ];
    if (defined('PDO::MYSQL_ATTR_READ_TIMEOUT')) {
        $opts[constant('PDO::MYSQL_ATTR_READ_TIMEOUT')] = DB_READ_TIMEOUT;
    }
    return new PDO($dsn, DB_USER, DB_PASS, $opts);
}

ortDbHeaders();

// Namenssuche: ort-db.php?q=begriff (sucht in name/norm und – falls vorhanden – alt)
if (isset($_GET['q'])) {
    $q = trim((string) $_GET['q']);
    $q = preg_replace('/[\x00-\x1F\x7F]/u', '', $q) ?? '';
    if ($q === '' || mb_strlen($q) > 80) {
        ortDbFail(400, 'Parameter q fehlt oder ist ungueltig (1-80 Zeichen).');
    }
    try {
        $pdo = ortDbConnect();
    } catch (Throwable $e) {
        ortDbLog($e);
        ortDbFail(500, 'Datenbank nicht erreichbar (DB_* in ort-db.php anpassen + ort-db.sql importieren).');
    }
    $schema = ortDbSchema($pdo);
    $hasAlt = $schema['alt'];
    $hasNorm = $schema['norm'];
    $demSel = $schema['dem'] ? 'dem' : 'CAST(NULL AS SIGNED)';
    $altSel = $hasAlt ? 'alt' : "CAST('' AS CHAR(255))";
    $esc = function (string $s): string { return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $s); };
    $sel = 'SELECT name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $altSel . ' AS alt FROM orte WHERE ';
    $rows = [];
    try {
        if ($hasNorm) {
            // Indexierte Praefix-Suche ueber norm (idx_norm). Bewusst ohne OR:
            // ein OR auf die unindizierte alt-Spalte wuerde die ganze Tabelle scannen.
            $nq = normQuery($q);
            $stmt = $pdo->prepare($sel . 'norm LIKE ? ESCAPE ? ORDER BY (norm = ?) DESC, (name = ?) DESC, name LIMIT 10');
            $stmt->execute([$esc($nq) . '%', '!', $nq, $q]);
        } else {
            $stmt = $pdo->prepare($sel . 'name LIKE ? ESCAPE ? ORDER BY (name = ?) DESC, (name LIKE ?) DESC, name LIMIT 10');
            $stmt->execute(['%' . $esc($q) . '%', '!', $q, $esc($q) . '%']);
        }
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    } catch (Throwable $e) {
        ortDbLog($e);
        ortDbFail(500, 'Abfrage fehlgeschlagen.');
    }
    // Alternativnamen nur als Ergaenzung, wenn die indizierte Suche zu wenig liefert.
    if ($hasAlt && count($rows) < 10) {
        try {
            $stmt = $pdo->prepare($sel . 'alt LIKE ? ESCAPE ? ORDER BY name LIMIT 10');
            $stmt->execute(['%' . $esc($q) . '%', '!']);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $altRow) {
                $dup = false;
                foreach ($rows as $row) {
                    if ((string) $row['name'] === (string) $altRow['name'] && (float) $row['lat'] === (float) $altRow['lat']) {
                        $dup = true;
                        break;
                    }
                }
                if (!$dup) { $rows[] = $altRow; }
                if (count($rows) >= 10) { break; }
            }
        } catch (Throwable $e) {
            ortDbLog($e);
        }
    }
    $out = [];
    foreach ($rows as $r) {
        $out[] = [
            'name' => (string) $r['name'],
            'lat' => (float) $r['lat'],
            'lon' => (float) $r['lon'],
            'cc' => (string) $r['cc'],
            'dem' => ortDbDem($r['dem']),
            'alt' => (string) ($r['alt'] ?? ''),
        ];
    }
    ortDbOut(200, $out);
}

try {
    $pdo = ortDbConnect();
} catch (Throwable $e) {
    ortDbLog($e);
    ortDbFail(500, 'Datenbank nicht erreichbar (DB_* in ort-db.php anpassen + ort-db.sql importieren).');
}

// Import-Kontrolle: ort-db.php?count=1 (vor der lat/lon-Validierung, damit count=1 ohne Koordinaten klappt)
if (isset($_GET['count'])) {
    $cached = ortDbCacheGet('count');
    if (is_int($cached)) {
        ortDbOut(200, ['count' => $cached]);
    }
    try {
        $c = (int) $pdo->query('SELECT COUNT(*) FROM orte')->fetchColumn();
        ortDbCacheSet('count', $c, DB_COUNT_TTL);
        ortDbOut(200, ['count' => $c]);
    } catch (Throwable $e) {
        ortDbLog($e);
        ortDbFail(500, 'Tabelle orte fehlt – ort-db.sql importieren.');
    }
}

// Parameter validieren
$rawLat = $_GET['lat'] ?? null;
$rawLon = $_GET['lon'] ?? null;
$lat = is_numeric($rawLat) ? (float) $rawLat : null;
$lon = is_numeric($rawLon) ? (float) $rawLon : null;
if ($lat === null || $lon === null || abs($lat) > 90.0 || abs($lon) > 180.0) {
    ortDbFail(400, 'Parameter lat/lon fehlen oder sind ungueltig (lat +-90, lon +-180).');
}
$maxkm = DEFAULT_MAXKM;
if (isset($_GET['maxkm']) && is_numeric($_GET['maxkm'])) {
    $maxkm = (float) $_GET['maxkm'];
    if ($maxkm < 1.0 || $maxkm > MAX_MAXKM) {
        ortDbFail(400, 'maxkm muss zwischen 1 und ' . MAX_MAXKM . ' liegen.');
    }
}

$schema = ortDbSchema($pdo);
$demSel = $schema['dem'] ? 'dem' : 'CAST(NULL AS SIGNED)';
$lastmodSel = $schema['lastmod'] ? 'lastmod' : 'CAST(NULL AS DATE)';

$haversine = '6371.0 * ACOS(LEAST(1.0,
            COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon))
            + SIN(RADIANS(?)) * SIN(RADIANS(lat))
          )) AS distKm';

// Bounding-Box als Vorfilter (idx_lat_lon, siehe ort-db-index.sql), dann Haversine
// (6371 km Erdradius) als Feinschliff. Kein Geohash-Vorfilter: eine gh-Zelle ist
// kleiner als der Suchradius und verliert Treffer im Nachbarfeld.
$ranges = ortDbBbox($lat, $lon, $maxkm);
$where = [];
$params = [$lat, $lon, $lat];
foreach ($ranges as $r) {
    $where[] = '(lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?)';
    $params[] = $r[0];
    $params[] = $r[1];
    $params[] = $r[2];
    $params[] = $r[3];
}
$sql = 'SELECT name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $lastmodSel . ' AS lastmod,
          ' . $haversine . '
        FROM orte
        WHERE ' . implode(' OR ', $where) . '
        ORDER BY distKm
        LIMIT 1';
try {
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
} catch (Throwable $e) {
    ortDbLog($e);
    ortDbFail(500, 'Abfrage fehlgeschlagen.');
}

if (!$row || (float) $row['distKm'] > $maxkm) {
    ortDbFail(404, 'Kein Ort im Umkreis von ' . $maxkm . ' km.');
}

ortDbOut(200, [
    'name' => (string) $row['name'],
    'lat' => (float) $row['lat'],
    'lon' => (float) $row['lon'],
    'cc' => (string) $row['cc'],
    'distKm' => round((float) $row['distKm'], 2),
    'dem' => ortDbDem($row['dem']),
    'lastmod' => $row['lastmod'] === null ? null : (string) $row['lastmod'],
]);
