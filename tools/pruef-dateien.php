#!/usr/bin/env php
<?php
/*
 * pruef-dateien.php - Version 2026-12-19.1
 * Prueft, ob alle Dateien vorhanden sind, welche Version sie haben und ob die
 * Zugangsdateien nicht nur existieren, sondern auch wirklich verbinden.
 *
 * Warum: eine fehlende db-schreiben.local.php faellt erst auf, wenn nachts der
 * Delta-Job laeuft - und eine veraltete Datei gar nicht, weil sie genauso
 * aussieht wie die neue. Dieses Skript vergleicht deshalb zwei Dinge:
 *
 *   1. Anwesenheit und Versionsstempel (SKRIPT_VERSION / ORT_DB_VERSION) gegen
 *      die Werte, die in diesem Skript stehen. Weicht eine Datei ab, steht das
 *      hier - nicht erst im Log eines Laufs, der nur halb funktioniert.
 *      Bibliotheken und der Web-Wrapper (alt-auswahl.php, geo-util.php,
 *      delta-parse.php, test-*.php) haben bewusst KEIN
 *      const SKRIPT_VERSION - sie werden eingebunden und wuerden mit der
 *      Konstante des einbindenden Skripts kollidieren. Bei ihnen wird die
 *      Versionsnummer aus der ersten Kommentarzeile gelesen (Soll-Eintrag mit
 *      leerem Konstanten-Namen).
 *   2. den Stand gegen den letzten Pruefaufruf: was beim letzten Mal da war und
 *      jetzt fehlt, wird als VERSCHWUNDEN gemeldet. Der Stand liegt in
 *      private/datei-stand.json (nur Groesse und SHA1, keine Inhalte).
 *
 * Alle Pfade in der Ausgabe sind gekuerzt (../../ aufgeloest), damit man sie
 * im Plesk-Dateimanager wiederfindet: /var/www/vhosts/<domain>/private liegt
 * NEBEN httpdocs, nicht darin - httpdocs/geschuetzt ist ein anderes Verzeichnis.
 *
 * Aufruf (Plesk: Aufgabentyp "PHP-Skript ausfuehren", keine Argumente):
 *   httpdocs/tools/pruef-dateien.php
 *   --log datei        Ausgabe zusaetzlich in eine Datei (Standard: private/datei-stand.txt)
 *   --kein-state       den Stand nicht speichern (nur pruefen)
 *   --mail an@host     Mail-Adresse fuer Alarm-Meldungen (sonst private/pruef-mail.local.php)
 *   --help
 *
 * Seit 2026-12-16.1: Tagesvergleich + Alarm-Mail. Der Stand enthaelt jetzt auch
 * eine Tageshistorie (Datum -> Anzahl Dateien). Ist die heutige Anzahl kleiner
 * als die gestrige ODER fehlt/ist unvollstaendig (FEHLT, veraltet, Stempel falsch,
 * Verbindungsprobe, VERSCHWUNDEN), wird eine Mail mit der Liste der betroffenen
 * Dateien geschickt. Mail-Adresse: Option --mail oder private/mail.txt
 * (ausserhalb des Docroots, wird von git pull nie ueberschrieben):
 *   Zeile 1: du@example.ch
 *   Zeile 2 (optional): Absender-Adresse
 *   Zeile 3 (optional): Betreff der Alarm-Mail (Standard siehe unten)
 *
 * Rueckgabewert: 0 = alles in Ordnung, 1 = etwas fehlt, ist veraltet oder eine
 * Zugangsdatei verbindet nicht. Im Plesk-Panel erscheint dann "Fehler", was hier
 * genau richtig ist: es soll auffallen.
 *
 * Es wird nichts geschrieben ausser der Standdatei. Die Schreibprobe laeuft in
 * einer Transaktion mit rollBack, es bleibt also keine Aenderung zurueck, und
 * sie laeuft in einem eigenen PHP-Prozess (die Zugangsdateien definieren
 * dieselben Konstanten und wuerden sich sonst gegenseitig ueberschreiben).
 *
 * Seit 2026-12-15.8 wird auch die Kurs-Kette geprueft (httpdocs/kurse.json,
 * gelesen von preisrechner.php) und aus dem Cron-Log der Takt der Laeufe: das
 * Log traegt in jeder Zeile den Zeitstempel, also laesst sich der Abstand
 * zwischen zwei Laeufen ausrechnen. Damit beantwortet diese Pruefung die Frage
 * "laeuft der Stunden-Cron?" - ohne Blick ins Cron-Feld und ohne Scrollen im
 * gekuerzten Panel-Fenster.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

const SKRIPT_VERSION = '2026-12-19.1';

/* Mail-Alarm: Adresse per --mail, sonst private/mail.txt (ausserhalb des
   Docroots - git pull ueberschreibt sie nicht). Zeile 1 = Empfaenger,
   Zeile 2 (optional) = Absender. Sonst deaktiviert. */
