#!/usr/bin/env php
<?php

// Nur auf der Konsole. Das Werkzeug liest nur (SELECT, SHOW, EXPLAIN), aber es
// gehoert nicht ins Web: es nennt Tabellengroessen und Abfragezeiten.
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * pruef-index.php – Version 2026-12-16.1
 * Misst und prueft die Indizes der Tabelle `orte`, ohne etwas zu aendern.
 *
 * Aufruf:  php tools/pruef-index.php [--q=begriff] [--help]
 *
 * Warum es das gibt: Die Ortssuche in ort-db.php arbeitet seit 2026-12-15.8 in
 * drei Stufen (siehe datenbank-verbesserungen.md). Stufe 1 ist nur dann schnell,
 * wenn der Index `idx_norm` existiert - und den legt kein Skript an. Dieses
 * Werkzeug sagt in einem Lauf, ob er da ist, ob MariaDB ihn wirklich benutzt
 * und wie lange die Abfrage dauert.
 *
 * Was ausgegeben wird:
 *   1. Engine, Zeilenzahl, Daten- und Indexgroesse
 *   2. alle Indizes mit Spalte, Praefixlaenge und Kardinalitaet
 *   3. Soll-Abgleich: idx_norm, idx_gh, uq_geonameid, idx_iata, idx_name_xx
 *   4. EXPLAIN fuer die vier heissen Abfragen (type / key / rows)
 *   5. Zeitmessung: dieselbe Abfrage wie ort-db.php Stufe 1, dazu der Vollscan
 *      ueber `alt` als Vergleich - Minimum und Mittel in Millisekunden
 *   6. Fazit mit den fehlenden CREATE-INDEX-Befehlen, kopierfertig fuer phpMyAdmin
 *
 * Gelesen wird mit db-lesen.local.php (SELECT-only). Anlegen muss die Indizes
 * phpMyAdmin: dem Schreib-Benutzer fehlt in der Regel das INDEX-Recht, und ohne
 * Not soll er es auch nicht bekommen.
 *
 * Exit 0 = alles vorhanden und benutzt; 1 = etwas fehlt.
 */

const SKRIPT_VERSION = '2026-12-16.1';

function sagen(string $text): void
{
    echo $text . "\n";
    flush();
}

sagen('pruef-index.php Version ' . SKRIPT_VERSION);

if (in_array('--help', $argv, true) || in_array('-h', $argv, true)) {
    echo "Aufruf: php tools/pruef-index.php [--q=begriff]\n";
    echo "  --q=begriff   Stichwort fuer die Messung (Standard: zurich)\n";
    exit(0);
}

$suchwort = 'zurich';
foreach ($argv as $arg) {
    if (strpos($arg, '--q=') === 0) {
        $suchwort = substr($arg, 4);
    }
}
if ($suchwort === '') {
    $suchwort = 'zurich';
}

/* Zugangsdatei: LESE-Benutzer zuerst (mehr braucht dieses Werkzeug nicht),
   danach der Schreib-Benutzer als Rueckfall. */
$kandidaten = [
    __DIR__ . '/../../private/db-lesen.local.php',
    __DIR__ . '/../geschuetzt/db-lesen.local.php',
    __DIR__ . '/../db-lesen.local.php',
    __DIR__ . '/../../private/db-schreiben.local.php',
    __DIR__ . '/../geschuetzt/db-schreiben.local.php',
    __DIR__ . '/../db-schreiben.local.php',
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
    sagen('Zugangsdatei: FEHLT - private/db-lesen.local.php anlegen (Vorlage tools/db-lesen.example.php)');
    sagen('FEHLER: keine Zugangsdatei');
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

sagen('Zugangsdatei: ' . $datei . '  (User ' . DB_USER . ')');

try {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 10]
    );
} catch (Throwable $e) {
    sagen('Verbindung: FEHLER - ' . $e->getMessage());
    sagen('FEHLER: keine Verbindung (Host/Name/User/Passwort in der Zugangsdatei pruefen)');
    exit(1);
}
sagen('Verbindung: OK');

