<?php
declare(strict_types=1);

/*
 * ort-db.php – naechster Ort im Umkreis aus MySQL/MariaDB (Haversine).
 *
 * Aufruf (nur same-origin, von sonne-mond.html):
 *   ort-db.php?lat=47.3779&lon=8.5403&maxkm=60
 *   -> 200 JSON {"name":"Zuerich","lat":47.377,"lon":8.542,"cc":"CH","distKm":0.16,"dem":457}
 *      (dem = Meereshoehe in m; null wenn unbekannt / ältere Schemas ohne dem-Spalte)
 *   -> 404 JSON {"error":"..."} wenn kein Ort im Umkreis
 *   ort-db.php?q=zurich           -> Namenssuche (sucht auch in alt = Alternativnamen)
 *   -> 200 JSON [{"name":"Zürich","lat":47.3769,"lon":8.5417,"cc":"CH","dem":429,"alt":"Zurich,Zurigo"}, ...]
 *      (max. 10 Treffer; exakte/Präfix-Treffer zuerst; dem/alt nur wenn die Spalten existieren)
 *   ort-db.php?count=1  -> 200 JSON {"count":65076} (Kontrolle nach dem Import)
 *   -> 400/500 JSON {"error":"..."} bei falschen Parametern / DB-Fehler
 *
 * Setup: ort-db.sql in eine MySQL/MariaDB-Datenbank importieren, dann unten
 * DB_HOST/DB_NAME/DB_USER/DB_PASS anpassen. Ohne PHP/MySQL (z. B. GitHub Pages)
 * antwortet die Datei nicht – sonne-mond.html faellt dann auf die lokale
 * js/ort-db.js zurueck (Offline-Fallback).
 *
 * DB-User mit minimalen Rechten anlegen (nur SELECT, kein Schreibzugriff –
 * selbst bei kompromittiertem Endpunkt bleibt die Ort-DB unveraenderlich):
 *   CREATE USER 'notfallblatt'@'localhost' IDENTIFIED BY '<starkes-passwort>';
 *   GRANT SELECT ON notfallblatt.orte TO 'notfallblatt'@'localhost';
 * Rate-Limiting/Throttling am besten auf Webserver-Ebene (z. B. limit_req).
 *
 * Haertung: prepared statements (PDO), Parameter-Validierung, nosniff/CSP/no-store,
 * JSON-Ausgabe mit UNESCAPED_UNICODE, keine Logs mit Koordinaten.
 */

const DB_HOST = 'localhost';
const DB_NAME = 'notfallblatt';
const DB_USER = 'CHANGEME';
const DB_PASS = 'CHANGEME';
const DEFAULT_MAXKM = 60.0;
const MAX_MAXKM = 500.0;

function ortDbHeaders(): void
{
    header_remove('X-Powered-By');
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'");
    header('X-Frame-Options: DENY');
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

/* Rate-Limit: > 10 Anfragen/Sekunde pro Client-IP -> 429. Schiebefenster ueber
 * Lockfile in sys_get_temp_dir (kein APCu/Redis noetig); ohne Schreibzugriff
 * fail-open (Limit greift dann nicht). Hinter einem Proxy steht in REMOTE_ADDR
 * die Proxy-IP – X-Forwarded-For nur werten, wenn der Proxy vertraut ist. */
function ortDbRateLimit(int $maxPerSec = 10): void
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    $path = sys_get_temp_dir() . '/ortdb_rl_' . md5('ortdb|' . $ip) . '.json';
    $f = @fopen($path, 'c+');
    if (!$f) { return; }
    if (!flock($f, LOCK_EX)) { fclose($f); return; }
    $now = microtime(true);
    $state = json_decode((string) stream_get_contents($f), true);
    if (!is_array($state) || !isset($state['t'], $state['n']) || ($now - (float) $state['t']) >= 1.0) {
        $state = ['t' => $now, 'n' => 0];
    }
    $state['n'] = (int) $state['n'] + 1;
    if ($state['n'] > $maxPerSec) {
        flock($f, LOCK_UN);
        fclose($f);
        header('Retry-After: 1');
        ortDbFail(429, 'Zu viele Anfragen – bitte spaeter erneut versuchen.');
    }
    rewind($f);
    ftruncate($f, 0);
    fwrite($f, json_encode($state));
    fflush($f);
    flock($f, LOCK_UN);
    fclose($f);
    if (mt_rand(1, 100) === 1) {
        foreach (glob(sys_get_temp_dir() . '/ortdb_rl_*.json') ?: [] as $old) {
            if (is_file($old) && (time() - filemtime($old)) > 60) { @unlink($old); }
        }
    }
}