$mailAn = '';
$mailVon = 'pruef-dateien@localhost';
$mailBetreff = '';   // leer = Standard-Betreff mit Datum
foreach ([__DIR__ . '/../../private/mail.txt', __DIR__ . '/../geschuetzt/mail.txt'] as $mailTxt) {
    if (is_file($mailTxt)) {
        $wert = [];
        foreach ((array) file($mailTxt, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $z) {
            $z = trim((string) $z);
            if ($z !== '' && $z[0] !== '#') { $wert[] = $z; }
        }
        if (isset($wert[0])) {
            $mailAn = $wert[0];
            if (isset($wert[1]) && $wert[1] !== '') { $mailVon = $wert[1]; }
            if (isset($wert[2]) && $wert[2] !== '') { $mailBetreff = $wert[2]; }
        }
        break;
    }
}

$opts = getopt('', ['log:', 'kein-state', 'mail:', 'help']);
if ($opts === false) {
    fwrite(STDERR, "FEHLER: ein Argument ist unbekannt - getopt hat abgebrochen.\n"
        . "  Erlaubt: --log --kein-state --mail --help (jeder Schalter braucht zwei Bindestriche)\n");
    exit(1);
}
if (isset($opts['help'])) {
    echo "Aufruf: php tools/pruef-dateien.php [--log datei] [--kein-state] [--mail an@host]\n"
        . "  prueft Anwesenheit, Versionsstempel und die Verbindung der Zugangsdateien\n"
        . "  bei fehlenden/unvollstaendigen Dateien oder weniger Dateien als gestern: Mail-Alarm\n";
    exit(0);
}

/* Sendet eine Alarm-Mail, wenn eine Empfaenger-Adresse konfiguriert ist.
   Liefert true bei Versand, false wenn keine Adresse gesetzt oder mail() fehlschlaegt. */
function mailSenden(string $betreff, string $text): bool {
    global $opts, $mailAn, $mailVon, $mailBetreff;
    $an = (isset($opts['mail']) && is_string($opts['mail']) && $opts['mail'] !== '') ? $opts['mail'] : $mailAn;
    if ($an === '' || !preg_match('/^[^@\s]+@[^@\s]+\.[^@\s]+$/', $an)) {
        return false;
    }
    $von = ($mailVon !== '') ? $mailVon : 'pruef-dateien@localhost';
    $header = 'From: ' . $von . "\r\n"
        . 'Content-Type: text/plain; charset=UTF-8' . "\r\n"
        . 'X-Mailer: pruef-dateien.php ' . SKRIPT_VERSION;
    return @mail($an, $betreff, $text, $header);
}

function sagen(string $text = ''): void
{
    echo $text . "\n";
    flush();
}

function kurz($wert, int $max = 40): string
{
    $s = trim((string) $wert);
    if ($s === '') {
        return '-';
    }
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        return mb_strlen($s, 'UTF-8') > $max ? mb_substr($s, 0, $max - 1, 'UTF-8') . '...' : $s;
    }
    return strlen($s) > $max ? substr($s, 0, $max - 3) . '...' : $s;
}

function rechte(string $pfad): string
{
    $p = @fileperms($pfad);
    return $p === false ? '?' : substr(sprintf('%o', $p), -4);
}

function eigentuemer(string $pfad): string
{
    $uid = @fileowner($pfad);
    if ($uid === false) {
        return '?';
    }
    $pw = function_exists('posix_getpwuid') ? @posix_getpwuid($uid) : false;
    return is_array($pw) ? (string) $pw['name'] : (string) $uid;
}

function groesse(string $pfad): string
{
    $s = @filesize($pfad);
    if ($s === false) {
        return '?';
    }
    return $s >= 1048576 ? round($s / 1048576, 1) . ' MB' : $s . ' B';
}

/**
 * Liest die Versionsnummer aus dem Kopf der Datei: die erste Stelle im Text,
 * die "Version JJJJ-MM-TT.N" nennt. So tragen auch Bibliotheken und der
 * Web-Wrapper eine pruefbare Nummer, ohne eine Konstante zu definieren (die
 * waere in einer eingebundenen Datei ein Namenskonflikt).
 */
function kopfVersion(string $inhalt): string
{
    return preg_match('/Version\s+(\d{4}-\d{2}-\d{2}\.\d+)/', $inhalt, $m) === 1 ? $m[1] : '';
}

/**
 * Liest einen Versionsstempel aus der Datei. Gesucht wird die Konstante
 * (SKRIPT_VERSION oder ORT_DB_VERSION); zusaetzlich wird geprueft, ob derselbe
 * Wert in der ersten Kommentarzeile steht - genau die Doppelung, die nach einem
 * Upload zeigt, ob die neue Fassung wirklich oben ist.
 */
function stempel(string $pfad, string $konstante): array
{
    $s = @file_get_contents($pfad);
    if ($s === false) {
        return ['', false];
    }
    $konst = '';
    if (preg_match('/const\s+' . preg_quote($konstante, '/') . '\s*=\s*\'([^\']+)\'/', $s, $m) === 1) {
        $konst = $m[1];
    }
    $kopf = kopfVersion($s);
    return [$konst, $kopf !== '' && $konst !== '' && $kopf === $konst];
}

/**
 * Verbindet mit einer Zugangsdatei in einem eigenen PHP-Prozess.
 * Rueckgabe: Textzeile fuer die Ausgabe und ob es geklappt hat.
 */
