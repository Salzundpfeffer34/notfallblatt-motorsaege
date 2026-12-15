#!/usr/bin/env php
<?php
/*
 * pruef-sprachspalten.php – Version 2026-12-15.2
 * Prueft die Sprachspalten (name_de, name_fr, ...) in der Tabelle `orte`:
 * wie viele Zeilen gefuellt sind, ob die Indizes stehen und ob bekannte Orte
 * den erwarteten Namen in der erwarteten Sprache tragen.
 *
 * Warum: tools/sprachnamen-v2.php meldet am Ende, wie viele Namen es GELESEN
 * hat - nicht, wie viele davon eine Zeile getroffen haben. Nach dem Lauf mit
 * der falschen geonameid-Spalte stand darum "407364 Sprachnamen" im Log,
 * waehrend in der Tabelle nur 1958 Zeilen gefuellt waren. Dieses Skript liest
 * die Tabelle selbst und beantwortet die Frage direkt: steht in `name_fr` bei
 * Zürich wirklich "Zurich"?
 *
 * Aufruf (Plesk: Websites & Domains > Geplante Aufgaben > Aufgabe hinzufuegen,
 * Aufgabentyp "PHP-Skript ausfuehren", KEINE Argumente):
 *   Skriptpfad: httpdocs/tools/pruef-sprachspalten.php
 * Optional:
 *   --log /var/www/vhosts/<domain>/private/sprachspalten.txt
 *   (ohne --log landet die Ausgabe in private/sprachspalten.txt)
 *
 * Ausgabe:
 *   1. welche Zugangsdatei benutzt wird und welche Tabellenzeilen es gibt
 *   2. je Sprachspalte: gefuellte Zeilen und leere Zeichenketten (die faengt
 *      die Suche nicht, sie sind ein Fehler)
 *   3. je Sprachspalte: steht der Index idx_name_xx?
 *   4. Stichproben ueber `norm` (zurich, rome, milan, lisbon, munich, geneva):
 *      der groesste Ort mit diesem Namen und seine Sprachspalten
 *   5. Fazit mit dem naechsten Schritt
 *
 * Es wird nichts geschrieben und nichts geaendert - nur gelesen. Der
 * Benutzer aus der Zugangsdatei braucht also nur SELECT.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

const SKRIPT_VERSION = '2026-12-15.2';

$opts = getopt('', ['log:', 'help']);
if ($opts === false) {
    fwrite(STDERR, "FEHLER: ein Argument ist unbekannt - getopt hat abgebrochen.\n"
        . "  Erlaubt: --log --help (jeder Schalter braucht zwei Bindestriche)\n");
    exit(1);
}
if (isset($opts['help'])) {
    echo "Aufruf: php tools/pruef-sprachspalten.php [--log datei]\n"
        . "  liest nur: gefuellte Sprachspalten, Indizes, Stichproben, Fazit\n";
    exit(0);
}

function sagen(string $text = ''): void
{
    echo $text . "\n";
    flush();
}

/**
 * Kuerzt einen Wert fuer die Ausgabe. Das Plesk-Panel kuerzt lange Zeilen, und
 * ein Name mit 240 Zeichen macht die Tabelle unlesbar.
 */
function kurz($wert, int $max = 32): string
{
    $s = trim((string) $wert);
    if ($s === '') {
        return '-';
    }
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        return mb_strlen($s, 'UTF-8') > $max ? mb_substr($s, 0, $max - 1, 'UTF-8') . '…' : $s;
    }
    return strlen($s) > $max ? substr($s, 0, $max - 1) . '…' : $s;
}

$logDatei = (string) ($opts['log'] ?? '');
if ($logDatei === '') {
    foreach ([__DIR__ . '/../../private', __DIR__ . '/../geschuetzt', sys_get_temp_dir()] as $d) {
        if (is_dir($d) && is_writable($d)) {
            $logDatei = rtrim($d, '/') . '/sprachspalten.txt';
            break;
        }
    }
}
$logHandle = null;
if ($logDatei !== '') {
    $logHandle = @fopen($logDatei, 'ab');
    if ($logHandle === false) {
        fwrite(STDERR, 'Hinweis: kann die Logdatei nicht schreiben: ' . $logDatei . "\n");
        // null, nicht false: weiter unten steht ueberall "!== null", sonst wuerde
        // ob_end_flush() ohne offenen Puffer laufen und fclose(false) meckern.
        $logHandle = null;
        $logDatei = '';
    } else {
        ob_start(function (string $puffer) use ($logHandle): string {
            fwrite($logHandle, $puffer);
            return $puffer;
        });
    }
}

