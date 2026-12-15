#!/usr/bin/env php
<?php
/*
 * import-geonames.php – Version 2026-12-15.2
 * NUR Kommandozeile (CLI): liest GeoNames allCountries.txt und füllt die
 * MySQL-Tabelle `orte` direkt auf dem Server (z. B. Hosttech/Plesk).
 * Spart den 863-MB-SQL-Transfer: die Datei wird gestreamt, pro Batch per prepared
 * statement eingefügt. Schema-unabhängig: vorhandene Spalten werden per
 * INFORMATION_SCHEMA erkannt (8- wie 16-Spalten-Schema).
 *
 * Aufruf (SSH):        php tools/import-geonames.php --geonames /tmp/allCountries.txt
 * Aufruf (Plesk-Cron): php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-geonames.php --geonames /tmp/allCountries.txt
 * Optionen: --features P,S,H,PASS,PK   --min-pop 1   --batch 500   --alt-max 240   --dry-run
 *           --nur-alt   --state PFAD   --reset   --offset N   --maxlines N   --maxtime S
 *
 * Sprachspalten: name_de/name_fr/name_it/name_en/name_es/name_rm werden beim Import
 * nur ANGELEGT (VARCHAR(120) NULL); gefuellt werden sie von
 * tools/sprachnamen-v2.php aus alternateNamesV2 (allCountries kennt keine Sprachen).
 *
 * alt/alt2/alt3: `alternatenames` aus allCountries ist unbegrenzt, `orte.alt`,
 * `orte.alt2` und `orte.alt3` sind VARCHAR(255). tools/alt-auswahl.php waehlt deshalb
 * die brauchbaren Namen aus (ohne Hauptname, Dubletten, reine Zahlen, Kennungen,
 * ueberlange Namen; je Spalte hoechstens --alt-max Zeichen bzw. die echte
 * Spaltenbreite) und verteilt sie auf die drei Spalten – frueher landete das Feld roh
 * in der Spalte, MySQL hat dann mitten im Namen abgeschnitten.
 *
 * Nachlauf fuer BESTEHENDE Zeilen (der normale Import ueberspringt sie per INSERT IGNORE):
 *   php tools/import-geonames.php --geonames allCountries.txt --nur-alt \
 *       --state /var/www/vhosts/<domain>/private/.alt-state --maxtime 40
 *   -> setzt nur alt/alt2/alt3 per UPDATE (kein INSERT, kein TRUNCATE), merkt sich den
 *      Byte-Offset in der State-Datei und macht beim naechsten Lauf dort weiter.
 *      Am Ende steht 'FERTIG' in der State-Datei; --reset startet neu.
 *
 * DB-Zugangsdaten: aus db-lesen.local.php (empfohlen, in .gitignore), sonst Defaults.
 * allCountries.txt holen: https://download.geonames.org/export/dump/allCountries.zip
 *   oder Release-Asset: gh release download geonames-allcountries --pattern allCountries.txt
 * Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
 *
 * SICHERHEIT: Web-Aufruf wird verweigert (php_sapi_name != cli -> 404). Nie als
 * öffentlich erreichbares Skript betreiben; nach dem Lauf kann die Datei entfernt
 * oder zu .txt umbenannt werden.
 */
if (php_sapi_name() !== 'cli') {
    // Web nur mit Token (run-import.php definiert IMPORT_WEB_TOKEN + setzt ?token=); sonst 404
    $tok = defined('IMPORT_WEB_TOKEN') ? IMPORT_WEB_TOKEN : '';
    if ($tok === '' || !isset($_GET['token']) || !hash_equals($tok, (string) $_GET['token'])) { http_response_code(404); exit; }
}

// Versionsstempel: steht in der ersten Ausgabezeile (auch auf der Seite von
// run-import.php, die diese Ausgabe anzeigt). Bei jeder Aenderung mitziehen -
// tools/pruef-dateien.php vergleicht Konstante und Kopfzeile.
const SKRIPT_VERSION = '2026-12-15.2';
echo 'import-geonames.php Version ' . SKRIPT_VERSION . "\n";