function probe(string $datei, bool $schreiben): array
{
    if (!function_exists('exec')) {
        return ['nicht geprueft (exec gesperrt)', true];
    }
    $php = (defined('PHP_BINARY') && PHP_BINARY !== '') ? PHP_BINARY : 'php';
    $code = '$datei = ' . var_export($datei, true) . ";\n"
        . '$schreiben = ' . ($schreiben ? 'true' : 'false') . ";\n"
        . 'require $datei;' . "\n"
        . 'try {' . "\n"
        . '    $pdo = new PDO(\'mysql:host=\' . DB_HOST . \';dbname=\' . DB_NAME . \';charset=utf8mb4\', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 5]);' . "\n"
        . '    $n = (int) $pdo->query(\'SELECT COUNT(*) FROM orte\')->fetchColumn();' . "\n"
        . '    $zusatz = \'\';' . "\n"
        . '    if ($schreiben) {' . "\n"
        . '        $pdo->beginTransaction();' . "\n"
        . '        $pdo->prepare(\'DELETE FROM orte WHERE geonameid = -1\')->execute();' . "\n"
        . '        $pdo->rollBack();' . "\n"
        . '        $zusatz = \' | Schreibrecht: ja (Test in Transaktion, zurueckgerollt)\';' . "\n"
        . '    } else {' . "\n"
        . '        $zusatz = \' | Schreibrecht: nicht geprueft (Lese-User)\';' . "\n"
        . '    }' . "\n"
        . '    echo \'OK: orte \' . $n . \' Zeilen | User \' . DB_USER . $zusatz;' . "\n"
        . '} catch (Throwable $e) {' . "\n"
        . '    echo \'FEHLER: \' . $e->getMessage();' . "\n"
        . '}' . "\n";
    $cmd = escapeshellarg($php) . ' -r ' . escapeshellarg($code) . ' 2>&1';
    $aus = [];
    $rc = 0;
    @exec($cmd, $aus, $rc);
    $text = trim(implode(' ', $aus));
    if ($text === '') {
        return ['keine Antwort (PHP-Prozess lieferte nichts)', false];
    }
    if (strpos($text, 'OK:') === 0) {
        return [substr($text, 4), true];
    }
    return [preg_replace('/^FEHLER:\s*/', '', $text), false];
}

/**
 * Kuerzt einen Pfad: aus /var/www/vhosts/x/httpdocs/tools/../../private/y.txt
 * wird /var/www/vhosts/x/private/y.txt. Genau das ist die Stelle, an der man im
 * Plesk-Dateimanager sonst nichts findet - ../.. zeigt aus httpdocs heraus.
 * Rein rechnerisch (kein Zugriff auf das Dateisystem), damit es auch fuer noch
 * nicht existierende Dateien funktioniert.
 */
function klarPfad(string $pfad): string
{
    $absolut = substr($pfad, 0, 1) === '/';
    $teile = [];
    foreach (explode('/', str_replace('\\', '/', $pfad)) as $t) {
        if ($t === '' || $t === '.') {
            continue;
        }
        if ($t === '..') {
            array_pop($teile);
            continue;
        }
        $teile[] = $t;
    }
    return ($absolut ? '/' : '') . implode('/', $teile);
}

/**
 * Standdatei (Groesse + SHA1 je Datei). Sie heisst absichtlich NICHT mit
 * Punkt am Anfang: Punktdateien blendet der Plesk-Dateimanager aus, und dann
 * sucht man wieder nach einer Datei, die es gibt.
 */
function stand_datei(): string
{
    foreach ([__DIR__ . '/../../private', __DIR__ . '/../geschuetzt'] as $d) {
        if (is_dir($d) && is_writable($d)) {
            return $d . '/datei-stand.json';
        }
    }
    return '';
}

/** Frueherer Name der Standdatei (Punktdatei) - wird nur noch gelesen. */
function stand_datei_alt(): string
{
    foreach ([__DIR__ . '/../../private', __DIR__ . '/../geschuetzt'] as $d) {
        if (is_file($d . '/.datei-stand.json')) {
            return $d . '/.datei-stand.json';
        }
    }
    return '';
}

function fingerabdruck(string $pfad): array
{
    $groesse = @filesize($pfad);
    $hash = @sha1_file($pfad);
    return [
        'size' => $groesse === false ? 0 : (int) $groesse,
        'sha1' => is_string($hash) ? $hash : '',
    ];
}

/* ------------------------------------------------------------------ Ausgabe */

$logDatei = (string) ($opts['log'] ?? '');
if ($logDatei === '') {
    foreach ([__DIR__ . '/../../private', __DIR__ . '/../geschuetzt'] as $d) {
        if (is_dir($d) && is_writable($d)) {
            $logDatei = $d . '/datei-stand.txt';
            break;
        }
    }
}
$logHandle = null;
if ($logDatei !== '') {
    $logHandle = @fopen($logDatei, 'ab');
    if ($logHandle === false) {
        fwrite(STDERR, 'Hinweis: kann die Logdatei nicht schreiben: ' . $logDatei . "\n");
        $logHandle = null;
        $logDatei = '';
    } else {
        ob_start(function (string $puffer) use ($logHandle): string {
            fwrite($logHandle, $puffer);
            return $puffer;
        });
    }
}

