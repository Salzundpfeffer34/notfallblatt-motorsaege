<?php
/* import-plz.lib.php – Version 2026-12-17.18
 * Gemeinsame Bibliothek fuer tools/import-plz.php (PLZ-Nachzug pro Land).
 * Wird eingebunden, traegt aber bewusst keine eigene SKRIPT_VERSION-Konstante
 * (Konvention siehe tools/pruef-dateien.php: Bibliotheken ohne Konstante). */

/** Absolutes private-Verzeichnis des Servers erkennen (Skript liegt in httpdocs/tools/ oder private/). */
function plz_private_dir(): string
{
    return basename(__DIR__) === 'private' ? __DIR__ : __DIR__ . '/../../private';
}

/** DB-Zugang laden (db-schreiben bevorzugt, dann db-lesen) an den ueblichen Stellen. */
function plz_zugang(): PDO
{
    $privateDir = plz_private_dir();
    $kandidaten = [
        $privateDir . '/db-schreiben.local.php',
        $privateDir . '/db-lesen.local.php',
        __DIR__ . '/../geschuetzt/db-schreiben.local.php',
        __DIR__ . '/../db-schreiben.local.php',
        __DIR__ . '/../../private/db-lesen.local.php',
        __DIR__ . '/../geschuetzt/db-lesen.local.php',
        __DIR__ . '/../db-lesen.local.php',
    ];
    foreach ($kandidaten as $k) {
        if (is_file($k)) { require $k; break; }
    }
    if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
    if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
    if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
    if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }
    $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $pdo->exec("CREATE TABLE IF NOT EXISTS plz (
      plz VARCHAR(12) NOT NULL, cc CHAR(2) NOT NULL, name VARCHAR(200) NOT NULL,
      admin1 VARCHAR(20) NULL, lat DECIMAL(9,6) NULL, lon DECIMAL(10,6) NULL,
      PRIMARY KEY (plz, cc), KEY idx_cc_latlon (cc, lat, lon)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    try { $pdo->exec('ALTER TABLE plz ADD KEY idx_cc_latlon (cc, lat, lon)'); } catch (Throwable $e) { /* existiert bereits */ }
    return $pdo;
}

/** Datei von $url nach $zielDir/$datei laden (curl, sonst allow_url_fopen). Gibt Pfad zurueck. */
function plz_download(string $url, string $zielDir, string $datei, bool $behalten): string
{
    if (!is_dir($zielDir) && !@mkdir($zielDir, 0775, true)) {
        fwrite(STDERR, "FEHLER: kann $zielDir nicht anlegen\n");
        exit(1);
    }
    $pfad = $zielDir . '/' . $datei;
    echo "Lade $url ...\n";
    flush();
    $ok = false;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $fh = @fopen($pfad, 'wb');
        if ($ch !== false && $fh !== false) {
            curl_setopt($ch, CURLOPT_FILE, $fh);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_USERAGENT, 'fotoweb-li import-plz/2026-12 (contact: admin@fotoweb.li)');
            curl_setopt($ch, CURLOPT_FAILONERROR, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 300);
            $ok = curl_exec($ch) === true;
            curl_close($ch);
            fclose($fh);
        }
    }
    if (!$ok && ini_get('allow_url_fopen')) {
        $ctx = stream_context_create(['http' => ['timeout' => 300, 'user_agent' => 'fotoweb-li import-plz/2026-12']]);
        $in = @fopen($url, 'rb', false, $ctx);
        $aus = @fopen($pfad, 'wb');
        if ($in !== false && $aus !== false) { $ok = stream_copy_to_stream($in, $aus) > 0; }
        if (is_resource($in)) { fclose($in); }
        if (is_resource($aus)) { fclose($aus); }
    }
    if (!$ok || !is_file($pfad) || filesize($pfad) < 1000) {
        @unlink($pfad);
        fwrite(STDERR, "FEHLER: Download fehlgeschlagen ($url)\n");
        return '';
    }
    echo 'Geladen: ' . filesize($pfad) . " Bytes\n";
    if (!$behalten) {
        register_shutdown_function(function () use ($pfad) { @unlink($pfad); });
    }
    return $pfad;
}