// Import-/Admin-Credentials: private/db-schreiben.local.php (ausserhalb des Web-Roots, .gitignore),
// dann httpdocs/geschuetzt (per .htaccess gesperrt), dann db-schreiben.local.php im Docroot, zuletzt
// die SELECT-Datei von ort-db.php als Rueckfall.
$zusKandidaten = [
    __DIR__ . '/../../private/db-schreiben.local.php',
    __DIR__ . '/../geschuetzt/db-schreiben.local.php',
    __DIR__ . '/../db-schreiben.local.php',
    __DIR__ . '/../../private/db-lesen.local.php',
    __DIR__ . '/../geschuetzt/db-lesen.local.php',
    __DIR__ . '/../db-lesen.local.php',
];
foreach ($zusKandidaten as $k) {
    if (is_file($k)) { require $k; break; }
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

$opts = getopt('', ['geonames:', 'features:', 'min-pop:', 'batch:', 'alt-max:', 'dry-run', 'fresh', 'nur-alt', 'state:', 'reset', 'offset:', 'maxlines:', 'maxtime:', 'help']);
require_once __DIR__ . '/alt-auswahl.php';
// Web-Call (run-import.php): Optionen auch per $_GET akzeptieren, damit der Import ohne CLI/SSH laeuft
foreach ($_GET as $k => $v) { if (!isset($opts[$k])) { $opts[$k] = ($v === '' ? true : $v); } }
if (isset($opts['help']) || !isset($opts['geonames']) || !is_file($opts['geonames'])) {
    echo "Aufruf: php tools/import-geonames.php --geonames allCountries.txt [--features P,S,H,PASS,PK] [--min-pop 1] [--batch 500] [--alt-max 240] [--dry-run]\n"
        . "        [--nur-alt [--state PFAD] [--reset]] [--offset N] [--maxlines N] [--maxtime S]\n";
    exit(isset($opts['geonames']) ? 0 : 2);
}
$geonames = $opts['geonames'];
$features = array_filter(array_map('trim', explode(',', strtoupper($opts['features'] ?? 'P,S,H,PASS,PK'))));
$minPop = (int) ($opts['min-pop'] ?? 1);
$altMax = max(0, (int) ($opts['alt-max'] ?? 240));
$batchSize = max(1, (int) ($opts['batch'] ?? 500));
$dryRun = isset($opts['dry-run']);
$offset = max(0, (int) ($opts['offset'] ?? 0));
$maxLines = max(0, (int) ($opts['maxlines'] ?? 0));
$maxTime = max(0, (int) ($opts['maxtime'] ?? 0));
$nurAlt = isset($opts['nur-alt']);
$statePfad = (string) ($opts['state'] ?? '');
$stateBytes = false;
$t0 = microtime(true);
if ($nurAlt && $statePfad !== '') {
    if (isset($opts['reset']) && is_file($statePfad)) { @unlink($statePfad); }
    if (is_file($statePfad)) {
        $inhalt = trim((string) @file_get_contents($statePfad));
        if ($inhalt === 'FERTIG') {
            echo 'FERTIG: alt/alt2/alt3 sind bereits nachgezogen (' . $statePfad . '). Neu starten mit --reset.' . "\n";
            exit(0);
        }
        if ($inhalt !== '' && ctype_digit($inhalt)) {
            $stateBytes = true;
            $offset = (int) $inhalt;
        }
    }
}

function gh_encode(float $lat, float $lon, int $prec = 9): string
{
    $b = '0123456789bcdefghjkmnpqrstuvwxyz';
    $li = [-90.0, 90.0]; $lo = [-180.0, 180.0];
    $h = ''; $bits = 0; $bit = 0; $even = true;
    while (strlen($h) < $prec) {
        if ($even) {
            $mid = ($lo[0] + $lo[1]) / 2;
            if ($lon >= $mid) { $bits = ($bits << 1) | 1; $lo[0] = $mid; } else { $bits <<= 1; $lo[1] = $mid; }
        } else {
            $mid = ($li[0] + $li[1]) / 2;
            if ($lat >= $mid) { $bits = ($bits << 1) | 1; $li[0] = $mid; } else { $bits <<= 1; $li[1] = $mid; }
        }
        $even = !$even;
        if ($bit === 4) { $h .= $b[$bits]; $bits = 0; $bit = 0; } else { $bit++; }
    }
    return $h;
}

function norm_sql(string $s): string
{
    if (class_exists('Normalizer')) {
        $n = Normalizer::normalize($s, Normalizer::FORM_D);
        if ($n !== false) { $s = preg_replace('/\p{Mn}/u', '', $n); }
    } else {
        $t = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $s);
        if ($t !== false) { $s = $t; }
    }
    $s = preg_replace('/[^a-z0-9 ]+/', ' ', strtolower($s));
    return substr(trim(preg_replace('/\s+/', ' ', $s)), 0, 140);
}

$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);
$pdo->exec('SET SESSION group_concat_max_len = 4096');

