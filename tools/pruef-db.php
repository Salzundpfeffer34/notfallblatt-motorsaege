#!/usr/bin/env php
<?php

// Nur auf der Konsole. Dieses Werkzeug laedt den SCHREIB-Benutzer und setzt
// TRUNCATE/ALTER/Massen-UPDATEs ab - es darf nie ueber HTTP laufen.
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * pruef-db.php – Version 2026-12-15.3
 * Prueft die Datenbank-Verbindung und die Schreibrechte fuer den
 * alt/alt2/alt3-Nachlauf, OHNE etwas zu aendern.
 *
 * Aufruf:  php tools/pruef-db.php
 *
 * Was geprueft wird:
 *   1. Zugangsdatei wird gefunden (db-schreiben.local.php = Schreib-User, sonst Rueckfall)
 *   2. Verbindung zur Datenbank (PDO/mysql)
 *   3. Tabelle `orte` vorhanden, Spalte `alt` vorhanden – `alt2`/`alt3` sind
 *      optional und werden beim Import nachgezogen (nur Hinweis, kein Hindernis)
 *   4. Schreibrechte: DELETE und UPDATE auf `orte` in einer Transaktion,
 *      danach rollBack – es bleibt nichts zurueck
 *
 * Ausgabe: eine Zeile je Pruefung, am Ende OK oder FEHLER (Exit 0/1).
 * Das Passwort wird nie ausgegeben.
 */

// Versionsstempel: steht (ausser bei --quiet) in der ersten Ausgabezeile.
// Bei jeder Aenderung mitziehen - tools/pruef-dateien.php vergleicht
// Konstante und Kopfzeile.
const SKRIPT_VERSION = '2026-12-15.3';

$stumm = in_array('--quiet', $argv, true);

function sagen(string $text): void
{
    echo $text . "\n";
    flush();
}

if (!$stumm) {
    sagen('pruef-db.php Version ' . SKRIPT_VERSION);
}

if (in_array('--help', $argv, true) || in_array('-h', $argv, true)) {
    echo "Aufruf: php tools/pruef-db.php [--quiet]\n";
    exit(0);
}

/*
 * Gleiche Reihenfolge wie tools/import-geonames.php und tools/import-delta.php,
 * damit hier dieselbe Datei geprueft wird, die der Import spaeter liest:
 *   1. private/ AUSSERHALB des Web-Roots (empfohlen)
 *   2. httpdocs/geschuetzt (per .htaccess gesperrt)
 *   3. Docroot
 * danach jeweils der SELECT-only-Rueckfall (db-lesen.local.php).
 */
$kandidaten = [
    __DIR__ . '/../../private/db-schreiben.local.php',
    __DIR__ . '/../geschuetzt/db-schreiben.local.php',
    __DIR__ . '/../db-schreiben.local.php',
    __DIR__ . '/../../private/db-lesen.local.php',
    __DIR__ . '/../geschuetzt/db-lesen.local.php',
    __DIR__ . '/../db-lesen.local.php',
];
$datei = '';
foreach ($kandidaten as $k) {
    if (is_file($k)) {
        $datei = $k;
        require $k;
        break;
    }
}
if ($datei === '') {
    if (!$stumm) {
        sagen('Zugangsdatei: FEHLT - private/db-schreiben.local.php anlegen (Vorlage tools/db-schreiben.example.php)');
        sagen('FEHLER: keine Zugangsdatei');
    }
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

if (!$stumm) {
    sagen('Zugangsdatei: ' . $datei);
    sagen('              (User ' . DB_USER . ', DB ' . DB_NAME . ')');
}

/*
 * Vorlagen-Werte erkennen: die Datei wurde aus einer Vorlage kopiert, aber nie
 * ausgefuellt. Sonst endet der Lauf mit "Access denied to database 'HIER_…'"
 * und niemand sieht, dass der Platzhalter gemeint ist.
 */
function ist_platzhalter(string $wert): bool
{
    $w = trim($wert);
    if ($w === '') { return true; }
    $up = strtoupper($w);
    foreach (['HIER', 'DATENBANKNAME', 'SCHREIBUSER', 'PASSWORT', 'CHANGEME', 'USER', 'PASS'] as $marke) {
        if ($up === $marke) { return true; }
    }
    return strpos($up, 'HIER') !== false;
}

$platzhalter = [];
foreach (['DB_HOST' => DB_HOST, 'DB_NAME' => DB_NAME, 'DB_USER' => DB_USER, 'DB_PASS' => DB_PASS] as $name => $wert) {
    if (ist_platzhalter((string) $wert)) { $platzhalter[] = $name; }
}
if ($platzhalter) {
    if (!$stumm) {
        sagen('Platzhalter: ' . implode(', ', $platzhalter) . ' in ' . basename($datei) . ' nicht ersetzt');
        sagen('FEHLER: Zugangsdatei enthaelt noch Vorlagen-Werte - die echten Daten aus db-lesen.local.php uebernehmen');
        sagen('        Beispiel: ' . basename($datei) . ' mit DB_HOST/DB_NAME aus db-lesen.local.php, DB_USER/DB_PASS = Schreib-User');
    }
    exit(1);
}

try {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 10]
    );
} catch (Throwable $e) {
    if (!$stumm) {
        sagen('Verbindung: FEHLER - ' . $e->getMessage());
        sagen('FEHLER: keine Verbindung zur Datenbank (Host/Name/User/Passwort in db-schreiben.local.php pruefen)');
    }
    exit(1);
}
if (!$stumm) { sagen('Verbindung: OK'); }

