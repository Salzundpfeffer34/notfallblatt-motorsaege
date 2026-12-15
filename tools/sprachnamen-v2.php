#!/usr/bin/env php
<?php
/*
 * sprachnamen-v2.php – Version 2026-12-15.2
 * Sprachspalten (name_de, name_fr, name_it, name_en, name_es, name_rm) aus
 * alternateNamesV2 fuellen.
 *
 * Die Versionsnummer steht an drei Stellen: hier in der ersten Kommentarzeile,
 * in der Konstante SKRIPT_VERSION (weiter unten) und damit in der ersten
 * Ausgabezeile, im Log-Kopf und in <log>-status.txt. Zum Pruefen, ob der Upload
 * gegriffen hat, genuegt ein Blick in die ersten Zeilen dieser Datei.
 *
 * Warum: `allCountries.txt` kennt keine Sprachen, `alternateNamesV2.txt` schon
 * (isolanguage + isPreferredName). Mit einer Spalte pro Sprache steht der
 * franzoesische Name («Zurich») direkt in `name_fr` – die Suche kann ihn dann
 * indexiert als Praefix finden, statt dreimal `alt` mit %..% zu durchlaufen.
 *
 * Aufruf (SSH/Cron, einmalig):
 *   php tools/sprachnamen-v2.php --altnames /var/www/vhosts/<domain>/private/alternateNamesV2.zip
 *   php tools/sprachnamen-v2.php --altnames ... --dry-run
 *   php tools/sprachnamen-v2.php --altnames ... --index      (legt auch Indizes an)
 *   php tools/sprachnamen-v2.php --altnames ... --log private/v2.log  (Ausgabe zusaetzlich in eine Datei)
 *
 * Ablauf:
 *   1. fehlende Spalten anlegen (name_<lang> VARCHAR(120) NULL), mit --index auch
 *      einen Index je Sprache (macht die Praefix-Suche in ort-db.php schnell)
 *   2. alternateNamesV2 im Stream lesen (ZipArchive::getStream, kein Entpacken);
 *      Spalten der Zeile: 0 alternateNameId, 1 geonameid, 2 isolanguage,
 *      3 Name, 4 isPreferredName, 5 isShortName, 6 isColloquial, 7 isHistoric -
 *      das geonameid steht also in Spalte 1, nicht in Spalte 0
 *   3. Vorzugs-/Kurznamen der gewuenschten Sprachen zuerst - sie duerfen eine
 *      vorhandene Zelle ueberschreiben. Historische und link/post/wkdt/Code-
 *      Eintraege fallen weg. Namen OHNE Vorzugskennzeichen fuellen nur leere
 *      Zellen: GeoNames markiert zum Beispiel bei Zuerich nur `en` (Zurich)
 *      und `de` (Zuerich) als "official" - `fr` (Zurich), `it` (Zurigo) und
 *      `rm` (Turitg) tragen kein Kennzeichen und kaemen sonst nie in die
 *      Spalte. Mit --nur-vorzug bleibt es beim strengen Verhalten.
 *   4. paketweise `UPDATE orte SET name_<lang> = ? WHERE geonameid = ?`
 *      (mehrere Sprachen zu einem Ort sind getrennte UPDATEs – kein Puffern
 *      noetig, der Speicher bleibt konstant)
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

echo 'sprachnamen-v2.php Version ' . SKRIPT_VERSION . "\n";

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

$opts = getopt('', ['altnames:', 'langs:', 'dry-run', 'index', 'paket:', 'log:', 'entpacken', 'behalten', 'schreiben', 'nur-vorzug', 'help']);
// getopt() gibt false zurueck, sobald ein Schalter unbekannt ist (z. B. ein
// Bindestrich zu wenig) - und bricht dann ab: alles danach ist verloren. Darum
// hier eine klare Meldung statt der Aufrufhilfe.
if ($opts === false) {
    v2_fehler("FEHLER: ein Argument ist unbekannt - getopt hat abgebrochen.\n"
        . "  Erlaubt: --altnames --langs --paket --index --log --entpacken --behalten --schreiben --nur-vorzug --dry-run --help\n"
        . "  (Jeder Schalter braucht zwei Bindestriche.)\n");
    exit(1);
}
if (isset($opts['help'])) {
    echo "Aufruf: php tools/sprachnamen-v2.php [--altnames alternateNamesV2.zip]\n"
        . "        [--langs de,fr,it,en,es,rm] [--paket 5000] [--index] [--log datei]\n"
        . "        [--entpacken [--behalten]]   (ZIP vorher entpacken, Stream umgehen)\n"
        . "        [--nur-vorzug]               (nur Vorzugs-/Kurznamen, keine Luecken fuellen)\n"
        . "        [--schreiben]                (ohne diesen Schalter wird NICHTS geschrieben)\n";
    exit(0);
}

$altDatei = (string) ($opts['altnames'] ?? '');
if ($altDatei === '') {
    foreach ([
        __DIR__ . '/../../private/alternateNamesV2.zip',
        __DIR__ . '/../../private/alternateNamesV2.txt',
        __DIR__ . '/../geschuetzt/alternateNamesV2.zip',
        __DIR__ . '/../geschuetzt/alternateNamesV2.txt',
        __DIR__ . '/../../private/postal/allCountries.txt',
    ] as $k) {
        if (is_file($k)) { $altDatei = $k; echo 'Quelle (Standard): ' . $k . "\n"; break; }
    }
    if ($altDatei === '') {
        v2_fehler("FEHLER: --altnames fehlt und keine Standarddatei gefunden\n"
            . "  erwartet: private/alternateNamesV2.zip (neben httpdocs)\n");
        exit(1);
    }
}
// Geschrieben wird NUR mit --schreiben (und ohne --dry-run). Standard ist der
// Trockenlauf: faellt in der Aufgabenzeile ein Zeichen weg, ist der Schalter
// unbekannt, getopt bricht ab - dann bleibt es beim harmlosen Trockenlauf.
$schreiben = isset($opts['schreiben']) && !isset($opts['dry-run']);
$dryRun = !$schreiben;
$mitIndex = isset($opts['index']);
// Ohne --nur-vorzug werden auch Namen ohne Vorzugskennzeichen geschrieben, aber
// nur in leere Zellen (siehe v2_brauchbar und den UPDATE mit IS NULL).
$fuellen = !isset($opts['nur-vorzug']);
$paket = max(200, (int) ($opts['paket'] ?? 5000));
$langs = [];
foreach (explode(',', (string) ($opts['langs'] ?? 'de,fr,it,en,es,rm')) as $l) {
    $l = strtolower(preg_replace('/[^a-z]/', '', $l));
    if ($l !== '') { $langs[] = $l; }
}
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
    // Kurzfassung in eine eigene, kleine Datei: dort stehen nur die Zaehler und die
    // FERTIG-Zeile. Damit muss man im Plesk-Panel (das lange Ausgaben kuerzt) nie
    // im Log scrollen, sondern oeffnet einfach <log>-status.txt.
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

if (isset($opts['entpacken']) && strtolower(substr($altDatei, -4)) !== '.txt') {
    $altDatei = v2_entpacken($altDatei, isset($opts['behalten']));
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
echo 'Sprachen: ' . implode(',', $langs) . "\n";
if ($dryRun) {
    echo "Modus: Trockenlauf (nichts wird geschrieben)\n";
} else {
    echo "Modus: SCHREIBEN - Spalten anlegen, UPDATEs ausfuehren\n";
}
echo $fuellen
    ? "Luecken: Namen ohne Vorzugskennzeichen fuellen leere Zellen\n"
    : "Luecken: nur Vorzugs-/Kurznamen (--nur-vorzug)\n";
flush();

/**
 * Verbindungsoptionen. MYSQL_ATTR_FOUND_ROWS laesst rowCount() bei UPDATE die
 * getroffenen Zeilen zaehlen statt nur die geaenderten - sonst meldet ein
 * zweiter Lauf "0 Treffer", obwohl alle UPDATEs eine Zeile gefunden haben.
 */