$cols = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'")->fetchAll(PDO::FETCH_COLUMN);
if (!is_array($cols)) { $cols = []; }
$have = array_flip(array_map('strtolower', $cols));
$wanted = ['name', 'norm', 'lat', 'lon', 'cc', 'dem', 'pop', 'tz', 'admin1', 'admin3', 'admin4', 'geonameid', 'feat', 'admin2', 'alt', 'alt2', 'alt3', 'iata', 'gh', 'lastmod'];
$addCols = [
    'pop' => 'INT NULL', 'tz' => 'VARCHAR(40) NULL', 'admin1' => 'VARCHAR(20) NULL', 'admin3' => 'VARCHAR(20) NULL', 'admin4' => 'VARCHAR(20) NULL',
    'geonameid' => 'INT NULL', 'feat' => 'VARCHAR(7) NULL', 'admin2' => 'VARCHAR(80) NULL',
    'alt' => 'VARCHAR(255) NULL', 'alt2' => 'VARCHAR(255) NULL', 'alt3' => 'VARCHAR(255) NULL', 'iata' => 'CHAR(3) NULL',
    'name_de' => 'VARCHAR(120) NULL', 'name_fr' => 'VARCHAR(120) NULL', 'name_it' => 'VARCHAR(120) NULL',
    'name_en' => 'VARCHAR(120) NULL', 'name_es' => 'VARCHAR(120) NULL', 'name_rm' => 'VARCHAR(120) NULL',
];
foreach ($addCols as $c => $def) {
    if (!isset($have[$c])) {
        $pdo->exec("ALTER TABLE orte ADD COLUMN `$c` $def");
        echo "Spalte `$c` hinzugefuegt\n"; flush();
        $have[$c] = true;
    }
}
$pdo->exec("ALTER TABLE orte MODIFY feat VARCHAR(7) NULL");
$pdo->exec("ALTER TABLE orte MODIFY name VARCHAR(200) NOT NULL");
$pdo->exec("ALTER TABLE orte MODIFY norm VARCHAR(140) NULL");
$pdo->exec("ALTER TABLE orte MODIFY cc CHAR(2) NULL");
$pdo->exec("ALTER TABLE orte MODIFY gh VARCHAR(12) NULL");
$pdo->exec("ALTER TABLE orte MODIFY lastmod DATE NULL");
$pdo->exec("ALTER TABLE orte MODIFY feat VARCHAR(7) NULL");
try { $pdo->exec("ALTER TABLE orte ADD UNIQUE KEY uq_geonameid (geonameid)"); echo "UNIQUE uq_geonameid angelegt\n"; } catch (Throwable $e) {}
try { $pdo->exec("ALTER TABLE orte MODIFY alt VARCHAR(255) NULL"); } catch (Throwable $e) { echo "alt bleibt wie sie ist: " . $e->getMessage() . "\n"; }
try { $pdo->exec("ALTER TABLE orte MODIFY alt2 VARCHAR(255) NULL"); } catch (Throwable $e) { echo "alt2 bleibt wie sie ist: " . $e->getMessage() . "\n"; }
try { $pdo->exec("ALTER TABLE orte MODIFY alt3 VARCHAR(255) NULL"); } catch (Throwable $e) { echo "alt3 bleibt wie sie ist: " . $e->getMessage() . "\n"; }
$altSpalte = 0;
try {
    $q = $pdo->prepare("SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte' AND COLUMN_NAME = 'alt'");
    $q->execute();
    $altSpalte = (int) $q->fetchColumn();
} catch (Throwable $e) { $altSpalte = 0; }
$altBudget = nf_alt_budget($altSpalte, $altMax);
echo 'alt-Budget: ' . $altBudget . ' Zeichen (Spalte ' . ($altSpalte > 0 ? $altSpalte : 'unbekannt') . ', --alt-max ' . $altMax . ")\n";
$fresh = isset($opts['fresh']) && !$nurAlt;
if ($fresh && !$dryRun) { $pdo->exec('TRUNCATE TABLE orte'); echo "Tabelle orte geleert (--fresh)\n"; flush(); }
$insertCols = array_values(array_intersect($wanted, array_keys($have)));
echo 'Spalten in orte: ' . implode(',', $insertCols) . "\n";

if ($nurAlt) {
    echo 'Modus: --nur-alt (nur alt/alt2/alt3 per UPDATE nachziehen, kein INSERT, kein TRUNCATE)' . "\n";
    $stmt = $pdo->prepare('UPDATE orte SET alt = ?, alt2 = ?, alt3 = ? WHERE geonameid = ?');
} else {
    echo 'Duplikat-Schutz: INSERT IGNORE + uq_geonameid' . "\n";
    $ph = implode(',', array_fill(0, count($insertCols), '?'));
    $stmt = $pdo->prepare('INSERT IGNORE INTO orte (' . implode(',', $insertCols) . ") VALUES ($ph)");
}