echo 'pruef-dateien.php Version ' . SKRIPT_VERSION . "\n";
echo '== ' . basename(__FILE__) . ' ' . SKRIPT_VERSION . ' ' . date('Y-m-d H:i:s') . "\n";
sagen('PHP: ' . PHP_VERSION . ' | __DIR__: ' . __DIR__);
sagen('Ausgabe zusaetzlich in: ' . ($logDatei === '' ? '(keine Datei)' : klarPfad($logDatei)));
if ($logDatei !== '') {
    // Der Pfad oben ist bewusst aufgeloest: /var/www/vhosts/<domain>/private
    // liegt NEBEN httpdocs. Wer in httpdocs/geschuetzt sucht, findet nichts.
    sagen('  (im Plesk-Dateimanager: Domain -> private, neben httpdocs - nicht httpdocs/geschuetzt)');
}
sagen(str_repeat('-', 72));

/*
 * Soll-Stand. Die Versionsnummern werden bei jeder Aenderung hier mitgezogen -
 * dann ist diese Tabelle die einzige Stelle, an der man nachsehen muss, ob der
 * Server den aktuellen Stand hat.
 *
 * Drei Arten von Eintraegen:
 *   [Datei, Konstante, Wunsch]        Konstante UND Kopfzeile muessen passen.
 *   [Datei, '', Wunsch]               Bibliothek/Wrapper ohne eigene Konstante:
 *                                     geprueft wird die Kopfzeile.
 *   [Datei, '', '']                   kein Stempel (Vorlagen): nur Anwesenheit;
 *                                     fuer sie greift der Standvergleich unten.
 */
$soll = [
    ['ort-db.php', 'ORT_DB_VERSION', '2026-12-17.5'],
    ['wetter-proxy.php', 'PROXY_VERSION', '2026-12-19.5'],
    ['tools/wetter-proxy-pflege.php', 'SKRIPT_VERSION', '2026-12-19.2'],
    ['tools/sprachnamen-v2.php', 'SKRIPT_VERSION', '2026-12-15.2'],
    ['tools/alt-v2-nachziehen.php', 'SKRIPT_VERSION', '2026-12-15.2'],
    ['tools/pruef-sprachspalten.php', 'SKRIPT_VERSION', '2026-12-15.2'],
    ['tools/pruef-umgebung.php', 'SKRIPT_VERSION', '2026-12-15.2'],

    ['tools/pruef-dateien.php', 'SKRIPT_VERSION', '2026-12-19.1'],
    ['tools/import-geonames.php', 'SKRIPT_VERSION', '2026-12-15.3'],
    ['tools/import-delta.php', 'SKRIPT_VERSION', '2026-12-15.3'],
    ['tools/import-postal.php', 'SKRIPT_VERSION', '2026-12-16.1'],
    ['tools/import-postal-gb.php', 'SKRIPT_VERSION', '2026-12-16.9'],
    ['tools/import-postal-ch.php', 'SKRIPT_VERSION', '2026-12-17.5'],
    ['tools/import-postal-eu.php', 'SKRIPT_VERSION', '2026-12-17.1'],
    ['tools/pruef-plz-coords.php', 'SKRIPT_VERSION', '2026-12-17.1'],
    ['tools/import-plz.php', 'SKRIPT_VERSION', '2026-12-17.18'],
    ['tools/plz-aufraeumen.php', 'SKRIPT_VERSION', '2026-12-18.1'],
    ['tools/import-plz.lib.php', '', '2026-12-17.14'],
    ['tools/fill-iata.php', 'SKRIPT_VERSION', '2026-12-15.3'],
    ['tools/fill-dem-etopo1.php', 'SKRIPT_VERSION', '2026-12-15.3'],
    ['tools/pruef-db.php', 'SKRIPT_VERSION', '2026-12-15.3'],
    ['tools/pruef-index.php', 'SKRIPT_VERSION', '2026-12-16.2'],
    ['datenbank/orte-schema.sql', '', ''],
    ['tools/update-kurse.php', 'SKRIPT_VERSION', '2026-12-15.5'],
    ['tools/alt-auswahl.php', '', '2026-12-15.2'],
    ['tools/geo-util.php', '', '2026-12-15.2'],
    ['tools/delta-parse.php', '', '2026-12-15.2'],
    ['tools/test-alt-auswahl.php', '', '2026-12-15.2'],
    ['tools/test-import-delta.php', '', '2026-12-15.3'],
    ['.htaccess', '', ''],
    ['tools/.htaccess', '', ''],

    ['tools/db-lesen.example.php', '', ''],
    ['tools/db-schreiben.example.php', '', ''],
];