function v2_pdo_optionen(): array
{
    $optionen = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_TIMEOUT => 20,
    ];
    if (defined('PDO::MYSQL_ATTR_FOUND_ROWS')) {
        $optionen[PDO::MYSQL_ATTR_FOUND_ROWS] = true;
    }
    return $optionen;
}

try {
    $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, v2_pdo_optionen());
} catch (Throwable $e) {
    v2_fehler('FEHLER: keine Verbindung zur Datenbank: ' . $e->getMessage() . "\n");
    exit(1);
}

function spalten(PDO $pdo): array
{
    try {
        $q = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'");
        return array_map('strtolower', $q ? $q->fetchAll(PDO::FETCH_COLUMN) : []);
    } catch (Throwable $e) {
        return [];
    }
}

$spalten = spalten($pdo);
if (!in_array('geonameid', $spalten, true)) {
    v2_fehler("FEHLER: Spalte `geonameid` fehlt - zuerst import-geonames.php laufen lassen\n");
    exit(1);
}

foreach ($langs as $l) {
    $c = 'name_' . $l;
    if (!in_array($c, $spalten, true)) {
        if ($dryRun) {
            echo 'Spalte `' . $c . "` fehlt (--dry-run, wuerde angelegt und gefuellt)\n";
            $spalten[] = $c;
            continue;
        }
        $pdo->exec('ALTER TABLE orte ADD COLUMN `' . $c . '` VARCHAR(120) NULL');
        echo 'Spalte `' . $c . "` hinzugefuegt\n";
        if ($mitIndex) {
            try {
                $pdo->exec('ALTER TABLE orte ADD KEY `idx_' . $c . '` (`' . $c . '`)');
                echo 'Index `idx_' . $c . "` angelegt\n";
            } catch (Throwable $e) {
                echo 'Index `idx_' . $c . '` nicht angelegt: ' . $e->getMessage() . "\n";
            }
        }
        $spalten[] = $c;
    }
    flush();
}