function ortDbFail(int $code, string $msg): void
{
    ortDbOut($code, ['error' => $msg]);
}

function geohashOf(float $lat, float $lon, int $prec): string
{
    $base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
    $li = [-90.0, 90.0];
    $lo = [-180.0, 180.0];
    $h = '';
    $bits = 0;
    $bit = 0;
    $even = true;
    while (strlen($h) < $prec) {
        if ($even) {
            $mid = ($lo[0] + $lo[1]) / 2;
            if ($lon >= $mid) { $bits = ($bits << 1) | 1; $lo[0] = $mid; } else { $bits <<= 1; $lo[1] = $mid; }
        } else {
            $mid = ($li[0] + $li[1]) / 2;
            if ($lat >= $mid) { $bits = ($bits << 1) | 1; $li[0] = $mid; } else { $bits <<= 1; $li[1] = $mid; }
        }
        $even = !$even;
        if ($bit === 4) { $h .= $base32[$bits]; $bits = 0; $bit = 0; } else { $bit++; }
    }
    return $h;
}

function normQuery(string $q): string
{
    $s = function_exists('iconv') ? @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $q) : $q;
    if ($s === false) { $s = $q; }
    $s = strtolower($s);
    $s = preg_replace('/[^a-z0-9 ]+/', ' ', $s);
    return trim(preg_replace('/\s+/', ' ', $s));
}

function ortDbColumns(PDO $pdo): array
{
    try {
        $cols = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'")->fetchAll(PDO::FETCH_COLUMN);
        return array_flip($cols ?: []);
    } catch (Throwable $e) {
        return [];
    }
}

function ortDbConnect(): PDO
{
    $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $pdo;
}

ini_set('expose_php', '0');
ini_set('display_errors', '0');
error_reporting(0);
ortDbHeaders();

// Nur Lesezugriff: keine POST/PUT/DELETE etc.
$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($method !== 'GET' && $method !== 'HEAD') {
    header('Allow: GET, HEAD');
    ortDbFail(405, 'Nur GET/HEAD erlaubt.');
}
ortDbRateLimit(10);