echo 'pruef-sprachspalten.php Version ' . SKRIPT_VERSION . "\n";
echo '== ' . basename(__FILE__) . ' ' . SKRIPT_VERSION . ' ' . date('Y-m-d H:i:s') . "\n";
sagen('Ausgabe zusaetzlich in: ' . ($logDatei === '' ? '(keine Datei)' : $logDatei));
sagen(str_repeat('-', 72));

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
    if (is_file($k) && is_readable($k)) {
        $zusDatei = $k;
        require $k;
        break;
    }
}
if ($zusDatei === '') {
    $gesucht = '';
    foreach ($zusKandidaten as $k) {
        $gesucht .= '  ' . $k . "\n";
    }
    sagen('FEHLER: keine Zugangsdatei - gesucht wurde an:');
    echo $gesucht;
    sagen('  Vorlage: tools/db-schreiben.example.php (Schreib-User) / tools/db-lesen.example.php (Lese-User) | Diagnose: php tools/pruef-umgebung.php');
    if ($logHandle !== null) {
        ob_end_flush();
        fclose($logHandle);
    }
    exit(1);
}
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

sagen('Zugangsdatei: ' . basename($zusDatei) . ' (' . $zusDatei . ')');

try {
    $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_TIMEOUT => 20,
    ]);
} catch (Throwable $e) {
    sagen('FEHLER: keine Verbindung zur Datenbank: ' . $e->getMessage());
    if ($logHandle !== null) {
        ob_end_flush();
        fclose($logHandle);
    }
    exit(1);
}

try {
    $gesamt = (int) $pdo->query('SELECT COUNT(*) FROM orte')->fetchColumn();
} catch (Throwable $e) {
    sagen('FEHLER: Tabelle `orte` nicht lesbar: ' . $e->getMessage());
    if ($logHandle !== null) {
        ob_end_flush();
        fclose($logHandle);
    }
    exit(1);
}
sagen('Datenbank: ' . DB_NAME . ' | Zeilen in `orte`: ' . number_format($gesamt, 0, '.', "'"));

$alle = [];
try {
    $q = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'");
    $alle = array_map('strtolower', $q ? $q->fetchAll(PDO::FETCH_COLUMN) : []);
} catch (Throwable $e) {
    sagen('FEHLER: Spalten nicht lesbar: ' . $e->getMessage());
}

$sprachen = [];
foreach (['de', 'fr', 'it', 'en', 'es', 'rm'] as $l) {
    if (in_array('name_' . $l, $alle, true)) {
        $sprachen[$l] = 'name_' . $l;
    }
}
foreach ($alle as $c) {
    if (strpos($c, 'name_') === 0 && strlen($c) === 7 && !in_array($c, $sprachen, true)) {
        $sprachen[substr($c, 5)] = $c;
    }
}