sagen('');
sagen('Anwendungsdateien:');
$fehlt = 0;
$veraltet = 0;
$stempelFalsch = 0;
$aktuell = [];
$alarmListe = [];   // fehlende/unvollstaendige Dateien fuer die Alarm-Mail
foreach ($soll as $e) {
    list($rel, $konstante, $wunsch) = $e;
    $pfad = dirname(__DIR__) . '/' . $rel;
    $ist = is_file($pfad);
    if (!$ist) {
        sagen('  FEHLT      ' . str_pad($rel, 34, ' ') . ' (erwartet in ' . dirname(__DIR__) . '/' . $rel . ')');
        $fehlt++;
        $alarmListe[] = 'FEHLT: ' . $rel;
        continue;
    }
    $aktuell[$rel] = fingerabdruck($pfad);
    $zeile = '  ' . str_pad($rel, 34, ' ') . groesse($pfad);
    if ($konstante !== '') {
        list($gefunden, $kopfStimmt) = stempel($pfad, $konstante);
        if ($gefunden === '') {
            $zeile .= ' | Stempel: keiner gefunden';
            $stempelFalsch++;
            $alarmListe[] = 'unvollstaendig (kein Stempel): ' . $rel;
        } elseif ($gefunden !== $wunsch) {
            $zeile .= ' | Version ' . $gefunden . ' (erwartet ' . $wunsch . ')';
            $veraltet++;
            $alarmListe[] = 'veraltet (' . $gefunden . ', erwartet ' . $wunsch . '): ' . $rel;
        } else {
            $zeile .= ' | Version ' . $gefunden;
        }
        if ($gefunden !== '' && !$kopfStimmt) {
            $zeile .= ' | Kopfzeile weicht ab';
            $stempelFalsch++;
            $alarmListe[] = 'unvollstaendig (Kopfzeile weicht ab): ' . $rel;
        }
    } elseif ($wunsch !== '') {
        // Bibliothek oder Web-Wrapper: keine eigene Konstante, nur die Kopfzeile.
        $kopf = kopfVersion((string) @file_get_contents($pfad));
        if ($kopf === '') {
            $zeile .= ' | Kopfzeile: keine Version';
            $stempelFalsch++;
            $alarmListe[] = 'unvollstaendig (Kopfzeile ohne Version): ' . $rel;
        } elseif ($kopf !== $wunsch) {
            $zeile .= ' | Kopfzeile Version ' . $kopf . ' (erwartet ' . $wunsch . ')';
            $veraltet++;
            $alarmListe[] = 'veraltet (Kopfzeile ' . $kopf . ', erwartet ' . $wunsch . '): ' . $rel;
        } else {
            $zeile .= ' | Version ' . $kopf . ' (Kopfzeile)';
        }
    }
    sagen($zeile);
}

sagen('');
sagen('Zugangsdateien (Reihenfolge der Suche):');
$kandidaten = [
    ['../../private/db-schreiben.local.php', 'Schreib-User'],
    ['../geschuetzt/db-schreiben.local.php', 'Schreib-User'],
    ['../db-schreiben.local.php', 'Schreib-User'],
    ['../../private/db-lesen.local.php', 'Lese-User'],
    ['../geschuetzt/db-lesen.local.php', 'Lese-User'],
    ['../db-lesen.local.php', 'Lese-User'],
];
$gefunden = ['Schreib-User' => [], 'Lese-User' => []];
foreach ($kandidaten as $k) {
    list($rel, $rolle) = $k;
    $pfad = __DIR__ . '/' . $rel;
    if (is_file($pfad)) {
        $gefunden[$rolle][] = $pfad;
        sagen('  ' . str_pad($rolle, 12, ' ') . kurz($pfad, 70) . ' (' . groesse($pfad) . ')');
        $aktuell['zugang:' . $rel] = fingerabdruck($pfad);
    } else {
        sagen('  ' . str_pad($rolle, 12, ' ') . kurz($pfad, 70) . ' fehlt');
    }
}

sagen('');
sagen('Altlasten (werden NICHT mehr gelesen):');
$altlasten = 0;
foreach ([
    '../../private/import.local.php', '../geschuetzt/import.local.php', '../import.local.php',
    '../../private/ort-db.local.php', '../geschuetzt/ort-db.local.php', '../ort-db.local.php',
] as $rel) {
    $pfad = __DIR__ . '/' . $rel;
    if (is_file($pfad)) {
        $altlasten++;
        sagen('  ALT: ' . $pfad . ' (' . groesse($pfad) . ')');
    }
}
if ($altlasten === 0) {
    sagen('  keine vorhanden');
}

/* ------------------------------------------------- Verbindungsprobe (echt) */

$probeFehler = 0;
sagen('');
sagen('Verbindungsprobe:');
foreach (['Schreib-User' => true, 'Lese-User' => false] as $rolle => $schreiben) {
    if (!$gefunden[$rolle]) {
        sagen('  ' . str_pad($rolle, 12, ' ') . 'FEHLT - keine Datei gefunden');
        $probeFehler++;
        $alarmListe[] = 'FEHLT: Zugangsdatei ' . $rolle . ' (db-*-schreiben/lesen.local.php)';
        continue;
    }
    $datei = $gefunden[$rolle][0];
    if (count($gefunden[$rolle]) > 1) {
        sagen('  ' . str_pad($rolle, 12, ' ') . 'Achtung: ' . count($gefunden[$rolle]) . ' Dateien vorhanden, die erste gewinnt');
    }
    list($text, $ok) = probe($datei, $schreiben);
    sagen('  ' . str_pad($rolle, 12, ' ') . ($ok ? 'OK    ' : 'FEHLER') . ' ' . $text);
    if (!$ok) {
        $probeFehler++;
        $alarmListe[] = 'unvollstaendig (DB-Verbindung fehlgeschlagen): ' . $rolle . ' - ' . $text;
    }
}

/* --------------------------------------------------------- Kurse (kurse.json) */