$stmts = [];
$fuellStmts = [];
$zaehler = array_fill_keys($langs, 0);
$gefuellt = array_fill_keys($langs, 0);
$gefuelltTreffer = array_fill_keys($langs, 0);
if (!$zaehler) {
    v2_fehler("FEHLER: keine Sprache in --langs\n");
    exit(1);
}
if (!$dryRun) {
    foreach ($langs as $l) {
        $stmts[$l] = $pdo->prepare('UPDATE orte SET `name_' . $l . '` = ? WHERE geonameid = ?');
        if ($fuellen) {
            $fuellStmts[$l] = $pdo->prepare('UPDATE orte SET `name_' . $l . '` = ? WHERE geonameid = ? AND `name_' . $l . '` IS NULL');
        }
    }
}

/**
 * Prueft einen Namen, der kein Vorzugskennzeichen hat, bevor er eine leere Zelle
 * fuellt. Ohne diese Filter landen Codes (ZRH, CHZRH), reine Zahlen, Romanisierungen
 * in Kleinschreibung (zyryk, zywrh) und ganze Saetze in den Sprachspalten.
 */
function v2_brauchbar(string $name): bool
{
    if (nf_alt_laenge($name) < 2 || nf_alt_laenge($name) > 60) { return false; }
    if (preg_match('/^\d+$/', $name) === 1) { return false; }
    if (preg_match('/^[A-Z]{2,5}$/', $name) === 1) { return false; }
    if (preg_match('/\p{L}/u', $name) !== 1) { return false; }
    if (preg_match('/\p{Lu}/u', $name) !== 1) { return false; }
    return true;
}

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

/**
 * Entpackt den Dump neben das Archiv (ZipArchive::extractTo) und gibt den Pfad der
 * .txt zurueck. Das umgeht den Stream-Pfad vollstaendig: getStream() endet auf
 * manchen PHP-Builds nach wenigen tausend Zeilen (GH-17787), extractTo nicht.
 * Ohne --behalten wird die .txt am Ende des Laufs wieder geloescht.
 */