sagen('');
if (!$sprachen) {
    sagen('Sprachspalten: keine vorhanden (name_de, name_fr, ... fehlen alle).');
    sagen('  Naechster Schritt: php tools/sprachnamen-v2.php --entpacken --log private/v2.log --schreiben');
} else {
    sagen('Sprachspalten: ' . implode(', ', array_values($sprachen)));

    $teile = [];
    foreach ($sprachen as $l => $c) {
        $teile[] = 'COUNT(`' . $c . '`) AS `' . $l . '`';
        $teile[] = "SUM(`" . $c . "` = '') AS `leer_" . $l . '`';
    }
    $zaehlung = [];
    try {
        $zaehlung = (array) $pdo->query('SELECT ' . implode(', ', $teile) . ' FROM orte')->fetch(PDO::FETCH_ASSOC);
    } catch (Throwable $e) {
        sagen('FEHLER: Zaehlung fehlgeschlagen: ' . $e->getMessage());
    }

    sagen('');
    sagen('Gefuellte Zeilen je Sprache:');
    $leerGesamt = 0;
    $gefuelltGesamt = 0;
    foreach ($sprachen as $l => $c) {
        $n = (int) ($zaehlung[$l] ?? 0);
        $leer = (int) ($zaehlung['leer_' . $l] ?? 0);
        $gefuelltGesamt += $n;
        $leerGesamt += $leer;
        sagen('  ' . $l . ': ' . str_pad(number_format($n, 0, '.', "'"), 9, ' ', STR_PAD_LEFT)
            . ' Zeilen' . ($leer > 0 ? ' | davon leere Zeichenkette: ' . $leer . ' (Fehler!)' : ''));
    }
    sagen('  Summe: ' . number_format($gefuelltGesamt, 0, '.', "'") . ' gefuellte Zellen');

    sagen('');
    sagen('Indizes (machen die Praefix-Suche in ort-db.php schnell):');
    $indexe = [];
    try {
        foreach ($pdo->query('SHOW INDEX FROM orte') as $r) {
            $indexe[strtolower((string) $r['Key_name'])] = true;
        }
    } catch (Throwable $e) {
        sagen('  (nicht lesbar: ' . $e->getMessage() . ')');
    }
    $ohneIndex = [];
    foreach ($sprachen as $l => $c) {
        $hat = isset($indexe['idx_' . $c]);
        sagen('  idx_' . $c . ': ' . ($hat ? 'vorhanden' : 'FEHLT'));
        if (!$hat) {
            $ohneIndex[] = $l;
        }
    }
    if ($ohneIndex) {
        sagen('  Hinweis: fehlende Indizes legt sprachnamen-v2.php mit --index an.');
    }

    sagen('');
    sagen('Stichproben (groesster Ort mit diesem Namen, ueber `norm` gesucht):');
    $sel = ['geonameid', 'name', 'cc', 'pop'];
    foreach ($sprachen as $c) {
        $sel[] = $c;
    }
    $stmt = null;
    try {
        $stmt = $pdo->prepare('SELECT ' . implode(', ', $sel) . ' FROM orte WHERE norm = ? ORDER BY pop DESC LIMIT 1');
    } catch (Throwable $e) {
        sagen('  (Abfrage nicht moeglich: ' . $e->getMessage() . ')');
    }
    $proben = ['zurich', 'rome', 'milan', 'lisbon', 'munich', 'geneva'];
    $probenOk = 0;
    $probenZellen = 0;
    $probenGefuellt = 0;
    if ($stmt !== null) {
        foreach ($proben as $p) {
            try {
                $stmt->execute([$p]);
                $r = $stmt->fetch(PDO::FETCH_ASSOC);
            } catch (Throwable $e) {
                sagen('  ' . $p . ': Abfrage fehlgeschlagen (' . $e->getMessage() . ')');
                continue;
            }
            if (!is_array($r)) {
                sagen('  ' . $p . ': kein Eintrag in `orte`');
                continue;
            }
            $werte = [];
            $gefuellt = 0;
            foreach ($sprachen as $l => $c) {
                $probenZellen++;
                $v = (string) ($r[$c] ?? '');
                if (trim($v) !== '') {
                    $gefuellt++;
                    $probenGefuellt++;
                }
                $werte[] = $l . '=' . kurz($v, 24);
            }
            if ($gefuellt > 0) {
                $probenOk++;
            }
            sagen('  ' . str_pad($p, 8, ' ') . ' ' . kurz((string) $r['name'], 22)
                . ' (' . (string) $r['cc'] . ', ' . number_format((int) $r['pop'], 0, '.', "'") . ')'
                . ' -> ' . $gefuellt . '/' . count($sprachen) . ' gefuellt');
            sagen('           ' . implode('  ', $werte));
        }
    }

    sagen('');
    sagen('Weitere Kontrollen:');
    $oder = [];
    foreach ($sprachen as $c) {
        $oder[] = '`' . $c . '` IS NOT NULL';
    }
    try {
        $mind = (int) $pdo->query('SELECT COUNT(*) FROM orte WHERE ' . implode(' OR ', $oder))->fetchColumn();
        sagen('  Zeilen mit mindestens einer Sprachspalte: ' . number_format($mind, 0, '.', "'"));
    } catch (Throwable $e) {
        sagen('  (Zaehlung nicht moeglich: ' . $e->getMessage() . ')');
    }
    if (isset($sprachen['fr'])) {
        try {
            $gleich = (int) $pdo->query('SELECT COUNT(*) FROM orte WHERE name_fr IS NOT NULL AND name_fr = name')->fetchColumn();
            sagen('  name_fr identisch mit name (harmlos, aber ohne Nutzen): ' . number_format($gleich, 0, '.', "'"));
        } catch (Throwable $e) {
            sagen('  (name_fr-Vergleich nicht moeglich: ' . $e->getMessage() . ')');
        }
    }

    sagen('');
    sagen(str_repeat('-', 72));
    if ($gefuelltGesamt === 0) {
        sagen('Fazit: alle Sprachspalten sind leer.');
        sagen('        Spalten anlegen und fuellen: php tools/sprachnamen-v2.php --entpacken --schreiben');
    } elseif ($probenOk === 0) {
        sagen('Fazit: Spalten sind gefuellt (' . number_format($gefuelltGesamt, 0, '.', "'") . ' Zellen), aber keine Stichprobe hat einen Namen.');
        sagen('        Verdacht: falscher Schluessel beim Schreiben (geonameid aus Spalte 0 statt 1).');
        sagen('        Dann hilft nur: Spalten leeren und sprachnamen-v2.php ab 2026-12-14.9 erneut laufen lassen.');
    } else {
        sagen('Fazit: ' . $probenOk . ' von ' . count($proben) . ' Stichproben gefuellt, '
            . number_format($probenGefuellt, 0, '.', "'") . ' von ' . number_format($probenZellen, 0, '.', "'")
            . ' Zellen der Stichproben belegt.');
        if ($leerGesamt > 0) {
            sagen('        Achtung: ' . $leerGesamt . ' Zellen enthalten eine leere Zeichenkette statt NULL.');
        }
        if ($ohneIndex) {
            sagen('        Noch --index laufen lassen, damit die Suche schnell wird.');
        } else {
            sagen('        Indizes stehen, die Suche kann ?lang=fr als Praefix nutzen.');
        }
    }
}

sagen('FERTIG: Sprachspalten geprueft (nichts geaendert)');

if ($logHandle !== null) {
    echo '== Ende ' . date('Y-m-d H:i:s') . "\n";
    ob_end_flush();
    fclose($logHandle);
}