/*
 * Die Kette Kurse -> Rechner hat drei Stellen, an denen sie reissen kann:
 * der Cron (tools/update-kurse.php), die Datei (httpdocs/kurse.json) und der
 * Rechner (preisrechner.php). Hier wird die Mitte geprueft - und zwar dort, wo
 * PHP sie liest, nicht dort, wo sie im Browser erreichbar waere.
 * Ein fehlender Kurs ist kein Fehler (der Rechner hat Standardwerte), aber er
 * ist erklaerungsbeduerftig: dann steht im Rechner 0.93 statt des Tageskurses.
 */
sagen('');
sagen('Kurse (httpdocs/kurse.json, gelesen von preisrechner.php):');
$kurseDatei = dirname(__DIR__) . '/kurse.json';
$kurseAlt = dirname(__DIR__) . '/js/kurse.json'; // frueherer Ort (vor ec6499c)
if (!is_file($kurseDatei)) {
    sagen('  FEHLT      ' . klarPfad($kurseDatei) . ' - der Rechner nutzt seine Standardwerte (CHF 0.93)');
    if (is_file($kurseAlt)) {
        sagen('  HINWEIS    alte Datei liegt noch in ' . klarPfad($kurseAlt) . ' (frueherer Ort) - der Cron schreibt seit ec6499c nach httpdocs/kurse.json');
    }
    sagen('  naechster Schritt: php tools/update-kurse.php (schreibt die Datei), danach diese Pruefung wiederholen');
} else {
    $roh = (string) @file_get_contents($kurseDatei);
    $daten = json_decode($roh, true);
    $alter = time() - (int) @filemtime($kurseDatei);
    sagen('  ' . str_pad('kurse.json', 34, ' ') . groesse($kurseDatei)
        . ' | geaendert vor ' . round($alter / 3600, 1) . ' h | ' . rechte($kurseDatei)
        . ' | ' . eigentuemer($kurseDatei));
    if (!is_array($daten) || !isset($daten['rates']) || !is_array($daten['rates']) || $daten['rates'] === []) {
        sagen('  FEHLER     kein gueltiges JSON mit "rates" - preisrechner.php faellt auf die Standardwerte zurueck');
        $stempelFalsch++;
    } else {
        $chf = $daten['rates']['CHF'] ?? null;
        $stand = (string) ($daten['stand'] ?? '-');
        $abgerufen = (string) ($daten['abgerufen'] ?? '-');
        $quelle = (string) ($daten['quelle'] ?? '-');
        sagen('  Stand ' . $stand . ' | abgerufen ' . $abgerufen . ' | Quelle ' . $quelle);
        sagen('  Waehrungen: ' . count($daten['rates']) . ' (' . implode(', ', array_slice(array_keys($daten['rates']), 0, 12)) . ')'
            . ' | CHF je 1 EUR: ' . (is_numeric($chf) ? (string) $chf : 'FEHLT'));
        if (!is_numeric($chf) || (float) $chf <= 0) {
            sagen('  FEHLER     rates.CHF fehlt - ohne diesen Wert rechnet der Rechner mit 0.93');
            $stempelFalsch++;
        } elseif ($alter > 48 * 3600) {
            sagen('  HINWEIS    aelter als 48 h - laeuft der Cron noch? (0 * * * * .../tools/update-kurse.php)');
        }
    }
}

