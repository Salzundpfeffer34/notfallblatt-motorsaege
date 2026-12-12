<?php
/*
 * test-alt-auswahl.php – Selbsttest fuer tools/alt-auswahl.php (alt-Spalte, VARCHAR(255)).
 *
 * Aufruf:  php tools/test-alt-auswahl.php
 * Exit 0 = alle Pruefungen ok (laeuft in der CI im Job «php»).
 */
require_once __DIR__ . '/alt-auswahl.php';

$failures = 0;

function ok($name, $cond)
{
    global $failures;
    if ($cond) {
        echo "PASS  $name\n";
    } else {
        $failures++;
        echo "FAIL  $name\n";
    }
}

$zuLang = str_repeat('A', 61);
$viele = [];
for ($i = 1; $i <= 40; $i++) {
    $viele[] = 'Ort' . str_pad((string) $i, 9, 'x');
}
$voll = nf_alt_auswahl(implode(',', $viele), 'Hauptort', 240);

ok('nf_alt_laenge zaehlt Zeichen, nicht Bytes (Zuerich mit Umlaut = 6)', nf_alt_laenge('Zürich') === 6);
ok('leeres Feld -> leerer String', nf_alt_auswahl('', 'Zuerich') === '');
ok('Budget 0 schaltet die Auswahl ab', nf_alt_auswahl('A,B', 'Haupt', 0) === '');
ok('der Hauptname selbst faellt weg (Akzente/Gross-Kleinschreibung egal)', nf_alt_auswahl('Zurich,Zurigo', 'Zürich') === 'Zurigo');
ok('Dubletten fallen weg (auch ueber Akzente hinweg)', nf_alt_auswahl('Zuerich,ZUERICH,zurich,Zurigo', 'Zürich') === 'Zuerich,Zurigo');
ok('reine Zahlen (PLZ/Codes) und ueberlange Namen fallen weg', nf_alt_auswahl('8001,12345,' . $zuLang . ',Bern', 'Zuerich') === 'Bern');
ok('| und Zeilenumbruch werden zu Leerzeichen', nf_alt_auswahl("Alt|Ort\nNeu", 'Haupt') === 'Alt Ort Neu');
ok('Budget wird eingehalten und mit kuerzeren spaeteren Namen aufgefuellt (der Rest wird gekuerzt)', nf_alt_auswahl('aaaaaaaaaa,bbbbbbbbbb,cccccccccccc,dd', 'Haupt', 26) === 'aaaaaaaaaa,bbbbbbbbbb,dd');
ok('nie mehr Zeichen als das Budget (40 Namen, Budget 240)', nf_alt_laenge($voll) <= 240 && $voll !== '');
ok('hoechstens N Namen (--max-Namen)', nf_alt_auswahl('A1,A2,A3,A4', 'Haupt', 240, 60, 2) === 'A1,A2');
ok('nf_alt_budget: echte Spaltenbreite gilt, aber nie mehr als --alt-max', nf_alt_budget(100, 240) === 100 && nf_alt_budget(255, 240) === 240 && nf_alt_budget(0, 240) === 240 && nf_alt_budget(65535, 240) === 240);

$import = file_get_contents(__DIR__ . '/import-geonames.php');
ok('import-geonames.php nutzt die Auswahl fuer die alt-Spalte', strpos($import, 'nf_alt_auswahl($p[3], $p[1], $altBudget)') !== false);
ok('import-geonames.php liest die echte Spaltenbreite (INFORMATION_SCHEMA) und legt alt als VARCHAR(255) an', strpos($import, 'CHARACTER_MAXIMUM_LENGTH') !== false && strpos($import, "'alt' => 'VARCHAR(255) NULL'") !== false);

echo $failures === 0 ? "\nALLE PRUEFUNGEN OK\n" : "\n" . $failures . " PRUEFUNG(EN) FEHLGESCHLAGEN\n";
exit($failures === 0 ? 0 : 1);
