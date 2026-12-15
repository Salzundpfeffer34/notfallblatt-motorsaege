#!/usr/bin/env php
<?php
/*
 * import-delta.php – Version 2026-12-15.2
 * GeoNames-Tagesdelta direkt in die Ort-DB einspielen (nur Kommandozeile).
 *
 * Ersetzt den bisherigen Shell-Einzeiler (curl + python3 + mysql): kein Python, kein
 * mysql-Client und keine Zugangsdaten im Crontab noetig.
 *
 * WICHTIG (Zugangsdaten): hier wird geschrieben, also braucht es den Schreib-User aus
 * db-schreiben.local.php – wie beim Voll-Import. db-lesen.local.php enthaelt den gehaerteten
 * SELECT-only-User von ort-db.php; damit bricht die Vorabpruefung mit einem klaren
 * Hinweis ab, statt mitten im Delta mit "command denied" zu scheitern.
 *
 * Aufruf (Plesk-Cron, taeglich 04:00; der Voll-Import laeuft monatlich am 1. um 03:00):
 *   0 4 * * * /usr/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-delta.php \
 *             >> /var/www/vhosts/fotoweb.li/private/delta.log 2>&1
 *
 * Was passiert:
 *   1. Das neueste verfuegbare Delta suchen (heute, gestern, ... bis 8 Tage zurueck,
 *      UTC-Tag wie bei GeoNames) und modifications-/deletes-Datei herunterladen.
 *   2. Aenderungen: gleiche Auswahl wie der Voll-Import (--features/--min-pop),
 *      DELETE + INSERT pro geonameid, alt-Spalte ueber tools/alt-auswahl.php begrenzt.
 *   3. Loeschungen: DELETE nach geonameid.
 *   4. Aufraeumen (Dateien bleiben mit --keep liegen).
 *
 * Mehrfaches Ausfuehren ist unschaedlich (DELETE + INSERT je geonameid, geonameid ist UNIQUE),
 * ein Abbruch nach --maxtime ist also unkritisch – der naechste Lauf ergaenzt den Rest.
 *
 * Optionen: --date YYYY-MM-DD   --dir PFAD   --features P,S,H,PASS,PK   --min-pop 1
 *           --alt-max 240   --maxtime 600   --dry-run   --keep   --help
 *
 * SICHERHEIT: Web-Aufruf nur mit Token (run-import.php setzt IMPORT_WEB_TOKEN); sonst 404.
 * Lizenz der Daten: (c) GeoNames, https://www.geonames.org – CC BY 4.0
 */
if (php_sapi_name() !== 'cli') {
    $tok = defined('IMPORT_WEB_TOKEN') ? IMPORT_WEB_TOKEN : '';
    if ($tok === '' || !isset($_GET['token']) || !hash_equals($tok, (string) $_GET['token'])) { http_response_code(404); exit; }
}

// Versionsstempel: steht in der ersten Ausgabezeile. Bei jeder Aenderung
// mitziehen - tools/pruef-dateien.php vergleicht Konstante und Kopfzeile.
const SKRIPT_VERSION = '2026-12-15.2';
echo 'import-delta.php Version ' . SKRIPT_VERSION . "\n";

/* Schreib-User noetig: db-schreiben.local.php (wie beim Voll-Import). db-lesen.local.php ist der
   gehaertete SELECT-only-User von ort-db.php – damit laesst sich hier nichts loeschen/inserten,
   er wird nur als Rueckfall geladen (die Vorabpruefung unten meldet es dann klar).
   Reihenfolge: privates Verzeichnis AUSSERHALB des Web-Roots (../../private, wie in
   run-import.php) zuerst, dann httpdocs/geschuetzt (.htaccess-gesperrt), dann der Docroot. */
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
    if (is_file($k)) { $zusDatei = $k; break; }
}
if ($zusDatei === '') {
    fwrite(STDERR, "keine Zugangsdatei gefunden: private/db-schreiben.local.php (Schreib-User) anlegen\n"
        . "  Vorlage: tools/db-schreiben.example.php (Schreib-User) / tools/db-lesen.example.php (Lese-User) (DB_USER/DB_PASS eintragen, chmod 600)\n");
    exit(1);
}
require $zusDatei;
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }
echo 'Zugangsdatei: ' . basename($zusDatei) . ' (User ' . DB_USER . ")\n";

require_once __DIR__ . '/alt-auswahl.php';
require_once __DIR__ . '/delta-parse.php';
require_once __DIR__ . '/geo-util.php';

$opts = getopt('', ['date:', 'dir:', 'features:', 'min-pop:', 'alt-max:', 'maxtime:', 'dry-run', 'keep', 'help']);
if (isset($opts['help'])) {
    echo "Aufruf: php tools/import-delta.php [--date YYYY-MM-DD] [--dir PFAD] [--features P,S,H,PASS,PK]\n"
        . "        [--min-pop 1] [--alt-max 240] [--maxtime 600] [--dry-run] [--keep]\n";
    exit(0);
}

