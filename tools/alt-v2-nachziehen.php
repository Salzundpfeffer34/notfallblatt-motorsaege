#!/usr/bin/env php
<?php
/*
 * alt-v2-nachziehen.php – Version 2026-12-15.2
 * alternatenamen aus alternateNamesV2 neu ordnen.
 *
 * Die Versionsnummer steht in dieser ersten Kommentarzeile und in der Konstante
 * SKRIPT_VERSION (erste Ausgabezeile, Log-Kopf, <log>-status.txt).
 *
 * Warum: das Feld `alternatenames` in allCountries.txt kennt keine Sprachen. Die
 * Reihenfolge in alt/alt2/alt3 kommt dort also nur aus der Heuristik in
 * tools/alt-auswahl.php. alternateNamesV2.txt bringt dagegen isolanguage,
 * isPreferredName, isHistoric u. a. – damit stehen die Vorzugsnamen der Sprache
 * («Zurigo» fuer it, «Zurich» fuer en) garantiert vorne.
 *
 * Aufruf (SSH/Cron, einmalig nach einem Vollimport):
 *   php tools/alt-v2-nachziehen.php --altnames /var/www/vhosts/<domain>/private/alternateNamesV2.zip
 *   php tools/alt-v2-nachziehen.php --altnames ... --dry-run        (nichts schreiben)
 *   php tools/alt-v2-nachziehen.php --altnames ... --min-zeichen 200
 *   php tools/alt-v2-nachziehen.php --altnames ... --log private/v2.log  (Ausgabe zusaetzlich in eine Datei)
 *
 * Ablauf:
 *   1. aus `orte` die geonameids holen, deren drei Spalten schon (fast) voll sind
 *      (--min-zeichen, Standard 300 Zeichen zusammen) – nur dort bringt eine
 *      bessere Reihenfolge etwas
 *   2. diese Liste in Pakete (--paket, Standard 5000) teilen; je Paket wird die
 *      Datei einmal gelesen und nur die Namen der gesuchten Orte gesammelt -
 *      Spalten der Zeile: 0 alternateNameId, 1 geonameid, 2 isolanguage,
 *      3 Name, 4 isPreferredName, 5 isShortName, 7 isHistoric - das geonameid
 *      steht also in Spalte 1, nicht in Spalte 0
 *   3. Rang je Name: Vorzugsname 0, Sprache aus --langs 1, sonst 5, historisch 9
 *   4. nf_alt_teile() mit diesem Vorrang -> alt, alt2, alt3 per UPDATE
 *
 * Die Datei wird im Stream gelesen (ZipArchive::getStream), also nicht entpackt;
 * eine bereits entpackte .txt geht auch (--altnames .../alternateNamesV2.txt).
 *
 * Lizenz: (c) GeoNames, https://www.geonames.org – CC BY 4.0
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

// Versionsstempel: steht in der ersten Ausgabezeile, im Log-Kopf und in
// <log>-status.txt. Damit laesst sich pruefen, ob der Upload gegriffen hat.
const SKRIPT_VERSION = '2026-12-15.2';

echo 'alt-v2-nachziehen.php Version ' . SKRIPT_VERSION . "\n";

/**
 * Schreibt eine Fehlermeldung nach STDERR UND merkt sie fuer die Statusdatei.
 * Das Plesk-Panel kuerzt Ausgaben, und STDERR landet nicht im Log - ohne diesen
 * Merker steht in <log>-status.txt bei einem Abbruch nur "- laeuft" und "== Ende".
 */
function v2_fehler(string $text): void
{
    $GLOBALS['v2_fehler_text'] = rtrim($text);
    fwrite(STDERR, $text);
}

require_once __DIR__ . '/alt-auswahl.php';

$opts = getopt('', ['altnames:', 'min-zeichen:', 'paket:', 'langs:', 'alt-max:', 'dry-run', 'max-namen:', 'log:', 'schreiben', 'help']);
if ($opts === false) {
    v2_fehler("FEHLER: ein Argument ist unbekannt - getopt hat abgebrochen.\n"
        . "  Erlaubt: --altnames --min-zeichen --paket --langs --alt-max --max-namen --log --schreiben --dry-run --help\n"
        . "  (Jeder Schalter braucht zwei Bindestriche.)\n");
    exit(1);
}
if (isset($opts['help'])) {
    echo "Aufruf: php tools/alt-v2-nachziehen.php [--altnames alternateNamesV2.zip]\n"
        . "        [--min-zeichen 300] [--paket 5000] [--langs de,fr,it,en,rm,gsw]\n"
        . "        [--alt-max 240] [--max-namen 72] [--log datei]\n"
        . "        [--schreiben]   (ohne diesen Schalter wird NICHTS geschrieben)\n";
    exit(0);
}