/**
 * Eine Eingabedatei (CSV oder JSON) liefern; CSV zeilenweise als Generator (RAM-schonend), JSON als Array.
 * $cfg: ['comment' => '#', 'delimAuto' => true, 'nameMap' => [...], ...]
 * Gibt [header, rows] zurueck; rows als numerische Arrays passend zu header.
 */
function plz_parse_file(string $file, array $cfg): array
{
    if (!empty($cfg['overpass'])) {
        $j = json_decode((string) @file_get_contents($file), true);
        if (!is_array($j) || !isset($j['elements'])) { fwrite(STDERR, "FEHLER: keine Overpass-Elemente in $file\n"); exit(1); }
        $header = ['postcode', 'city', 'lat', 'lon'];
        $rows = [];
        foreach ($j['elements'] as $el) {
            $t = is_array($el['tags'] ?? null) ? $el['tags'] : [];
            $pc = $t['addr:postcode'] ?? '';
            if ($pc === '') { continue; }
            $lat = $el['lat'] ?? $el['center']['lat'] ?? null;
            $lon = $el['lon'] ?? $el['center']['lon'] ?? null;
            $rows[] = [$pc, $t['addr:city'] ?? $t['addr:town'] ?? $t['addr:suburb'] ?? $t['name'] ?? '', $lat, $lon];
        }
        return [$header, $rows];
    }
    if (preg_match('/\.json$/i', $file)) {
        $j = json_decode((string) @file_get_contents($file), true);
        if (!is_array($j)) { fwrite(STDERR, "FEHLER: $file ist kein valides JSON\n"); exit(1); }
        if (isset($j['features'])) {
            $recs = [];
            foreach ($j['features'] as $ft) {
                $r = is_array($ft['properties'] ?? null) ? $ft['properties'] : [];
                if (isset($ft['geometry']['coordinates'])) { $r['lon'] = $ft['geometry']['coordinates'][0]; $r['lat'] = $ft['geometry']['coordinates'][1]; }
                $recs[] = $r;
            }
            $j = $recs;
        }
        if (!isset($j[0]) || !is_array($j[0])) {
            foreach ($j as $v) { if (is_array($v) && isset($v[0]) && is_array($v[0])) { $j = $v; break; } }
        }
        if (!isset($j[0]) || !is_array($j[0])) { fwrite(STDERR, "FEHLER: $file enthaelt kein Array von Objekten\n"); exit(1); }
        $header = array_keys($j[0]);
        $rows = array_map(function ($r) use ($header) {
            $out = [];
            foreach ($header as $h) { $out[] = $r[$h] ?? null; }
            return $out;
        }, $j);
        return [$header, $rows];
    }
    $fh = fopen($file, 'r');
    if (!$fh) { fwrite(STDERR, "nicht lesbar: $file\n"); exit(1); }
    $comment = $cfg['comment'] ?? '#';
    $header = null;
    while (($line = fgets($fh)) !== false) {
        if ($comment !== '' && substr(ltrim($line), 0, 1) === $comment) { continue; }
        $tmp = rtrim($line, "\r\n");
        $delim = ',';
        if (!empty($cfg['delimAuto'])) { $delim = (substr_count($tmp, ';') > substr_count($tmp, ',')) ? ';' : ','; }
        $header = str_getcsv($tmp, $delim);
        break;
    }
    if (!$header) { fwrite(STDERR, "FEHLER: keine Kopfzeile in $file\n"); exit(1); }
    return [$header, (function () use ($fh, $delim) {
        while (($line = fgetcsv($fh, 0, $delim)) !== false) { yield $line; }
        fclose($fh);
    })()];
}

/** ZIP mit mehreren CSVs entpacken; nur Eintraege passend zu $cfg['zipCsvRegex'] liefern. */
function plz_unzip_csvs(string $zipDatei, string $zielDir, string $regex): array
{
    if (!class_exists('ZipArchive')) { fwrite(STDERR, "FEHLER: ZipArchive fehlt\n"); exit(1); }
    $zip = new ZipArchive();
    if ($zip->open($zipDatei) !== true) { fwrite(STDERR, "FEHLER: kann $zipDatei nicht oeffnen\n"); exit(1); }
    $namen = [];
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = (string) $zip->getNameIndex($i);
        if (substr($name, -4) === '.csv' && preg_match($regex, $name)) { $namen[] = $name; }
    }
    if (!$namen) { fwrite(STDERR, "FEHLER: keine passenden CSVs im Archiv\n"); $zip->close(); exit(1); }
    if (!$zip->extractTo($zielDir, $namen)) { fwrite(STDERR, "FEHLER: entpacken fehlgeschlagen\n"); $zip->close(); exit(1); }
    $zip->close();
    $dateien = [];
    foreach ($namen as $n) { $f = $zielDir . '/' . $n; if (is_file($f)) { $dateien[] = $f; } }
    return $dateien;
}