$fh = @fopen($geonames, 'r');
if (!$fh) { fwrite(STDERR, 'kann ' . $geonames . ' nicht oeffnen' . "\n"); exit(1); }
$totalBytes = filesize($geonames);
if ($stateBytes) {
    fseek($fh, $offset);
} else {
    for ($i = 0; $i < $offset; $i++) { if (fgets($fh) === false) { break; } }
}
echo 'Start: ' . ($nurAlt ? 'ab Byte ' : 'ab Zeile ') . $offset . ' von ' . $totalBytes . ' Bytes' . "\n";

$lineNo = 0; $ins = 0; $skip = 0; $buf = [];
$pdo->beginTransaction();
while (($line = fgets($fh)) !== false) {
    $lineNo++;
    if ($maxLines > 0 && $lineNo >= $offset + $maxLines) { break; }
    if ($maxTime > 0 && (microtime(true) - $t0) > $maxTime) { break; }
    $p = explode("\t", rtrim($line, "\n"));
    if (count($p) < 19 || !ctype_digit($p[0])) { $skip++; continue; }
    $cls = strtoupper($p[6]); $code = strtoupper($p[7]);
    if (!in_array($cls, $features, true) && !in_array($code, $features, true)) { $skip++; continue; }
    if ($cls === 'P' && (int) $p[14] < $minPop) { $skip++; continue; }
    // Duplikate per INSERT IGNORE abfangen
    $lat = max(-90.0, min(90.0, (float) $p[4])); $lon = max(-180.0, min(180.0, (float) $p[5]));
    $map = [
        'name' => $p[1], 'norm' => norm_sql($p[1]), 'lat' => $lat, 'lon' => $lon, 'cc' => $p[8],
        'dem' => ($p[16] !== '' ? max(-11000, min(9000, (int) $p[16])) : null), 'pop' => ($p[14] !== '' ? max(0, min(2147483647, (int) $p[14])) : null),
        'tz' => $p[17], 'admin1' => $p[10], 'admin3' => $p[12], 'admin4' => $p[13], 'geonameid' => (int) $p[0], 'feat' => substr($code, 0, 7),
        'admin2' => $p[11], 'iata' => ($code === 'AIRP' ? nf_alt_iata($p[3]) : null), 'gh' => gh_encode($lat, $lon), 'lastmod' => $p[18],
    ];
    $altTeile = nf_alt_teile($p[3], $p[1], $altBudget);
    $map['alt'] = $altTeile['alt'];
    $map['alt2'] = $altTeile['alt2'];
    $map['alt3'] = $altTeile['alt3'];
    if ($nurAlt) {
        $buf[] = [$map['alt'], $map['alt2'], $map['alt3'], $map['geonameid']];
    } else {
        $row = [];
        foreach ($insertCols as $c) { $row[] = $map[$c]; }
        $buf[] = $row;
    }
    if (count($buf) >= $batchSize) {
        if (!$dryRun) { foreach ($buf as $r) { $stmt->execute($r); } $pdo->commit(); $pdo->beginTransaction(); }
        $ins += count($buf); $buf = [];
        if ($lineNo % 500000 === 0) {
            $pct = $totalBytes > 0 ? min(100, round(ftell($fh) / $totalBytes * 100, 1)) : 0;
            echo 'Fortschritt: ' . $pct . ' %  (Zeile ' . ($offset + $lineNo) . ', ' . $ins . ($nurAlt ? ' aktualisiert' : ' eingefuegt') . ')' . "\n";
            flush();
        }
    }
}
if ($buf) {
    if (!$dryRun) { foreach ($buf as $r) { $stmt->execute($r); } $pdo->commit(); }
    $ins += count($buf);
}
$eof = feof($fh);
$statePos = ftell($fh);
fclose($fh);
foreach (['geonameid' => 'idx_geonameid', 'iata' => 'idx_iata'] as $col => $idx) {
    if (isset($have[$col])) {
        try { $pdo->exec("ALTER TABLE orte ADD INDEX `$idx` (`$col`)"); echo "Index $idx angelegt\n"; } catch (Throwable $e) {}
    }
}
if ($nurAlt && $statePfad !== '') {
    if ($eof) { @file_put_contents($statePfad, 'FERTIG'); } else { @file_put_contents($statePfad, (string) $statePos); }
}
if (($maxLines > 0 || $maxTime > 0) && !$eof) {
    echo 'CHUNK fertig ab Zeile ' . ($offset + $lineNo) . ' (' . $ins . ($nurAlt ? ' aktualisiert' : ' eingefuegt') . ')' . "\n";
} else {
    echo 'FERTIG: 100 % - ' . $ins . ($nurAlt ? ' aktualisiert' : ' neue Eintraege eingefuegt') . ', ' . $skip . ' uebersprungen, ' . ($offset + $lineNo) . ' Zeilen gelesen' . "\n";
}
?>