function v2_entpacken(string $zipDatei, bool $behalten): string
{
    if (!class_exists('ZipArchive')) {
        v2_fehler("FEHLER: ZipArchive fehlt - bitte von Hand entpacken und die .txt mit --altnames uebergeben\n");
        exit(1);
    }
    $ziel = dirname($zipDatei);
    $zip = new ZipArchive();
    if ($zip->open($zipDatei) !== true) {
        v2_fehler('FEHLER: kann ' . $zipDatei . " nicht oeffnen\n");
        exit(1);
    }
    $treffer = v2_txt_im_zip($zip);
    if ($treffer === '') {
        v2_fehler("FEHLER: keine .txt im Archiv\n");
        exit(1);
    }
    $stat = $zip->statName($treffer);
    $groesse = is_array($stat) ? (int) $stat['size'] : 0;
    echo 'Datei im Archiv: ' . $treffer . ' (' . $groesse . " Bytes unkomprimiert, "
        . $zip->numFiles . " Eintraege)\n";
    if ($groesse < 1000000) {
        v2_fehler("FEHLER: diese .txt ist zu klein fuer alternateNamesV2 (" . $groesse . " Bytes)\n");
        exit(1);
    }
    echo 'Entpacke nach ' . $ziel . " ...\n";
    flush();
    $tStart = microtime(true);
    if (!$zip->extractTo($ziel, $treffer)) {
        v2_fehler("FEHLER: entpacken fehlgeschlagen ($treffer)\n");
        exit(1);
    }
    $zip->close();
    $txt = rtrim($ziel, '/') . '/' . basename($treffer);
    if (!is_file($txt)) {
        v2_fehler('FEHLER: ' . $txt . " wurde nicht angelegt\n");
        exit(1);
    }
    echo 'Entpackt: ' . $txt . ' (' . filesize($txt) . ' Bytes, ' . round(microtime(true) - $tStart) . " s)\n";
    flush();
    if (!$behalten) {
        register_shutdown_function(function () use ($txt) {
            @unlink($txt);
        });
    }
    return $txt;
}

/*
 * Oeffnet den Dump als Stream. Rueckgabe: [handle, archiv].
 * Wichtig: das ZipArchive-Objekt MUSS am Leben bleiben, solange gelesen wird.
 * Kommt nur das Handle aus der Funktion zurueck, gibt PHP das Archiv frei und
 * schliesst dabei den Stream - er endet dann mitten in der Datei. Symptom:
 * wenige tausend Zeilen, dann FERTIG mit 0 Treffern in 0 s.
 */