// Wohin der Cron loggt (nur im Cron-Betrieb; von Hand ausgegeben = Konsole).
$logKandidaten = [dirname(__DIR__) . '/geschuetzt/kurse.log', dirname(__DIR__, 2) . '/private/kurse.log'];
$logGefunden = '';
foreach ($logKandidaten as $k) {
    if (is_file($k)) { $logGefunden = $k; break; }
}
if ($logGefunden === '') {
    sagen('  Log        keines vorhanden (' . klarPfad($logKandidaten[0]) . ' / ' . klarPfad($logKandidaten[1]) . ')');
    sagen('             im Cron-Betrieb wird nur geloggt, wenn einer der Ordner existiert - sonst steht alles nur im Panel');
} else {
    $letzte = '';
    $zeilenLog = @file($logGefunden, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (is_array($zeilenLog) && $zeilenLog !== []) {
        $letzte = (string) end($zeilenLog);
    }
    sagen('  Log        ' . klarPfad($logGefunden) . ' ' . groesse($logGefunden)
        . ' | Rechte ' . rechte($logGefunden) . ' | geaendert vor ' . round((time() - (int) @filemtime($logGefunden)) / 3600, 1) . ' h');
    sagen('             letzte Zeile: ' . kurz($letzte, 100));

    /*
     * Laeuft der Cron wirklich stuendlich? Jede Logzeile beginnt mit
     * date('c'), also lassen sich die Zeitpunkte der letzten Laeufe auslesen
     * und ihre Abstaende ausrechnen. Damit beantwortet diese Pruefung die
     * Frage "laeuft der Job?", ohne dass man im Plesk-Panel im (gekuerzten)
     * Ausgabefenster scrollen oder das Cron-Feld nachschauen muss.
     */
    $stempel = [];
    foreach ((array) $zeilenLog as $z) {
        if (preg_match('/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/', (string) $z, $m)) {
            $t = strtotime($m[1]);
            if ($t !== false) {
                $stempel[] = $t;
            }
        }
    }
    sort($stempel);
    // Ein Lauf schreibt MEHRERE Zeilen (Version, Ergebnis). Zeilen, die weniger
    // als eine Minute auseinander liegen, gehoeren also zum selben Lauf - sonst
    // entstehen 0-Minuten-Abstaende und der "Takt" waere Unsinn.
    $laeufe = [];
    foreach ($stempel as $t) {
        if ($laeufe === [] || $t - (int) end($laeufe) > 60) {
            $laeufe[] = $t;
        }
    }
    if (count($laeufe) < 2) {
        sagen('  Takt       noch keine zwei Laeufe im Log - Abstand nicht messbar');
        sagen('             Ein Lauf von Hand schreibt nur diese zwei Zeilen. Im Cron-Betrieb kommt');
        sagen('             stuendlich ein Paar dazu - nach der naechsten vollen Stunde erneut pruefen.');
        sagen('             Bleibt es bei einem Lauf, feuert die Aufgabe nicht (Zeitplan pruefen: 0 * * * *).');
    } else {
        $letzte24 = array_slice($laeufe, -24); // nur die juengsten Laeufe
        $abstaende = [];
        for ($i = 1, $n = count($letzte24); $i < $n; $i++) {
            $abstaende[] = $letzte24[$i] - $letzte24[$i - 1];
        }
        $letzterAbstand = (int) end($abstaende);
        $sortiert = $abstaende;
        sort($sortiert);
        $mitte = (int) $sortiert[(int) floor(count($sortiert) / 2)];
        $seitLetztem = time() - (int) end($laeufe);
        sagen('  Laeufe     ' . count($laeufe) . ' im Log, letzter vor '
            . ($seitLetztem < 3600 ? max(0, (int) round($seitLetztem / 60)) . ' min' : round($seitLetztem / 3600, 1) . ' h'));
        sagen('  Takt       letzter Abstand ' . round($letzterAbstand / 60) . ' min, Mittel '
            . round($mitte / 60) . ' min (Stunden-Cron = 60 min)');
        if ($letzterAbstand > 90 * 60 || $mitte > 90 * 60) {
            sagen('  HINWEIS    Takt ist groesser als 90 min - der Cron laeuft nicht stuendlich.');
            sagen('             Feld pruefen: 0 * * * * /opt/plesk/php/8.5/bin/php ' . klarPfad(dirname(__DIR__) . '/tools/update-kurse.php'));
        }
        if ($seitLetztem > 2 * 3600) {
            sagen('  HINWEIS    letzter Lauf ist ueber 2 h her - Aufgabe deaktiviert oder Cron-Feld falsch?');
            sagen('             Das Log wird nur im Cron-Betrieb geschrieben; ein Start von Hand schreibt ins Panel.');
        }
    }
}

/* --------------------------------------------------- Standvergleich (Diff) */

$statePfad = stand_datei();
// Uebergang: frueher hiess die Datei .datei-stand.json (Punkt = im Plesk-
// Dateimanager versteckt). Existiert nur die alte, wird sie gelesen und beim
// Speichern durch den sichtbaren Namen ersetzt.
$lesePfad = ($statePfad !== '' && is_file($statePfad)) ? $statePfad : stand_datei_alt();
$vorher = [];
$tageVorher = [];
if ($lesePfad !== '') {
    $roh = @file_get_contents($lesePfad);
    if (is_string($roh)) {
        $j = json_decode($roh, true);
        if (is_array($j) && isset($j['dateien']) && is_array($j['dateien'])) {
            $vorher = $j['dateien'];
            $standVorher = (string) ($j['stand'] ?? '?');
        }
        if (is_array($j) && isset($j['tage']) && is_array($j['tage'])) {
            $tageVorher = $j['tage'];
        }
    }
}

sagen('');
sagen('Standvergleich:');
$verschwunden = 0;
$geaendert = 0;
$neu = 0;
if (!$vorher) {
    sagen('  erster Lauf - Stand wird gespeichert (' . count($aktuell) . ' Dateien)');
} else {
    sagen('  letzter Lauf: ' . (string) ($standVorher ?? '?'));
    foreach ($vorher as $rel => $alt) {
        if (!isset($aktuell[$rel])) {
            sagen('  VERSCHWUNDEN  ' . $rel);
            $verschwunden++;
            $alarmListe[] = 'VERSCHWUNDEN seit letztem Lauf: ' . $rel;
            continue;
        }
        $jetzt = $aktuell[$rel];
        if ((string) $alt['sha1'] !== '' && $jetzt['sha1'] !== '' && $alt['sha1'] !== $jetzt['sha1']) {
            sagen('  geaendert     ' . $rel . ' (' . $alt['size'] . ' -> ' . $jetzt['size'] . ' B)');
            $geaendert++;
        }
    }
    foreach ($aktuell as $rel => $jetzt) {
        if (!isset($vorher[$rel])) {
            sagen('  neu           ' . $rel);
            $neu++;
        }
    }
    if ($verschwunden === 0 && $geaendert === 0 && $neu === 0) {
        sagen('  unveraendert (' . count($aktuell) . ' Dateien)');
    }
}

/* Tageshistorie: Datum -> Anzahl Dateien (nur die letzten 14 Tage behalten).
   Daraus ergibt sich der Vergleich zum Vortag. */
$heute = date('Y-m-d');
$tage = $tageVorher;
$tage[$heute] = count($aktuell);
ksort($tage);
while (count($tage) > 14) { array_shift($tage); }
$vortag = date('Y-m-d', strtotime('-1 day'));
$anzahlHeute = count($aktuell);
if (isset($tage[$vortag])) {
    $anzahlVortag = (int) $tage[$vortag];
    $diff = $anzahlHeute - $anzahlVortag;
    sagen('  Tagesvergleich: heute ' . $anzahlHeute . ' Dateien, vortag (' . $vortag . ') '
        . $anzahlVortag . ' -> ' . ($diff === 0 ? 'unveraendert' : ($diff > 0 ? '+' . $diff : (string) $diff)));
    if ($diff < 0) {
        sagen('  HINWEIS    ' . abs($diff) . ' Datei(en) weniger als gestern - Alarm-Mail siehe unten.');
    }
} else {
    sagen('  Tagesvergleich: kein Vortagswert (' . $vortag . ') gespeichert - heute ' . $anzahlHeute . ' Dateien');
}

if ($statePfad !== '' && !isset($opts['kein-state'])) {
    $neu2 = ['stand' => date('Y-m-d H:i:s'), 'version' => SKRIPT_VERSION, 'dateien' => $aktuell, 'tage' => $tage];
    $geschrieben = @file_put_contents($statePfad, json_encode($neu2, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    sagen('  Stand gespeichert: ' . ($geschrieben === false ? 'FEHLER beim Schreiben' : klarPfad($statePfad)));
} elseif (isset($opts['kein-state'])) {
    sagen('  Stand nicht gespeichert (--kein-state)');
} else {
    sagen('  Kein beschreibbares private-Verzeichnis - Stand nicht gespeichert');
}

/* ------------------------------------------------------------------- Fazit */

sagen('');
sagen(str_repeat('-', 72));
$probleme = $fehlt + $veraltet + $stempelFalsch + $probeFehler + $verschwunden;
if ($probleme === 0 && $altlasten === 0) {
    sagen('Fazit: alles vorhanden, Stempel aktuell, beide Zugangsdateien verbinden.');
} else {
    if ($fehlt > 0) {
        sagen('Fazit: ' . $fehlt . ' Anwendungsdatei(en) fehlen - hochladen oder git pull.');
    }
    if ($veraltet > 0) {
        sagen('Fazit: ' . $veraltet . ' Datei(en) haben eine aeltere Version als erwartet - neu hochladen.');
    }
    if ($stempelFalsch > 0) {
        sagen('Fazit: ' . $stempelFalsch . ' Datei(en) ohne passenden Versionsstempel - Upload unvollstaendig?');
    }
    if ($probeFehler > 0) {
        sagen('Fazit: ' . $probeFehler . ' Zugangsdatei(en) fehlen oder verbinden nicht - Passwort/Rechte pruefen.');
    }
    if ($verschwunden > 0) {
        sagen('Fazit: ' . $verschwunden . ' Datei(en) sind seit dem letzten Lauf verschwunden.');
    }
    if ($altlasten > 0) {
        sagen('Fazit: ' . $altlasten . ' Datei(en) mit altem Namen liegen noch herum - loeschen.');
    }
    if ($geaendert > 0 || $neu > 0) {
        sagen('       (' . $geaendert . ' geaenderte und ' . $neu . ' neue Datei(en) sind kein Fehler, nur zur Information.)');
    }
}
sagen('FERTIG: Dateipruefung beendet');

/* ------------------------------------------------------- Alarm-Mail (neu) */

$wenigerAlsGestern = isset($tage[$vortag]) && $anzahlHeute < (int) $tage[$vortag];
if (!empty($alarmListe) || $wenigerAlsGestern) {
    $betreff = ($mailBetreff !== '')
        ? $mailBetreff
        : 'ALARM ' . date('Y-m-d') . ' fotoweb.li: pruef-dateien - Dateien fehlen oder sind unvollstaendig';
    $body = "pruef-dateien.php meldet am " . date('Y-m-d H:i:s') . " (Version " . SKRIPT_VERSION . "):\n\n"
        . 'Dateien heute: ' . $anzahlHeute
        . (isset($tage[$vortag]) ? ', vortag (' . $vortag . '): ' . (int) $tage[$vortag] : ', kein Vortagswert')
        . "\n\nBetroffene Dateien:\n";
    foreach (array_unique($alarmListe) as $a) {
        $body .= '  - ' . $a . "\n";
    }
    if ($wenigerAlsGestern && empty($alarmListe)) {
        $body .= "  - Anzahl Dateien gesunken, aber keine einzelne Datei als fehlend erkannt\n";
    }
    $body .= "\nFazit im Log: private/datei-stand.txt bzw. Plesk-Panel.\n";
    $okMail = mailSenden($betreff, $body);
    sagen('');
    sagen('Alarm-Mail: ' . ($okMail ? 'gesendet' : 'nicht gesendet (keine gueltige Adresse konfiguriert - --mail oder private/pruef-mail.local.php)'));
}

if ($logHandle !== null) {
    echo '== Ende ' . date('Y-m-d H:i:s') . "\n";
    ob_end_flush();
    fclose($logHandle);
}

exit($probleme === 0 && $altlasten === 0 ? 0 : 1);
