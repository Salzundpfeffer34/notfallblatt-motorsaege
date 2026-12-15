#!/usr/bin/env php
<?php
/*
 * pruef-umgebung.php - Version 2026-12-15.2
 * Zeigt, unter welchen Bedingungen eine geplante Aufgabe laeuft und wo sie die
 * Zugangsdatei sieht (oder eben nicht).
 *
 * Die Versionsnummer steht hier in der ersten Kommentarzeile und in der
 * Konstante SKRIPT_VERSION (erste Ausgabezeile). Damit laesst sich nach dem
 * Upload pruefen, ob die neue Fassung laeuft.
 *
 * Warum: die Werkzeuge suchen `db-schreiben.local.php` (Schreib-User) und
 * `db-lesen.local.php` (SELECT-only) an sechs Stellen relativ zu ihrem eigenen
 * Verzeichnis. Aus dem Panel gestartet (Plesk: Aufgabentyp "PHP-Skript
 * ausfuehren") kann dieselbe Datei unsichtbar sein, obwohl sie existiert -
 * ein anderer Systembenutzer, ein geaendertes `open_basedir` oder eine
 * chroot-Umgebung genuegen. Dann meldet z. B. tools/sprachnamen-v2.php
 * "FEHLER: keine Zugangsdatei" und bricht nach einer Sekunde ab, ohne dass
 * etwas geschrieben wurde.
 *
 * Aufruf (Plesk: Websites & Domains > Geplante Aufgaben > Aufgabe hinzufuegen,
 * Aufgabentyp "PHP-Skript ausfuehren", KEINE Argumente):
 *   Skriptpfad: httpdocs/tools/pruef-umgebung.php
 *
 * Ausgabe:
 *   1. PHP-Version/SAPI/php.ini, __FILE__, __DIR__, getcwd(), DOCUMENT_ROOT,
 *      argv, Benutzer, open_basedir, memory_limit, max_execution_time
 *   2. die drei Verzeichnisse, um die es geht (vhost-private, httpdocs/geschuetzt,
 *      httpdocs) mit is_dir/lesbar/realpath/Anzahl Eintraegen
 *   3. jede der sechs Fundstellen mit is_file/is_readable/Groesse/Rechten/
 *      Eigentuemer, dazu drei Stellen aus DOCUMENT_ROOT
 *   4. Fazit mit dem naechsten Schritt
 *
 * Es wird nichts geschrieben, keine Datenbankverbindung aufgebaut und kein
 * Dateiinhalt ausgegeben (nur Namen, Rechte, Groessen).
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

const SKRIPT_VERSION = '2026-12-15.2';

function sagen(string $text = ''): void
{
    echo $text . "\n";
    flush();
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
    $gid = @filegroup($pfad);
    $u = function_exists('posix_getpwuid') ? @posix_getpwuid($uid) : false;
    $g = ($gid !== false && function_exists('posix_getgrgid')) ? @posix_getgrgid($gid) : false;
    $un = is_array($u) ? (string) $u['name'] : 'uid ' . $uid;
    $gn = is_array($g) ? (string) $g['name'] : 'gid ' . ($gid === false ? '?' : $gid);
    return $un . ':' . $gn;
}

function groesse(string $pfad): string
{
    $s = @filesize($pfad);
    if ($s === false) {
        return '?';
    }
    return $s . ' Bytes' . ($s >= 1048576 ? ' (' . round($s / 1048576, 1) . ' MB)' : '');
}

sagen('pruef-umgebung.php Version ' . SKRIPT_VERSION . ' - Stand ' . date('Y-m-d H:i:s') . ' (Serverzeit)');
sagen(str_repeat('-', 72));
sagen('PHP: ' . PHP_VERSION . ' | SAPI: ' . PHP_SAPI . ' | System: ' . PHP_OS);
$ini = php_ini_loaded_file();
sagen('php.ini: ' . ($ini === false ? '(keine geladen)' : $ini));
sagen('__FILE__: ' . __FILE__);
sagen('__DIR__: ' . __DIR__);
$cwd = @getcwd();
sagen('getcwd(): ' . ($cwd === false ? '(kein)' : $cwd));
$real = @realpath(__DIR__);
sagen('realpath(__DIR__): ' . ($real === false ? '(nicht aufloesbar)' : $real));
$real2 = @realpath(__DIR__ . '/../..');
sagen('realpath(__DIR__/../..): ' . ($real2 === false ? '(nicht aufloesbar)' : $real2));
sagen('DOCUMENT_ROOT: ' . (string) ($_SERVER['DOCUMENT_ROOT'] ?? '(keine)'));
$argv = (array) ($_SERVER['argv'] ?? []);
sagen('argv: ' . (count($argv) > 1 ? implode(' ', array_slice($argv, 1)) : '(keine Argumente)'));

$benutzer = '?';
if (function_exists('posix_geteuid') && function_exists('posix_getpwuid')) {
    $pw = @posix_getpwuid(posix_geteuid());
    if (is_array($pw)) {
        $benutzer = $pw['name'] . ' (uid ' . $pw['uid'] . ', gid ' . $pw['gid'] . ')';
    }
}
sagen('Benutzer: ' . $benutzer . ' | get_current_user(): ' . get_current_user());
$basedir = (string) ini_get('open_basedir');
sagen('open_basedir: ' . ($basedir === '' ? '(leer)' : $basedir));
sagen('memory_limit: ' . ini_get('memory_limit') . ' | max_execution_time: ' . ini_get('max_execution_time'));

sagen('');
sagen('Verzeichnisse:');
$verzeichnisse = [
    'vhost-private (Daten, db-schreiben.local.php)' => __DIR__ . '/../../private',
    'httpdocs/geschuetzt (per .htaccess gesperrt)' => __DIR__ . '/../geschuetzt',
    'httpdocs (Docroot, ort-db.php, db-lesen.local.php)' => __DIR__ . '/..',
];
foreach ($verzeichnisse as $titel => $pfad) {
    $ist = is_dir($pfad) ? 'ja' : 'NEIN';
    $lesbar = is_readable($pfad) ? 'ja' : 'NEIN';
    $r = @realpath($pfad);
    $n = '?';
    $liste = @scandir($pfad);
    if (is_array($liste)) {
        $n = (string) (count($liste) - 2);
    }
    sagen('  ' . $titel);
    sagen('    ' . $pfad);
    sagen('    is_dir: ' . $ist . ' | lesbar: ' . $lesbar . ' | realpath: ' . ($r === false ? '(nicht aufloesbar)' : $r));
    sagen('    Rechte: ' . rechte($pfad) . ' | Eigentuemer: ' . eigentuemer($pfad) . ' | Eintraege: ' . $n);
}

// Der Ordner IM Docroot hiess bis 15.12.2026 "private" - derselbe Name wie das
// Datenverzeichnis daneben. Liegt noch ein httpdocs/private herum (z. B. weil ein
// Cron-Job ihn neu angelegt hat), ist das die naechste Verwechslung.
$altOrdner = __DIR__ . '/../private';
if (is_dir($altOrdner)) {
    sagen('');
    sagen('Hinweis: ' . $altOrdner . ' existiert noch (frueherer Name des Docroot-Ordners).');
    sagen('  umbenennen:  mv ' . $altOrdner . ' ' . __DIR__ . '/../geschuetzt');
    sagen('  Vorher den Job anpassen, der dorthin schreibt - sonst legt PHP den alten Ordner wieder an.');
    sagen('  Gesperrt bleibt er trotzdem: die Root-.htaccess verbietet ^/private und ^/geschuetzt.');
}

$kandidaten = [
    __DIR__ . '/../../private/db-schreiben.local.php',
    __DIR__ . '/../geschuetzt/db-schreiben.local.php',
    __DIR__ . '/../db-schreiben.local.php',
    __DIR__ . '/../../private/db-lesen.local.php',
    __DIR__ . '/../geschuetzt/db-lesen.local.php',
    __DIR__ . '/../db-lesen.local.php',
];
// Fruehere Namen: werden von den Werkzeugen NICHT mehr gelesen, liegen aber
// leicht noch herum und stiften dann Verwirrung. Darum hier ausdruecklich zeigen.
$altnamen = [
    __DIR__ . '/../../private/import.local.php',
    __DIR__ . '/../geschuetzt/import.local.php',
    __DIR__ . '/../import.local.php',
    __DIR__ . '/../../private/ort-db.local.php',
    __DIR__ . '/../geschuetzt/ort-db.local.php',
    __DIR__ . '/../ort-db.local.php',
];

sagen('');
sagen('Fundstellen (in dieser Reihenfolge suchen die Werkzeuge):');
$treffer = '';
$vorhanden = '';
foreach ($kandidaten as $i => $pfad) {
    $ist = is_file($pfad);
    $lesbar = $ist && is_readable($pfad);
    sagen('  ' . ($i + 1) . ') [' . ($i < 3 ? 'Schreib-User' : 'Lese-User') . '] ' . $pfad);
    sagen('     is_file: ' . ($ist ? 'ja' : 'NEIN') . ' | lesbar: ' . ($lesbar ? 'ja' : 'NEIN')
        . ' | Groesse: ' . ($ist ? groesse($pfad) : '-'));
    if ($ist) {
        sagen('     Rechte: ' . rechte($pfad) . ' | Eigentuemer: ' . eigentuemer($pfad)
            . ' | realpath: ' . (@realpath($pfad) ?: '(nicht aufloesbar)'));
    }
    if ($lesbar && $treffer === '') {
        $treffer = $pfad;
    }
    if ($ist && $vorhanden === '') {
        $vorhanden = $pfad;
    }
}

sagen('');
sagen('Fruehere Namen (werden NICHT mehr gelesen - bitte umbenennen oder loeschen):');
$alteGefunden = 0;
foreach ($altnamen as $pfad) {
    if (is_file($pfad)) {
        $alteGefunden++;
        sagen('  ALT: ' . $pfad . ' (' . groesse($pfad) . ')');
    }
}
if ($alteGefunden === 0) {
    sagen('  keine vorhanden');
}

$docroot = rtrim((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''), '/');
if ($docroot !== '') {
    sagen('');
    sagen('Zusatzprobe aus DOCUMENT_ROOT (nur zur Information):');
    foreach ([$docroot . '/db-lesen.local.php', $docroot . '/geschuetzt/db-lesen.local.php', $docroot . '/geschuetzt/db-schreiben.local.php'] as $pfad) {
        $ist = is_file($pfad);
        sagen('  ' . $pfad . ' -> is_file: ' . ($ist ? 'ja' : 'NEIN')
            . ($ist ? ' | lesbar: ' . (is_readable($pfad) ? 'ja' : 'NEIN') . ' | ' . groesse($pfad) : ''));
    }
}

sagen('');
sagen(str_repeat('-', 72));
if ($treffer !== '') {
    sagen('Fazit: Zugangsdatei gefunden -> ' . $treffer);
    sagen('       ' . basename($treffer) . ' ist lesbar, die Werkzeuge sollten damit laufen.');
    if (basename($treffer) === 'db-lesen.local.php') {
        sagen('       Achtung: das ist der Lese-User (SELECT). Fuer schreibende Laeufe');
        sagen('       (sprachnamen-v2.php, alt-v2-nachziehen.php, Importe) gehoert dort ein');
        sagen('       Schreib-User hinein, sonst kommt "darf nicht schreiben" / SQLSTATE 42000.');
    }
} elseif ($vorhanden !== '') {
    sagen('Fazit: Datei vorhanden, aber NICHT lesbar -> ' . $vorhanden);
    sagen('       Rechte/Eigentuemer oben mit dem Benutzer vergleichen, unter dem der Task laeuft.');
    sagen('       Abhilfe: chmod 640 und Gruppe des Task-Benutzers, oder Datei an die zweite');
    sagen('       Fundstelle httpdocs/geschuetzt/ kopieren.');
} else {
    sagen('Fazit: an keiner der sechs Stellen eine Zugangsdatei.');
    if ($basedir !== '') {
        sagen('       open_basedir ist gesetzt (' . $basedir . '). Liegt der vhost-Ordner private/');
        sagen('       ausserhalb, sieht PHP ihn nicht: open_basedir in den PHP-Einstellungen der');
        sagen('       Domain erweitern oder db-schreiben.local.php nach httpdocs/geschuetzt/ kopieren.');
    } else {
        sagen('       Kein open_basedir gesetzt -> anderer Systembenutzer (Rechte) oder chroot-Jail.');
        sagen('       Vergleich: __DIR__ oben muss den echten Pfad zeigen, und ../../private muss');
        sagen('       ein Verzeichnis sein. Wenn beides stimmt, fehlt die Datei wirklich.');
    }
    sagen('       Vorlagen: tools/db-schreiben.example.php (Werkzeuge) und');
    sagen('       tools/db-lesen.example.php (Web-Endpunkt ort-db.php).');
}
sagen('FERTIG: Umgebungspruefung beendet (nichts geschrieben)');