/** Millisekunden fuer eine Abfrage: mehrere Laeufe, Minimum und Mittel. */
function messen(PDO $pdo, string $sql, array $args, int $laeufe = 5): array
{
    try {
        $st = $pdo->prepare($sql);
    } catch (Throwable $e) {
        return ['fehler' => $e->getMessage()];
    }
    $zeiten = [];
    for ($i = 0; $i < $laeufe; $i++) {
        $t0 = microtime(true);
        try {
            $st->execute($args);
            $st->fetchAll(PDO::FETCH_ASSOC);
        } catch (Throwable $e) {
            return ['fehler' => $e->getMessage()];
        }
        $zeiten[] = (microtime(true) - $t0) * 1000;
    }
    sort($zeiten);
    return [
        'min' => round($zeiten[0], 1),
        'avg' => round(array_sum($zeiten) / count($zeiten), 1),
        'max' => round($zeiten[count($zeiten) - 1], 1),
    ];
}

/** EXPLAIN: type / key / rows in einer Zeile zusammengefasst. */
function erklaeren(PDO $pdo, string $sql, array $args): string
{
    try {
        $st = $pdo->prepare('EXPLAIN ' . $sql);
        $st->execute($args);
        $r = $st->fetch(PDO::FETCH_ASSOC);
    } catch (Throwable $e) {
        return 'EXPLAIN nicht moeglich: ' . $e->getMessage();
    }
    if (!is_array($r)) {
        return 'EXPLAIN ohne Ergebnis';
    }
    $key = $r['key'] ?? ($r['Key'] ?? 'NULL');
    $rows = $r['rows'] ?? '?';
    $type = $r['type'] ?? '?';
    $extra = $r['Extra'] ?? '';
    $text = 'type=' . $type . '  key=' . ($key === '' ? 'NULL' : $key) . '  rows=' . $rows;
    if ($extra !== '') {
        $text .= '  (' . $extra . ')';
    }
    return $text;
}

sagen('');
sagen(str_repeat('-', 74));
sagen('Tabelle');
sagen(str_repeat('-', 74));

$engine = '?';
$zeilen = 0;
$datenBytes = 0;
$indexBytes = 0;
try {
    $st = $pdo->prepare('SELECT ENGINE, TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH FROM information_schema.TABLES'
        . ' WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?');
    $st->execute(['orte']);
    $t = $st->fetch(PDO::FETCH_ASSOC);
    if (is_array($t)) {
        $engine = (string) ($t['ENGINE'] ?? '?');
        $zeilen = (int) ($t['TABLE_ROWS'] ?? 0);
        $datenBytes = (int) ($t['DATA_LENGTH'] ?? 0);
        $indexBytes = (int) ($t['INDEX_LENGTH'] ?? 0);
    }
} catch (Throwable $e) {
    sagen('Metadaten: FEHLER - ' . $e->getMessage());
}
$mb = function (int $b): string { return $b > 0 ? round($b / 1048576, 1) . ' MB' : '?'; };
sagen('Engine: ' . $engine . '   Zeilen (geschaetzt): ' . number_format($zeilen, 0, '.', "'")
    . '   Daten: ' . $mb($datenBytes) . '   Index: ' . $mb($indexBytes));

$spalten = [];
try {
    $st = $pdo->query("SELECT COLUMN_NAME FROM information_schema.COLUMNS"
        . " WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'");
    $spalten = array_map('strtolower', $st ? $st->fetchAll(PDO::FETCH_COLUMN) : []);
} catch (Throwable $e) {
    $spalten = [];
}

sagen('');
sagen(str_repeat('-', 74));
sagen('Indizes (SHOW INDEX)');
sagen(str_repeat('-', 74));