$altDatei = (string) ($opts['altnames'] ?? '');
if ($altDatei === '') {
    foreach ([
        __DIR__ . '/../../private/alternateNamesV2.zip',
        __DIR__ . '/../../private/alternateNamesV2.txt',
        __DIR__ . '/../geschuetzt/alternateNamesV2.zip',
        __DIR__ . '/../geschuetzt/alternateNamesV2.txt',
    ] as $k) {
        if (is_file($k)) { $altDatei = $k; echo 'Quelle (Standard): ' . $k . "\n"; break; }
    }
    if ($altDatei === '') {
        v2_fehler("FEHLER: --altnames fehlt und keine Standarddatei gefunden\n"
            . "  erwartet: private/alternateNamesV2.zip (neben httpdocs)\n");
        exit(1);
    }
}
$minZeichen = max(0, (int) ($opts['min-zeichen'] ?? 300));
$paketGroesse = max(100, (int) ($opts['paket'] ?? 5000));
$altMax = max(0, (int) ($opts['alt-max'] ?? 240));
$maxNamen = max(1, (int) ($opts['max-namen'] ?? 72));
// Geschrieben wird NUR mit --schreiben (und ohne --dry-run), Standard ist der Trockenlauf.
$schreiben = isset($opts['schreiben']) && !isset($opts['dry-run']);
$dryRun = !$schreiben;
$langs = array_filter(array_map('strtolower', array_map('trim', explode(',', (string) ($opts['langs'] ?? 'de,fr,it,en,rm,gsw,als,bar')))));
$skipIso = ['link', 'post', 'wkdt', 'iata', 'icao', 'faac', 'abbr'];

$logDatei = (string) ($opts['log'] ?? '');
$logHandle = null;
if ($logDatei !== '') {
    $logHandle = @fopen($logDatei, 'ab');
    if ($logHandle === false) {
        v2_fehler('FEHLER: kann die Logdatei nicht schreiben: ' . $logDatei . "\n");
        exit(1);
    }
    ob_start(function (string $puffer) use ($logHandle): string {
        fwrite($logHandle, $puffer);
        return $puffer;
    });
    echo '== ' . basename(__FILE__) . ' ' . SKRIPT_VERSION . ' ' . date('Y-m-d H:i:s') . ' ' . implode(' ', array_slice((array) ($_SERVER['argv'] ?? []), 1)) . "\n";
    // Kurzfassung in eine eigene kleine Datei (siehe sprachnamen-v2.php).
    $statusDatei = $logDatei . '-status.txt';
    $statusHandle = @fopen($statusDatei, 'wb');
    if ($statusHandle !== false) {
        fwrite($statusHandle, '== ' . basename(__FILE__) . ' ' . SKRIPT_VERSION . ' ' . date('Y-m-d H:i:s') . " - laeuft\n");
        register_shutdown_function(function () use ($statusHandle) {
            if (($GLOBALS['v2_fehler_text'] ?? '') !== '') {
                fwrite($statusHandle, 'FEHLER: ' . $GLOBALS['v2_fehler_text'] . "\n");
            }
            fwrite($statusHandle, '== Ende ' . date('Y-m-d H:i:s') . "\n");
            fclose($statusHandle);
        });
    }
}

if (!is_file($altDatei)) {
    v2_fehler('Datei fehlt: ' . $altDatei . "\n"
        . "  holen: curl -fL -o '$altDatei' https://download.geonames.org/export/dump/alternateNamesV2.zip\n");
    exit(1);
}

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
    v2_fehler("FEHLER: keine Zugangsdatei - gesucht wurde an:\n" . $gesucht
        . '  open_basedir: ' . ($bd === '' ? '(leer)' : $bd) . "\n"
        . "  Vorlage: tools/db-schreiben.example.php (Schreib-User) / tools/db-lesen.example.php (Lese-User) | Diagnose: php tools/pruef-umgebung.php\n");
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

echo 'Zugangsdatei: ' . basename($zusDatei) . "\n";
echo 'Quelle: ' . $altDatei . ' (' . filesize($altDatei) . " Bytes)\n";
echo 'Auswahl: geonameid mit mindestens ' . $minZeichen . ' Zeichen in alt/alt2/alt3' . "\n";
echo 'Sprachen mit Vorrang: ' . implode(',', $langs) . "\n";
echo 'Paket: ' . $paketGroesse . ' Orte, max ' . $maxNamen . ' Namen, Budget ' . $altMax . ' Zeichen' . "\n";
echo $dryRun ? "Modus: --dry-run (nichts wird geschrieben)\n" : "Modus: schreiben\n";
flush();

try {
    $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_TIMEOUT => 20,
    ]);
} catch (Throwable $e) {
    v2_fehler('FEHLER: keine Verbindung zur Datenbank: ' . $e->getMessage() . "\n");
    exit(1);
}