$dir = rtrim((string) ($opts['dir'] ?? ''), '/');
if ($dir === '') {
    $dir = is_dir(dirname(__DIR__, 2) . '/private') ? dirname(__DIR__, 2) . '/private' : dirname(__DIR__) . '/geschuetzt';
}
$features = array_filter(array_map('trim', explode(',', strtoupper((string) ($opts['features'] ?? 'P,S,H,PASS,PK')))));
$minPop = (int) ($opts['min-pop'] ?? 1);
$altMax = max(0, (int) ($opts['alt-max'] ?? 240));
$maxTime = max(0, (int) ($opts['maxtime'] ?? 600));
$dryRun = isset($opts['dry-run']);
$keep = isset($opts['keep']);
$t0 = microtime(true);

function delta_lade($url, $ziel)
{
    $ctx = stream_context_create(['http' => ['timeout' => 180, 'user_agent' => 'notfallblatt-ortdb/1.0']]);
    $data = @file_get_contents($url, false, $ctx);
    if ($data === false && function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true, CURLOPT_TIMEOUT => 180]);
        $data = curl_exec($ch);
        curl_close($ch);
    }
    if (!is_string($data) || $data === '') { return false; }
    return @file_put_contents($ziel, $data) !== false;
}

function delta_finde_und_lade($dir, $datum, $tage)
{
    $basis = 'https://download.geonames.org/export/dump/';
    foreach (nf_delta_datum_kandidaten($datum, $tage) as $tag) {
        $mod = $dir . '/modifications-' . $tag . '.txt';
        $del = $dir . '/deletes-' . $tag . '.txt';
        if (!is_file($mod)) {
            echo 'lade modifications-' . $tag . ".txt ...\n";
            if (!delta_lade($basis . 'modifications-' . $tag . '.txt', $mod)) { continue; }
        }
        if (!is_file($del)) {
            if (!delta_lade($basis . 'deletes-' . $tag . '.txt', $del)) { $del = null; }
        }
        return [$tag, $mod, is_file((string) $del) ? $del : null];
    }
    return [null, null, null];
}

if (!is_dir($dir) && !@mkdir($dir, 0775, true)) {
    fwrite(STDERR, "Verzeichnis $dir nicht vorhanden und nicht anlegbar\n");
    exit(1);
}

list($tag, $modDatei, $delDatei) = delta_finde_und_lade($dir, $opts['date'] ?? null, 8);
if ($tag === null) {
    echo "NICHTS ZU TUN: kein Delta der letzten 8 Tage erreichbar (Netz? Rechte in $dir?)\n";
    exit(0);
}
echo 'Delta: ' . $tag . ' (' . basename((string) $modDatei) . ', ' . ($delDatei ? basename($delDatei) : 'keine Loeschdatei') . ")\n";

try {
    $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    ]);
    $cols = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'")->fetchAll(PDO::FETCH_COLUMN);
    if (!is_array($cols) || !$cols) {
        fwrite(STDERR, "Tabelle orte fehlt – zuerst tools/import-geonames.php laufen lassen\n");
        exit(1);
    }
    $have = array_flip(array_map('strtolower', $cols));
    $altSpalte = 0;
    $q = $pdo->prepare("SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte' AND COLUMN_NAME = 'alt'");
    $q->execute();
    $altSpalte = (int) $q->fetchColumn();
} catch (Throwable $e) {
    fwrite(STDERR, 'Datenbank nicht erreichbar: ' . $e->getMessage() . "\n");
    exit(1);
}

if (!$dryRun) {
    $schreibOk = true;
    try {
        $pdo->beginTransaction();
        $pdo->exec('DELETE FROM orte WHERE geonameid = -1');
        $pdo->rollBack();
    } catch (Throwable $e) {
        $schreibOk = false;
        try { if ($pdo->inTransaction()) { $pdo->rollBack(); } } catch (Throwable $e2) {}
        fwrite(STDERR, 'keine Schreibrechte auf orte (User ' . DB_USER . ' in ' . basename($zusDatei) . '): '
            . $e->getMessage() . "\n"
            . "Der SELECT-only-User aus db-lesen.local.php genuegt hier nicht. Entweder db-schreiben.local.php mit dem\n"
            . "Schreib-User anlegen (wie beim Voll-Import) oder einmalig: GRANT INSERT, DELETE ON " . DB_NAME
            . ".orte TO '" . DB_USER . "'@'localhost';\n");
    }
    if (!$schreibOk) { exit(1); }
}