try {
    $pdo->query('SELECT 1 FROM orte LIMIT 1');
} catch (Throwable $e) {
    if (!$stumm) {
        sagen('Tabelle: FEHLER - orte nicht lesbar: ' . $e->getMessage());
        sagen('FEHLER: Tabelle `orte` fehlt oder ist nicht lesbar');
    }
    exit(1);
}
if (!$stumm) { sagen('Tabelle: OK (orte lesbar)'); }

$spalten = [];
try {
    $q = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'");
    $spalten = $q ? $q->fetchAll(PDO::FETCH_COLUMN) : [];
} catch (Throwable $e) {
    $spalten = [];
}
$spalten = array_map('strtolower', is_array($spalten) ? $spalten : []);
/*
 * Fehlende Spalten sind kein Blocker, solange der User ALTER darf: der Import
 * legt `alt`, `alt2`, `alt3` und `iata` beim Start selbst an (import-geonames.php, $addCols).
 * Nur ohne ALTER-Recht muss das vorher von Hand passieren.
 */
$fehlend = [];
foreach (['alt', 'alt2', 'alt3'] as $c) {
    if (!in_array($c, $spalten, true)) { $fehlend[] = $c; }
}
if ($fehlend) {
    $darfAlter = false;
    try {
        $grants = $pdo->query('SHOW GRANTS FOR CURRENT_USER()');
        $text = strtoupper(implode(' ', $grants ? $grants->fetchAll(PDO::FETCH_COLUMN) : []));
        if (strpos($text, 'ALL PRIVILEGES') !== false || strpos($text, 'ALTER') !== false) {
            $darfAlter = true;
        }
    } catch (Throwable $e) {
        $darfAlter = false;
    }
    if ($darfAlter) {
        if (!$stumm) {
            sagen('Spalten: ' . implode(', ', $fehlend) . ' fehlt noch - wird beim Lauf angelegt (ALTER-Recht vorhanden)');
        }
    } else {
        if (!$stumm) {
            sagen('Spalten: FEHLT - ' . implode(', ', $fehlend));
            foreach ($fehlend as $c) {
                sagen('         Fix: ALTER TABLE orte ADD COLUMN `' . $c . '` VARCHAR(255) NULL;');
            }
            sagen('FEHLER: Spalte fehlt und User ' . DB_USER . ' darf nicht ALTER -');
            sagen('        obiges ALTER in phpMyAdmin ausfuehren oder dem User ALTER geben');
        }
        exit(1);
    }
}
if (!$stumm) { sagen('Spalten: OK (alt, alt2, alt3)'); }

try {
    $pdo->beginTransaction();
    $pdo->exec('DELETE FROM orte WHERE geonameid = -1');
    $pdo->exec('UPDATE orte SET alt = alt WHERE geonameid = -1');
    $pdo->rollBack();
} catch (Throwable $e) {
    try { if ($pdo->inTransaction()) { $pdo->rollBack(); } } catch (Throwable $e2) {}
    if (!$stumm) {
        sagen('Schreibrechte: FEHLER - ' . $e->getMessage());
        sagen('FEHLER: User ' . DB_USER . ' darf nicht schreiben (SELECT-only-User?) - db-schreiben.local.php braucht den Schreib-User');
    }
    exit(1);
}
if (!$stumm) {
    sagen('Schreibrechte: OK (DELETE/UPDATE in Transaktion, zurueckgerollt)');
    sagen('OK: Datenbank ist fuer den Nachlauf bereit');
}
exit(0);
