#!/usr/bin/env php
<?php
/*
 * plz-aufraeumen.php – Version 2026-12-18.1
 * Raeumt unbrauchbare PLZ-Zeilen aus Tabelle plz auf (GeoNames-Platzhalter,
 * falsche Laengen). Standard: Trockenlauf (nur Anzeige). Mit --schreiben
 * wird geloescht. CLI-only, Schreib-User (db-schreiben.local.php) noetig.
 *
 * Aufruf:
 *   php tools/plz-aufraeumen.php                (Trockenlauf, zeigt nur Zahlen)
 *   php tools/plz-aufraeumen.php --schreiben     (loescht wirklich)
 *   php tools/plz-aufraeumen.php --land AE      (nur ein Land)
 *
 * Regeln pro Land (min/max PLZ-Laenge; NULL = alle Zeilen des Landes loeschen):
 *   AE  -> alles (GeoNames-Platzhalter, Laenge 11)
 *   FR,GF,GP,MQ,RE -> nur 5-stellig (La Poste); Rest ist GeoNames-Muell
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit(1); }

require __DIR__ . '/import-plz.lib.php';

const SKRIPT_VERSION = '2026-12-18.1';
echo 'plz-aufraeumen.php Version ' . SKRIPT_VERSION . "\n";

$REGELN = [
    'AE' => ['min' => null, 'max' => null, 'grund' => 'GeoNames-Platzhalter (alle Laenge 11)'],
    'FR' => ['min' => 5, 'max' => 5, 'grund' => 'La Poste-CP ist 5-stellig'],
    'GF' => ['min' => 5, 'max' => 5, 'grund' => 'La Poste-CP ist 5-stellig'],
    'GP' => ['min' => 5, 'max' => 5, 'grund' => 'La Poste-CP ist 5-stellig'],
    'MQ' => ['min' => 5, 'max' => 5, 'grund' => 'La Poste-CP ist 5-stellig'],
    'RE' => ['min' => 5, 'max' => 5, 'grund' => 'La Poste-CP ist 5-stellig'],
];

$opts = getopt('', ['schreiben', 'land:', 'help']);
if (isset($opts['help'])) {
    echo "Aufruf: php tools/plz-aufraeumen.php [--schreiben] [--land CC]\n";
    exit(0);
}
$schreiben = isset($opts['schreiben']);
$nurLand = isset($opts['land']) ? strtoupper((string) $opts['land']) : '';

$pdo = plz_zugang();
$gesamt = 0;
foreach ($REGELN as $cc => $r) {
    if ($nurLand !== '' && $nurLand !== $cc) { continue; }
    if ($r['min'] === null) {
        $where = "cc = " . $pdo->quote($cc);
    } else {
        $where = "cc = " . $pdo->quote($cc) . " AND (CHAR_LENGTH(plz) < " . (int) $r['min'] . " OR CHAR_LENGTH(plz) > " . (int) $r['max'] . ")";
    }
    $anzahl = (int) $pdo->query("SELECT COUNT(*) FROM plz WHERE $where")->fetchColumn();
    $gesamt += $anzahl;
    echo "$cc: $anzahl Zeilen betroffen ({$r['grund']})\n";
    if ($schreiben && $anzahl > 0) {
        $pdo->exec("DELETE FROM plz WHERE $where");
        echo "$cc: geloescht\n";
    }
}
echo $schreiben ? "FERTIG: $gesamt Zeilen geloescht\n" : "Trockenlauf: $gesamt Zeilen wuerden geloescht (--schreiben zum Loeschen)\n";
