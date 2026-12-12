#!/usr/bin/env php
<?php
/*
 * pruef-db.php – prueft die Datenbank-Verbindung und die Schreibrechte fuer den
 * alt/alt2/alt3-Nachlauf, OHNE etwas zu aendern.
 *
 * Aufruf:  php tools/pruef-db.php
 *
 * Was geprueft wird:
 *   1. Zugangsdatei wird gefunden (import.local.php = Schreib-User, sonst Rueckfall)
 *   2. Verbindung zur Datenbank (PDO/mysql)
 *   3. Tabelle `orte` vorhanden, Spalte `alt` vorhanden – `alt2`/`alt3` sind
 *      optional und werden beim Import nachgezogen (nur Hinweis, kein Hindernis)
 *   4. Schreibrechte: DELETE und UPDATE auf `orte` in einer Transaktion,
 *      danach rollBack – es bleibt nichts zurueck
 *
 * Ausgabe: eine Zeile je Pruefung, am Ende OK oder FEHLER (Exit 0/1).
 * Das Passwort wird nie ausgegeben.
 */

$stumm = in_array('--quiet', $argv, true);

function sagen(string $text): void
{
    echo $text . "\n";
    flush();
}

if (in_array('--help', $argv, true) || in_array('-h', $argv, true)) {
    echo "Aufruf: php tools/pruef-db.php [--quiet]\n";
    exit(0);
}

$kandidaten = [
    __DIR__ . '/../private/import.local.php',
    __DIR__ . '/../import.local.php',
    __DIR__ . '/../private/ort-db.local.php',
    __DIR__ . '/../ort-db.local.php',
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
        sagen('Zugangsdatei: FEHLT - private/import.local.php anlegen (Vorlage tools/import.local.example.php)');
        sagen('FEHLER: keine Zugangsdatei');
    }
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

if (!$stumm) {
    sagen('Zugangsdatei: ' . basename($datei) . ' (User ' . DB_USER . ', DB ' . DB_NAME . ')');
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
        sagen('FEHLER: keine Verbindung zur Datenbank (Host/Name/User/Passwort in import.local.php pruefen)');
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
$fehltAlt = !in_array('alt', $spalten, true);
$anlegen = [];
foreach (['alt2', 'alt3'] as $c) {
    if (!in_array($c, $spalten, true)) { $anlegen[] = $c; }
}
if ($fehltAlt) {
    if (!$stumm) {
        sagen('Spalten: FEHLT - alt');
        sagen('FEHLER: Tabelle orte ohne Spalte alt - Import mit --fresh laufen lassen oder ALTER geben');
    }
    exit(1);
}
if (!$stumm) {
    sagen('Spalten: OK (alt' . ($anlegen ? '; ' . implode(', ', $anlegen) . ' legt der Import beim Lauf an' : ', alt2, alt3') . ')');
}

try {
    $pdo->beginTransaction();
    $pdo->exec('DELETE FROM orte WHERE geonameid = -1');
    $pdo->exec('UPDATE orte SET alt = alt WHERE geonameid = -1');
    $pdo->rollBack();
} catch (Throwable $e) {
    try { if ($pdo->inTransaction()) { $pdo->rollBack(); } } catch (Throwable $e2) {}
    if (!$stumm) {
        sagen('Schreibrechte: FEHLER - ' . $e->getMessage());
        sagen('FEHLER: User ' . DB_USER . ' darf nicht schreiben (SELECT-only-User?) - import.local.php braucht den Schreib-User');
    }
    exit(1);
}
if (!$stumm) {
    sagen('Schreibrechte: OK (DELETE/UPDATE in Transaktion, zurueckgerollt)');
    sagen('OK: Datenbank ist fuer den Nachlauf bereit');
}
exit(0);