function v2_stream(string $datei): array
{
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

[$fh, $zipArchiv] = v2_stream($altDatei);
if ($fh === null) {
    exit(1);
}

$zeilen = 0;
$geschrieben = 0;
$treffer = 0;
$trefferGefuellt = 0;
$t0 = microtime(true);
if (!$dryRun) { $pdo->beginTransaction(); }
while (($line = fgets($fh)) !== false) {
    $zeilen++;
    $p = explode("\t", rtrim($line, "\n"));
    if (count($p) < 4 || !ctype_digit($p[1])) { continue; }
    $iso = strtolower(trim((string) $p[2]));
    if ($iso === '' || in_array($iso, $skipIso, true) || !isset($zaehler[$iso])) { continue; }
    // Vorzugsname (4) oder Kurzname (5): darf eine vorhandene Zelle ueberschreiben.
    // Alle anderen fuellen nur, wo noch nichts steht - darum gewinnt der Vorzugsname
    // unabhaengig von der Reihenfolge in der Datei.
    $vorzug = (isset($p[4]) && $p[4] === '1') || (isset($p[5]) && $p[5] === '1');
    if (!$vorzug && !$fuellen) { continue; }
    if (isset($p[7]) && $p[7] === '1') { continue; }
    $name = trim(str_replace(['|', "\t", "\r"], ' ', (string) $p[3]));
    if ($name === '' || nf_alt_laenge($name) > 120) { continue; }
    if (!$vorzug && !v2_brauchbar($name)) { continue; }
    if ($dryRun) {
        if ($geschrieben < 5) {
            echo '  z. B. ' . $p[1] . ' ' . $iso . ' -> ' . $name
                . ($vorzug ? '' : ' (nicht bevorzugt)') . "\n";
        }
    } elseif ($vorzug) {
        $stmts[$iso]->execute([$name, (int) $p[1]]);
        $treffer += $stmts[$iso]->rowCount();
    } else {
        $fuellStmts[$iso]->execute([$name, (int) $p[1]]);
        $g = $fuellStmts[$iso]->rowCount();
        $trefferGefuellt += $g;
        $gefuelltTreffer[$iso] += $g;
    }
    if ($vorzug) { $zaehler[$iso]++; } else { $gefuellt[$iso]++; }
    $geschrieben++;
    if (!$dryRun && $geschrieben % $paket === 0) {
        $pdo->commit();
        $pdo->beginTransaction();
        if ($geschrieben % ($paket * 20) === 0) {
            echo 'Fortschritt: ' . $zeilen . ' Zeilen, ' . $geschrieben . ' Namen, '
                . round(microtime(true) - $t0) . " s\n";
            flush();
        }
    }
}
if (!$dryRun && $pdo->inTransaction()) { $pdo->commit(); }
fclose($fh);
$zipArchiv = null;
if ($zeilen < 100000) {
    echo 'Hinweis: nur ' . $zeilen . " Zeilen gelesen - fuer alternateNamesV2 ist das zu wenig (Stream zu frueh zu Ende?).\n";
}

// Trefferzahl: ohne sie sieht ein Lauf mit falscher geonameid-Spalte wie ein
// Erfolg aus (Zaehler stimmen, nur in der Tabelle steht nichts).
$hitsGesamt = $treffer + $trefferGefuellt;
$trefferText = $dryRun ? '' : ' - ' . $hitsGesamt . ' Treffer in orte'
    . ($trefferGefuellt > 0 ? ' (davon ' . $trefferGefuellt . ' aus nicht bevorzugten Namen)' : '');
// Nur die Vorzugsnamen beurteilen: sie werden fuer jeden Ort im Dump versucht.
// Die Namen ohne Kennzeichen treffen zwangslaeufig selten - sie gelten auch fuer
// Objekte, die gar nicht in `orte` stehen, und nur fuer leere Zellen.
$trefferWarnung = '';
$vorzugVersuche = array_sum($zaehler);
if (!$dryRun && $vorzugVersuche > 0 && $treffer * 2 < $vorzugVersuche) {
    $trefferWarnung = 'Hinweis: nur ' . $treffer . ' von ' . $vorzugVersuche . " Vorzugsnamen haben eine Zeile getroffen.\n"
        . "  Stimmt die geonameid-Spalte im Dump? Sie ist Spalte 1 (Spalte 0 ist alternateNameId).\n";
    echo $trefferWarnung;
}

foreach ($zaehler as $l => $n) {
    echo '  ' . $l . ': ' . $n . ' Namen'
        . ($gefuellt[$l] > 0
            ? ' + ' . $gefuellt[$l] . ' ohne Kennzeichen (' . $gefuelltTreffer[$l] . ' geschrieben)'
            : '') . "\n";
}
if (isset($statusHandle) && is_resource($statusHandle)) {
    foreach ($zaehler as $l => $n) {
        fwrite($statusHandle, '  ' . $l . ': ' . $n . ' Namen'
            . ($gefuellt[$l] > 0
                ? ' + ' . $gefuellt[$l] . ' ohne Kennzeichen (' . $gefuelltTreffer[$l] . ' geschrieben)'
                : '') . "\n");
    }
    fwrite($statusHandle, 'FERTIG: ' . $geschrieben . ' Sprachnamen aus ' . $zeilen . ' Zeilen'
        . ($dryRun ? ' (--dry-run)' : $trefferText) . ' - ' . round(microtime(true) - $t0) . " s\n");
    if ($trefferWarnung !== '') {
        fwrite($statusHandle, $trefferWarnung);
    }
}
echo 'FERTIG: ' . $geschrieben . ' Sprachnamen aus ' . $zeilen . ' Zeilen'
    . ($dryRun ? ' (--dry-run, nichts geschrieben)' : $trefferText) . ' - '
    . round(microtime(true) - $t0) . " s\n";

if ($logHandle !== null) {
    echo '== Ende ' . date('Y-m-d H:i:s') . "\n";
    ob_end_flush();
    fclose($logHandle);
}