$spalten = [];
try {
    $q = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'");
    $spalten = array_map('strtolower', $q ? $q->fetchAll(PDO::FETCH_COLUMN) : []);
} catch (Throwable $e) {
    $spalten = [];
}
foreach (['alt', 'alt2', 'alt3'] as $c) {
    if (!in_array($c, $spalten, true)) {
        v2_fehler('FEHLER: Spalte `' . $c . "` fehlt - zuerst import-geonames.php laufen lassen\n");
        exit(1);
    }
}

$sql = 'SELECT geonameid FROM orte WHERE CHAR_LENGTH(COALESCE(alt, \'\')) + CHAR_LENGTH(COALESCE(alt2, \'\'))'
    . ' + CHAR_LENGTH(COALESCE(alt3, \'\')) >= ? ORDER BY geonameid';
$st = $pdo->prepare($sql);
$st->execute([$minZeichen]);
$ids = $st->fetchAll(PDO::FETCH_COLUMN);
$gesamt = count($ids);
echo 'Betroffene Orte: ' . $gesamt . "\n";
flush();
if ($gesamt === 0) {
    echo "FERTIG: nichts zu tun (kein Ort ueber der Grenze --min-zeichen)\n";
    exit(0);
}

/*
 * Oeffnet den Dump als Stream. Rueckgabe: [handle, archiv].
 * Wichtig: das ZipArchive-Objekt MUSS am Leben bleiben, solange gelesen wird.
 * Kommt nur das Handle aus der Funktion zurueck, gibt PHP das Archiv frei und
 * schliesst dabei den Stream - er endet dann mitten in der Datei. Symptom:
 * wenige tausend Zeilen, dann FERTIG mit 0 Treffern in 0 s.
 */
/**
 * Waehlt die richtige .txt im Archiv. alternateNamesV2.zip enthaelt auch
 * iso-languagecodes.txt (~7900 Zeilen) - wird die zuerst gefunden, liest das
 * Skript lauter Sprachcode-Zeilen und findet null Namen. Darum: Eintrag mit
 * "alternatenames" im Namen bevorzugen, sonst die groesste .txt nehmen.
 */
function v2_txt_im_zip(ZipArchive $zip): string
{
    $treffer = '';
    $groesster = '';
    $groesste = -1;
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $name = (string) $zip->getNameIndex($i);
        if (strtolower(substr($name, -4)) !== '.txt') { continue; }
        if ($treffer === '' && stripos($name, 'alternatenames') !== false) { $treffer = $name; }
        $stat = $zip->statIndex($i);
        $groesse = is_array($stat) ? (int) $stat['size'] : 0;
        if ($groesse > $groesste) { $groesste = $groesse; $groesster = $name; }
    }
    return $treffer !== '' ? $treffer : $groesster;
}

function v2_stream(string $datei): array {
    if (strtolower(substr($datei, -4)) === '.txt') {
        $fh = @fopen($datei, 'rb');
        return [$fh === false ? null : $fh, null];
    }
    if (!class_exists('ZipArchive')) {
        v2_fehler("FEHLER: ZipArchive fehlt - alternateNamesV2.zip bitte entpacken und --altnames .../alternateNamesV2.txt verwenden\n");
        return [null, null];
    }
    $zip = new ZipArchive();
    if ($zip->open($datei) !== true) {
        v2_fehler("FEHLER: kann $datei nicht oeffnen\n");
        return [null, null];
    }
    $treffer = v2_txt_im_zip($zip);
    if ($treffer !== '') {
        $fh = $zip->getStream($treffer);
        return [$fh === false ? null : $fh, $zip];
    }
    v2_fehler("FEHLER: keine .txt im Archiv\n");
    return [null, $zip];
}

$update = $pdo->prepare('UPDATE orte SET alt = ?, alt2 = ?, alt3 = ? WHERE geonameid = ?');
$namenStmt = $pdo->prepare('SELECT geonameid, name FROM orte WHERE geonameid IN (');
$pakete = array_chunk($ids, $paketGroesse);
$geaendert = 0;
$leer = 0;
$t0 = microtime(true);