$altBudget = nf_alt_budget($altSpalte, $altMax);
echo 'alt-Budget: ' . $altBudget . ' Zeichen (Spalte ' . ($altSpalte > 0 ? $altSpalte : 'unbekannt') . ', --alt-max ' . $altMax . ")\n";

$wanted = ['name', 'norm', 'lat', 'lon', 'cc', 'dem', 'pop', 'tz', 'admin1', 'admin3', 'admin4', 'geonameid', 'feat', 'admin2', 'alt', 'alt2', 'alt3', 'iata', 'gh', 'lastmod'];
$insertCols = array_values(array_intersect($wanted, array_keys($have)));
$ph = implode(',', array_fill(0, count($insertCols), '?'));
$stmtIns = $pdo->prepare('INSERT INTO orte (' . implode(',', $insertCols) . ") VALUES ($ph)");
$stmtDel = $pdo->prepare('DELETE FROM orte WHERE geonameid = ?');

$geaendert = 0;
$uebersprungen = 0;
$zeitAus = false;
$fh = @fopen((string) $modDatei, 'r');
if (!$fh) {
    fwrite(STDERR, 'kann ' . $modDatei . " nicht lesen\n");
    exit(1);
}
if (!$dryRun) { $pdo->beginTransaction(); }
while (($line = fgets($fh)) !== false) {
    if ($maxTime > 0 && (microtime(true) - $t0) > $maxTime) { $zeitAus = true; break; }
    $z = nf_delta_zeile($line);
    if (!nf_delta_gewuenscht($z, $features, $minPop)) { $uebersprungen++; continue; }
    $lat = max(-90.0, min(90.0, $z['lat']));
    $lon = max(-180.0, min(180.0, $z['lon']));
    $altTeile = nf_alt_teile($z['alt'], $z['name'], $altBudget);
    $werte = [
        'name' => $z['name'], 'norm' => nf_norm_sql($z['name']), 'lat' => $lat, 'lon' => $lon, 'cc' => $z['cc'],
        'dem' => ($z['dem'] === null ? null : max(-11000, min(9000, $z['dem']))),
        'pop' => ($z['pop'] === null ? null : max(0, min(2147483647, $z['pop']))),
        'tz' => $z['tz'], 'admin1' => $z['admin1'], 'admin3' => $z['admin3'], 'admin4' => $z['admin4'],
        'geonameid' => $z['id'], 'feat' => substr($z['code'], 0, 7), 'admin2' => $z['admin2'],
        'alt' => $altTeile['alt'], 'alt2' => $altTeile['alt2'], 'alt3' => $altTeile['alt3'],
        'iata' => ($z['code'] === 'AIRP' ? nf_alt_iata($z['alt']) : null),
        'gh' => nf_gh_encode($lat, $lon), 'lastmod' => ($z['mod'] === '' ? null : $z['mod']),
    ];
    $row = [];
    foreach ($insertCols as $c) { $row[] = $werte[$c]; }
    $geaendert++;
    if ($dryRun) { continue; }
    $stmtDel->execute([$z['id']]);
    $stmtIns->execute($row);
    if ($geaendert % 500 === 0) {
        $pdo->commit();
        $pdo->beginTransaction();
        echo 'Fortschritt: ' . $geaendert . " Aenderungen\n";
    }
}
fclose($fh);
if (!$dryRun && $pdo->inTransaction()) { $pdo->commit(); }

$geloescht = 0;
if ($delDatei && !$zeitAus) {
    $fh = @fopen((string) $delDatei, 'r');
    if ($fh) {
        $ids = [];
        while (($line = fgets($fh)) !== false) {
            $id = nf_delta_loeschid($line);
            if ($id !== null) { $ids[] = $id; }
            if (count($ids) >= 1000) {
                if (!$dryRun) { $pdo->exec('DELETE FROM orte WHERE geonameid IN (' . implode(',', $ids) . ')'); }
                $geloescht += count($ids);
                $ids = [];
            }
        }
        if ($ids) {
            if (!$dryRun) { $pdo->exec('DELETE FROM orte WHERE geonameid IN (' . implode(',', $ids) . ')'); }
            $geloescht += count($ids);
        }
        fclose($fh);
    }
}

if (!$keep) {
    foreach ([$modDatei, $delDatei] as $f) {
        if ($f && is_file($f)) { @unlink($f); }
    }
}

echo 'Delta ' . $tag . ': ' . $geaendert . ' geaendert/neu, ' . $geloescht . ' geloescht, '
    . $uebersprungen . ' wegen Feature/Auswahl uebersprungen'
    . ($zeitAus ? ' – Zeitbudget erreicht, Rest beim naechsten Lauf' : '')
    . ($dryRun ? ' (--dry-run, nichts geschrieben)' : '')
    . ' [' . round(microtime(true) - $t0, 1) . " s]\n";
exit(0);