$indizes = [];
try {
    foreach ($pdo->query('SHOW INDEX FROM orte') as $r) {
        $name = (string) $r['Key_name'];
        $sp = (string) $r['Column_name'];
        $teil = isset($r['Sub_part']) && $r['Sub_part'] !== null ? '(' . $r['Sub_part'] . ')' : '';
        $kard = isset($r['Cardinality']) && $r['Cardinality'] !== null ? (string) $r['Cardinality'] : '?';
        $indizes[$name][] = $sp . $teil . ' [kard ' . $kard . ']';
    }
} catch (Throwable $e) {
    sagen('SHOW INDEX: FEHLER - ' . $e->getMessage());
}
if (!$indizes) {
    sagen('KEINE Indizes gefunden - das waere sehr ungewoehnlich.');
}
foreach ($indizes as $name => $teile) {
    sagen(sprintf('  %-16s %s', $name, implode(', ', $teile)));
}

/* ---- Soll-Abgleich ------------------------------------------------------ */
$nach = function (string $name) use ($indizes): array {
    return isset($indizes[$name]) ? $indizes[$name] : [];
};
$hatSpalte = function (string $c) use ($spalten): bool {
    return in_array($c, $spalten, true);
};

$fehlt = [];
$befehle = [];

// idx_norm: Praefix-Index fuer Stufe 1 der Suche
$normIdx = [];
foreach ($indizes as $name => $teile) {
    foreach ($teile as $t) {
        if (strpos($t, 'norm') === 0) {
            $normIdx[$name] = $t;
        }
    }
}
if (!$normIdx) {
    $fehlt[] = 'idx_norm (norm)';
    $befehle[] = 'ALTER TABLE orte ADD INDEX idx_norm (norm(24));';
}

// idx_gh: Vorfilter der Umkreissuche
$ghIdx = [];
foreach ($indizes as $name => $teile) {
    foreach ($teile as $t) {
        if (strpos($t, 'gh') === 0) {
            $ghIdx[$name] = $t;
        }
    }
}
if (!$ghIdx) {
    $fehlt[] = 'idx_gh (gh)';
    $befehle[] = 'ALTER TABLE orte ADD INDEX idx_gh (gh(6));';
}

// geonameid: eindeutig (der Import legt uq_geonameid an)
if (!$nach('uq_geonameid') && !$nach('idx_geonameid')) {
    $fehlt[] = 'uq_geonameid (geonameid)';
    $befehle[] = 'ALTER TABLE orte ADD UNIQUE KEY uq_geonameid (geonameid);';
}

// iata: der schnelle Weg fuer ZRH
if ($hatSpalte('iata') && !$nach('idx_iata')) {
    $fehlt[] = 'idx_iata (iata)';
    $befehle[] = 'ALTER TABLE orte ADD INDEX idx_iata (iata);';
}

// Sprachspalten: idx_name_xx legt sprachnamen-v2.php nur mit --index an
foreach (['de', 'fr', 'it', 'en', 'es', 'rm'] as $l) {
    if ($hatSpalte('name_' . $l) && !$nach('idx_name_' . $l)) {
        $fehlt[] = 'idx_name_' . $l . ' (name_' . $l . ')';
        $befehle[] = 'ALTER TABLE orte ADD INDEX idx_name_' . $l . ' (name_' . $l . ');';
    }
}

/* ---- EXPLAIN und Messung ------------------------------------------------ */
$esc = function (string $s): string {
    return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $s);
};
$nq = strtolower(preg_replace('/[^a-z0-9 ]+/', ' ', (string) @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $suchwort)) ?? $suchwort);
$nq = trim(preg_replace('/\s+/', ' ', $nq));
if ($nq === '') { $nq = 'zurich'; }

// Dieselbe Form wie ort-db.php Stufe 1 (nur die Spaltenliste ist kuerzer, damit
// die Messung nicht durch das Abholen von neun Spalten verfaelscht wird).
$popSort = $hatSpalte('pop') ? 'pop DESC, ' : '';
$sqlNorm = 'SELECT name FROM orte WHERE norm LIKE ? ESCAPE ?'
    . ' ORDER BY (norm = ?) DESC, ' . $popSort . 'name LIMIT 25';