// Namenssuche: ort-db.php?q=begriff (sucht in name und – falls vorhanden – alt)
if (isset($_GET['q'])) {
    $q = trim((string) $_GET['q']);
    $q = preg_replace('/[\x00-\x1F\x7F]/u', '', $q) ?? '';
    if ($q === '' || mb_strlen($q) > 80) {
        ortDbFail(400, 'Parameter q fehlt oder ist ungueltig (1-80 Zeichen).');
    }
    try {
        $pdo = ortDbConnect();
    } catch (Throwable $e) {
        ortDbFail(500, 'Datenbank nicht erreichbar.');
    }
    $cols = ortDbColumns($pdo);
    $hasDem = isset($cols['dem']);
    $hasAlt = isset($cols['alt']);
    $hasNorm = isset($cols['norm']);
    $demSel = $hasDem ? 'dem' : 'CAST(NULL AS SIGNED)';
    $altSel = $hasAlt ? 'alt' : "CAST('' AS CHAR(255))";
    $hasIata = isset($cols['iata']);
    $iataSel = $hasIata ? 'iata' : "CAST(NULL AS CHAR(3))";
    $esc = function (string $s): string { return str_replace(['%', '_'], ['\%', '\_'], $s); };
    if ($hasNorm) {
        // indexierte Praefix-Suche ueber norm (akzentfrei/klein), alt nur als Volltext-Ergaenzung
        $nq = normQuery($q);
        $normLike = $esc($nq) . '%';
        $sql = 'SELECT name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $altSel . ' AS alt, ' . $iataSel . ' AS iata
                FROM orte
                WHERE norm LIKE ? ESCAPE \'\\\'' . ($hasAlt ? ' OR alt LIKE ? ESCAPE \'\\\'' : '') . ($hasIata ? ' OR iata = ?' : '') . '
                ORDER BY (norm = ?) DESC, (name = ?) DESC, name
                LIMIT 10';
        $params = [$normLike];
        if ($hasAlt) { $params[] = '%' . $esc($q) . '%'; }
        if ($hasIata) { $params[] = strtoupper($q); }
        $params[] = $nq;
        $params[] = $q;
    } else {
        $like = '%' . $esc($q) . '%';
        $sql = 'SELECT name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $altSel . ' AS alt, ' . $iataSel . ' AS iata
                FROM orte
                WHERE name LIKE ? ESCAPE \'\\\'' . ($hasAlt ? ' OR alt LIKE ? ESCAPE \'\\\'' : '') . ($hasIata ? ' OR iata = ?' : '') . '
                ORDER BY (name = ?) DESC, (name LIKE ?) DESC, name
                LIMIT 10';
        $params = [$like];
        if ($hasAlt) { $params[] = $like; }
        if ($hasIata) { $params[] = strtoupper($q); }
        $params[] = $q;
        $params[] = $q . '%';
    }
    try {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    } catch (Throwable $e) {
        ortDbFail(500, 'Abfrage fehlgeschlagen.');
    }
    $out = [];
    foreach ($rows as $r) {
        $out[] = [
            'name' => (string) $r['name'],
            'lat' => (float) $r['lat'],
            'lon' => (float) $r['lon'],
            'cc' => (string) $r['cc'],
            'dem' => ($r['dem'] === null || (int) $r['dem'] <= -9999) ? null : (int) $r['dem'],
            'alt' => (string) ($r['alt'] ?? ''),
            'iata' => $r['iata'] === null ? null : (string) $r['iata'],
        ];
    }
    ortDbOut(200, $out);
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

try {
    $pdo = ortDbConnect();
} catch (Throwable $e) {
    ortDbFail(500, 'Datenbank nicht erreichbar.');
}

// Import-Kontrolle: ort-db.php?count=1
if (isset($_GET['count'])) {
    try {
        $c = (int) $pdo->query('SELECT COUNT(*) FROM orte')->fetchColumn();
        ortDbOut(200, ['count' => $c]);
    } catch (Throwable $e) {
        ortDbFail(500, 'Abfrage fehlgeschlagen.');
    }
}

$cols = ortDbColumns($pdo);
$hasGh = isset($cols['gh']);
// dem-Spalte optional: aeltere Schemas ohne dem-Spalte nicht
$hasDem = false;
try {
    $hasDem = ((int) $pdo->query("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte' AND COLUMN_NAME = 'dem'")->fetchColumn()) > 0;
} catch (Throwable $e) {}
$demSel = $hasDem ? 'dem' : 'CAST(NULL AS SIGNED)';
$lastmodSel = isset($cols['lastmod']) ? 'lastmod' : 'CAST(NULL AS DATE)';
$iataSel = isset($cols['iata']) ? 'iata' : 'CAST(NULL AS CHAR(3))';

$haversine = '6371.0 * ACOS(LEAST(1.0,
            COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon))
            + SIN(RADIANS(?)) * SIN(RADIANS(lat))
          )) AS distKm';
if ($hasGh) {
    // Geohash-Praefix als Vorfilter (idx_gh), dann Haversine-Feinschliff.
    // Zellgroessen: gh4 ~ 39 km, gh3 ~ 156 km – passend zu maxkm waehlen.
    $prec = $maxkm <= 40 ? 5 : ($maxkm <= 150 ? 4 : 3);
    $prefix = geohashOf($lat, $lon, $prec);
    $sql = 'SELECT name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $lastmodSel . ' AS lastmod, ' . $iataSel . ' AS iata,
          ' . $haversine . '
        FROM orte
        WHERE gh LIKE ? ESCAPE \'\\\'
        ORDER BY distKm
        LIMIT 1';
    $params = [$lat, $lon, $lat, $prefix . '%'];
} else {
    // Bounding-Box als Vorfilter (Index auf lat/lon), dann Haversine (6371 km Erdradius)
    $dLat = $maxkm / 111.0;
    $dLon = $maxkm / (111.0 * max(0.01, cos(deg2rad($lat))));
    $sql = 'SELECT name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $lastmodSel . ' AS lastmod, ' . $iataSel . ' AS iata,
          ' . $haversine . '
        FROM orte
        WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
        ORDER BY distKm
        LIMIT 1';
    $params = [$lat, $lon, $lat, $lat - $dLat, $lat + $dLat, $lon - $dLon, $lon + $dLon];
}
try {
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
} catch (Throwable $e) {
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
    'dem' => ($row['dem'] === null || (int) $row['dem'] <= -9999) ? null : (int) $row['dem'],
    'lastmod' => $row['lastmod'] === null ? null : (string) $row['lastmod'],
    'iata' => $row['iata'] === null ? null : (string) $row['iata'],
]);