foreach ($pakete as $nr => $paket) {
    $ziele = [];
    foreach ($paket as $gid) { $ziele[(int) $gid] = true; }
    $sammel = [];
    [$fh, $zipArchiv] = v2_stream($altDatei);
    if ($fh === null) {
        exit(1);
    }
    $zeilen = 0;
    while (($line = fgets($fh)) !== false) {
        $zeilen++;
        $p = explode("\t", rtrim($line, "\n"));
        if (count($p) < 4 || !ctype_digit($p[1])) { continue; }
        $gid = (int) $p[1];
        if (!isset($ziele[$gid])) { continue; }
        $iso = strtolower(trim((string) $p[2]));
        if ($iso === '' || in_array($iso, $skipIso, true)) { continue; }
        $name = trim(str_replace(['|', "\t", "\r"], ' ', (string) $p[3]));
        if ($name === '') { continue; }
        $historisch = isset($p[7]) && $p[7] === '1';
        $vorzug = isset($p[4]) && $p[4] === '1';
        if ($historisch) {
            $rang = 9;
        } elseif ($vorzug) {
            $rang = 0;
        } elseif (in_array($iso, $langs, true)) {
            $rang = 1;
        } else {
            $rang = 5;
        }
        if (!isset($sammel[$gid])) { $sammel[$gid] = []; }
        if (count($sammel[$gid]) >= 160) { continue; }
        $sammel[$gid][] = [$rang, $name];
    }
    fclose($fh);
    $zipArchiv = null;
    if ($zeilen < 100000) {
        echo 'Hinweis: Paket ' . ($nr + 1) . ' hat nur ' . $zeilen . " Zeilen gelesen (Stream zu frueh zu Ende?).\n";
    }

    $platzhalter = implode(',', array_fill(0, count($paket), '?'));
    $namenStmt = $pdo->prepare('SELECT geonameid, name FROM orte WHERE geonameid IN (' . $platzhalter . ')');
    $namenStmt->execute(array_map('intval', $paket));
    $hauptnamen = [];
    foreach ($namenStmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $hauptnamen[(int) $r['geonameid']] = (string) $r['name'];
    }

    if (!$dryRun) { $pdo->beginTransaction(); }
    foreach ($paket as $gid) {
        $gid = (int) $gid;
        if (empty($sammel[$gid])) { $leer++; continue; }
        $vorrang = [];
        $teile = [];
        foreach ($sammel[$gid] as $e) {
            $teile[] = $e[1];
            if (!isset($vorrang[$e[1]]) || $e[0] < $vorrang[$e[1]]) { $vorrang[$e[1]] = $e[0]; }
        }
        $res = nf_alt_teile(implode(',', $teile), $hauptnamen[$gid] ?? '', $altMax, 60, $maxNamen, $vorrang);
        if ($dryRun) {
            if ($geaendert < 5) {
                echo '  ' . $geaendert . ') ' . ($hauptnamen[$gid] ?? '?') . ' [' . $gid . "]\n"
                    . '     alt:  ' . $res['alt'] . "\n"
                    . '     alt2: ' . $res['alt2'] . "\n"
                    . '     alt3: ' . $res['alt3'] . "\n";
            }
        } else {
            $update->execute([$res['alt'], $res['alt2'], $res['alt3'], $gid]);
        }
        $geaendert++;
    }
    if (!$dryRun) { $pdo->commit(); }

    $pct = $gesamt > 0 ? round(100 * min($gesamt, ($nr + 1) * $paketGroesse) / $gesamt, 1) : 0;
    echo 'Paket ' . ($nr + 1) . '/' . count($pakete) . ' (' . $pct . ' %) - ' . $zeilen . ' Zeilen gelesen, '
        . $geaendert . ' Orte geschrieben, ' . $leer . " ohne V2-Namen\n";
    flush();
}

// Waeren die geonameids aus der falschen Spalte gelesen worden (Spalte 0 statt 1),
// blieben fast alle Orte ohne V2-Namen - darum hier eine Warnung statt einer
// stillen Erfolgsmeldung.
$leerWarnung = '';
if (!$dryRun && $geaendert > 0 && $leer > $geaendert) {
    $leerWarnung = 'Hinweis: ' . $leer . ' Orte ohne V2-Namen gegen ' . $geaendert . " mit Namen.\n"
        . "  Stimmt die geonameid-Spalte im Dump? Sie ist Spalte 1 (Spalte 0 ist alternateNameId).\n";
    echo $leerWarnung;
}

echo 'FERTIG: ' . $geaendert . ' Orte neu geordnet' . ($leer > 0 ? ', ' . $leer . ' ohne V2-Namen' : '')
    . ($dryRun ? ' (--dry-run, nichts geschrieben)' : '') . ' - ' . round(microtime(true) - $t0) . " s\n";
if (isset($statusHandle) && is_resource($statusHandle)) {
    fwrite($statusHandle, 'FERTIG: ' . $geaendert . ' Orte neu geordnet' . ($leer > 0 ? ', ' . $leer . ' ohne V2-Namen' : '')
        . ($dryRun ? ' (--dry-run)' : '') . ' - ' . round(microtime(true) - $t0) . " s\n");
    if ($leerWarnung !== '') {
        fwrite($statusHandle, $leerWarnung);
    }
}

if ($logHandle !== null) {
    echo '== Ende ' . date('Y-m-d H:i:s') . "\n";
    ob_end_flush();
    fclose($logHandle);
}