$argsNorm = [$esc($nq) . '%', '!', $nq];

$sqlGh = 'SELECT name FROM orte WHERE gh LIKE ? ESCAPE ? LIMIT 25';
$argsGh = ['u0fj%', '!'];

$sqlAlt = 'SELECT name FROM orte WHERE alt LIKE ? ESCAPE ? LIMIT 10';
$argsAlt = ['%' . $esc($nq) . '%', '!'];

sagen('');
sagen(str_repeat('-', 74));
sagen('EXPLAIN und Zeitmessung  (Stichwort: "' . $suchwort . '")');
sagen(str_repeat('-', 74));

$pruefungen = [
    ['Stufe 1: norm-Praefix', $sqlNorm, $argsNorm, $hatSpalte('norm'), 5],
    ['Umkreis: gh-Praefix', $sqlGh, $argsGh, $hatSpalte('gh'), 5],
    ['Rueckfall: alt-Teilstring (Vollscan)', $sqlAlt, $argsAlt, $hatSpalte('alt'), 3],
];

$langsam = [];
foreach ($pruefungen as $p) {
    [$titel, $sql, $args, $moeglich, $laeufe] = $p;
    if (!$moeglich) {
        sagen(sprintf('  %-38s Spalte fehlt - uebersprungen', $titel));
        continue;
    }
    $explain = erklaeren($pdo, $sql, $args);
    $zeit = messen($pdo, $sql, $args, $laeufe);
    if (isset($zeit['fehler'])) {
        sagen(sprintf('  %-38s FEHLER: %s', $titel, $zeit['fehler']));
        continue;
    }
    sagen(sprintf('  %-38s min %6.1f ms   Mittel %6.1f ms   (max %.1f)', $titel, $zeit['min'], $zeit['avg'], $zeit['max']));
    sagen(sprintf('  %-38s %s', '', $explain));
    if (strpos($explain, 'type=ALL') !== false) {
        $langsam[] = $titel;
    }
}

/* ---- Fazit -------------------------------------------------------------- */
sagen('');
sagen(str_repeat('-', 74));
sagen('Fazit');
sagen(str_repeat('-', 74));

if ($fehlt) {
    sagen('Fehlende Indizes (' . count($fehlt) . '):');
    foreach ($fehlt as $f) {
        sagen('  - ' . $f);
    }
    sagen('');
    sagen('In phpMyAdmin (Datenbank waehlen -> Tab "SQL") ausfuehren:');
    foreach ($befehle as $b) {
        sagen('  ' . $b);
    }
    sagen('');
    sagen('Hinweis: ADD INDEX auf 5,75 Mio. Zeilen dauert einige Minuten und belegt');
    sagen('         zusaetzlichen Platz (idx_norm mit norm(24) einige hundert MB).');
    sagen('         InnoDB baut Sekundaeindizes online - die Tabelle bleibt lesbar.');
} else {
    sagen('Alle noetigen Indizes sind vorhanden.');
}

if ($langsam) {
    sagen('');
    sagen('Ohne Index (type=ALL = Vollscan): ' . implode(', ', $langsam));
    sagen('Das ist bei der alt-Teilstringsuche normal und gewollt - sie laeuft in');
    sagen('ort-db.php nur als Rueckfall. Bei "Stufe 1" heisst es: idx_norm fehlt.');
}

sagen('');
if ($fehlt) {
    sagen('ERGEBNIS: ' . count($fehlt) . ' Index/Indizes fehlen - Befehle oben ausfuehren, dann dieses Werkzeug wiederholen.');
    exit(1);
}
sagen('ERGEBNIS: OK - Indizes vorhanden. Die Zahlen oben sind der Vergleichswert nach dem Anlegen.');
exit(0);