/** Spalte per Namen finden (case-insensitive). */
function plz_spalte(array $col, array $namen): int
{
    foreach ($namen as $n) { if (isset($col[$n])) { return $col[$n]; } }
    return -1;
}

/** Bulk-Insert/Upsert einer Zeile in plz. $upsert: ON DUPLICATE KEY UPDATE mit COALESCE. */
function plz_insert(PDO $pdo, array $row, bool $upsert): int
{
    $sql = 'INSERT INTO plz (plz, cc, name, admin1, lat, lon) VALUES (?,?,?,?,?,?)';
    if ($upsert) {
        $sql .= " ON DUPLICATE KEY UPDATE name=IF(plz.name IS NULL OR plz.name='' OR plz.name=plz.cc, VALUES(name), plz.name),
                 admin1=IF(plz.admin1 IS NULL OR plz.admin1='', VALUES(admin1), plz.admin1),
                 lat=COALESCE(plz.lat, VALUES(lat)), lon=COALESCE(plz.lon, VALUES(lon))";
    } else {
        $sql = str_replace('INSERT INTO', 'INSERT IGNORE INTO', $sql);
    }
    $st = $pdo->prepare($sql);
    $st->execute($row);
    return $st->rowCount();
}

/** Bulk-Insert mehrerer Zeilen (eine Transaktion wird vom Aufrufer gehalten). */
function plz_insert_batch(PDO $pdo, array $rows, bool $upsert): int
{
    if (!$rows) { return 0; }
    $vals = [];
    $params = [];
    foreach ($rows as $r) {
        $vals[] = '(?,?,?,?,?,?)';
        foreach ($r as $v) { $params[] = $v; }
    }
    $sql = 'INSERT INTO plz (plz, cc, name, admin1, lat, lon) VALUES ' . implode(',', $vals);
    if ($upsert) {
        $sql .= " ON DUPLICATE KEY UPDATE name=IF(plz.name IS NULL OR plz.name='' OR plz.name=plz.cc, VALUES(name), plz.name),
                 admin1=IF(plz.admin1 IS NULL OR plz.admin1='', VALUES(admin1), plz.admin1),
                 lat=COALESCE(plz.lat, VALUES(lat)), lon=COALESCE(plz.lon, VALUES(lon))";
    } else {
        $sql = str_replace('INSERT INTO', 'INSERT IGNORE INTO', $sql);
    }
    $st = $pdo->prepare($sql);
    $st->execute($params);
    return $st->rowCount();
}

/** Nach erfolgreichem Lauf das Entry-Skript aus dem Webroot nach private/ verschieben. */
function plz_self_move(string $self, bool $bleiben): void
{
    if ($bleiben) { return; }
    $zielDir = plz_private_dir();
    if (!is_dir($zielDir) || !is_writable($zielDir)) { return; }
    $ziel = $zielDir . '/' . basename($self);
    if (is_file($ziel)) { @unlink($ziel); }
    if (@rename($self, $ziel) || (@copy($self, $ziel) && @unlink($self))) {
        echo 'Skript nach ' . realpath($ziel) . " verschoben (aus dem Webroot entfernt).\n";
        $lib = dirname($self) . '/import-plz.lib.php';
        $libZiel = $zielDir . '/import-plz.lib.php';
        if (is_file($lib) && realpath($lib) !== realpath($libZiel)) {
            if (is_file($libZiel)) { @unlink($libZiel); }
            if (@rename($lib, $libZiel) || (@copy($lib, $libZiel) && @unlink($lib))) {
                echo 'Lib nach ' . realpath($libZiel) . " verschoben.\n";
            }
        }
    }
}
