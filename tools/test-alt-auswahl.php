<?php

// Nur auf der Konsole: Testwerkzeug zu alt-auswahl.php.
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/*
 * test-alt-auswahl.php – Version 2026-12-15.2
 * Selbsttest fuer tools/alt-auswahl.php (alt-Spalte, VARCHAR(255)).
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
ok('Dubletten fallen weg (auch ueber Akzente hinweg)', nf_alt_auswahl('Zuerich,ZUERICH,zurich,Zurigo', 'Zürich') === 'Zurigo,Zuerich');
ok('reine Zahlen (PLZ/Codes) und ueberlange Namen fallen weg', nf_alt_auswahl('8001,12345,' . $zuLang . ',Bern', 'Zuerich') === 'Bern');
ok('| und Zeilenumbruch werden zu Leerzeichen', nf_alt_auswahl("Alt|Ort\nNeu", 'Haupt') === 'Alt Ort Neu');
ok('Budget wird eingehalten, kurze Namen zuerst (der Rest wird gekuerzt)', nf_alt_auswahl('Aaaaaaaaaa,Bbbbbbbbbb,Cccccccccccc,Dd', 'Haupt', 26) === 'Dd,Aaaaaaaaaa,Bbbbbbbbbb');
ok('nie mehr Zeichen als das Budget (40 Namen, Budget 240)', nf_alt_laenge($voll) <= 240 && $voll !== '');
ok('hoechstens N Namen (--max-Namen)', nf_alt_auswahl('A1,A2,A3,A4', 'Haupt', 240, 60, 2) === 'A1,A2');
ok('externer Vorrang (Sprach-Vorzugsname aus alternateNamesV2) schlaegt die Heuristik', nf_alt_teile('Zirik,Zurigo,Zuerich', 'Zürich', 240, 60, 72, ['Zuerich' => 0, 'Zurigo' => 1])['alt'] === 'Zuerich,Zurigo,Zirik');
ok('nf_alt_iata zieht den Code aus den Alternativnamen (nur 3 Grossbuchstaben), sonst null', nf_alt_iata('Kloten Airport,ZRH,Flughafen Zuerich') === 'ZRH'
    && nf_alt_iata('Flughafen Zuerich,Kloten') === null && nf_alt_iata('') === null && nf_alt_iata('ZRHH,AB') === null);
ok('nf_alt_budget: echte Spaltenbreite gilt, aber nie mehr als --alt-max', nf_alt_budget(100, 240) === 100 && nf_alt_budget(255, 240) === 240 && nf_alt_budget(0, 240) === 240 && nf_alt_budget(65535, 240) === 240);

$t = nf_alt_teile('N01,N02,N03,N04,N05', 'Haupt', 7);
ok('nf_alt_teile verteilt auf drei Spalten (Budget 7: alt = N01,N02 / alt2 = N03,N04 / alt3 = N05)', $t['alt'] === 'N01,N02' && $t['alt2'] === 'N03,N04' && $t['alt3'] === 'N05');
$t0 = nf_alt_teile('N01,N02', 'Haupt', 0);
ok('nf_alt_teile mit Budget 0 -> alle drei Spalten leer', $t0['alt'] === '' && $t0['alt2'] === '' && $t0['alt3'] === '');
$tf = nf_alt_teile('Zürich,8001,Zurich,ZUERICH,Zurigo', 'Zürich', 240);
ok('nf_alt_teile filtert auch beim Verteilen (Hauptname akzent-tolerant raus, reine Zahlen raus)', $tf['alt'] === 'Zurigo,ZUERICH' && $tf['alt2'] === '' && $tf['alt3'] === '');
$viele2 = [];
for ($i = 1; $i <= 30; $i++) { $viele2[] = 'A' . str_pad((string) $i, 9, 'x'); }
$tv = nf_alt_teile(implode(',', $viele2), 'Haupt', 25);
ok('nf_alt_teile: jede Spalte bleibt im Budget, alt zuerst gefuellt, alle drei belegt', nf_alt_laenge($tv['alt']) <= 25 && nf_alt_laenge($tv['alt2']) <= 25 && nf_alt_laenge($tv['alt3']) <= 25 && $tv['alt'] !== '' && $tv['alt2'] !== '' && $tv['alt3'] !== '');

/* Regression: lange alphabetische Listen duerfen die Exonyme nicht wegkuerzen.
   GeoNames liefert die Alternativnamen alphabetisch; ohne Priorisierung faellt
   "Zurich"/"Zurigo" hinter "Цюрих"/"苏黎世" aus dem Budget. */
$lang = [];
for ($i = 1; $i <= 30; $i++) {
    $lang[] = 'Aaa' . str_pad((string) $i, 7, 'y');
}
$lang[] = 'Zurich';
$lang[] = 'Zurigo';
$tl = nf_alt_teile(implode(',', $lang), 'Beispielstadt', 240);
$beide = $tl['alt'] . ',' . $tl['alt2'] . ',' . $tl['alt3'];
ok('lange alphabetische Liste: Zurich und Zurigo bleiben erhalten', strpos($beide, 'Zurich') !== false && strpos($beide, 'Zurigo') !== false);

ok('lateinische Schreibweise verdraengt fremdschriftliche Namen (max 1 Name)', nf_alt_auswahl("Цюрих,Zurigo", 'Zürich', 240, 60, 1) === 'Zurigo');
ok('nf_alt_latein_anteil: ASCII hoch, Kyrillisch/CJK 0', nf_alt_latein_anteil('Zurich') === 1000 && nf_alt_latein_anteil("Цюрих") === 0 && nf_alt_latein_anteil("苏黎世") === 0);
ok('nf_alt_latein_anteil: Umlaut zaehlt als ueberwiegend lateinisch (5 von 7 Bytes ASCII)', nf_alt_latein_anteil('Zürich') >= 700);

/* Gemeldet: alt = "ZRH,Zirik,Zuric,zyryk,zywrh,Cirihe,…" – die Kennung "ZRH"
   (steht schon in orte.iata) und die Kleinschreib-Romanisierungen haben das
   240-Zeichen-Budget vor den lesbaren Namen gefuellt. */
$kz = nf_alt_kandidaten('ZRH,ABCDE,Zurigo,zyryk,al-Qahira', 'Zürich', 60, 24);
ok('Kennungen (IATA/ICAO/LOCODE wie ZRH, ABCDE) sind keine Alternativnamen', !in_array('ZRH', $kz, true) && !in_array('ABCDE', $kz, true) && in_array('Zurigo', $kz, true));
ok('Kleinschreib-Umschriften (zyryk) fallen weg, Namen mit Grossbuchstaben (al-Qahira) bleiben', !in_array('zyryk', $kz, true) && in_array('al-Qahira', $kz, true));
ok('kleingeschriebene Namen fallen auch beim Verteilen weg: nf_alt_teile liefert Zirik/Zuric/Zurigo/Zuerich, dann Curih/Cirihe - kein zyryk/zywrh', nf_alt_teile('ZW,zyryk,Zirik,zywrh,ZRH,Zuric,Cirihe,Curih,Zurigo,Zuerich', 'Zürich', 240) === ['alt' => 'Zirik,Zuric,Zurigo,Zuerich,Curih,Cirihe', 'alt2' => '', 'alt3' => '']);
ok('gleicher Anfangsbuchstabe wie der Hauptname zuerst (Zurigo vor Cirihe)', nf_alt_auswahl('Cirihe,Zurigo', 'Zürich', 240, 60, 1) === 'Zurigo');
ok('GROSSBUCHSTABEN-Umschrift rankt hinter der natuerlichen Schreibweise (Zurigo vor ZUERICH)', nf_alt_auswahl('ZUERICH,Zurigo', 'Zürich', 240, 60, 1) === 'Zurigo');
ok('"Zurich" selbst steht nie in alt (nur Akzent-Dublette von "Zürich"); die Suche findet es ueber die Spalte norm', !in_array('Zurich', nf_alt_kandidaten('Zurich,Zurigo', 'Zürich', 60, 24), true) && in_array('Zurigo', nf_alt_kandidaten('Zurich,Zurigo', 'Zürich', 60, 24), true));

$db = file_get_contents(__DIR__ . '/../ort-db.php');
ok('ort-db.php: alt2 und alt3 werden mitgelesen, in ?q= mitgesucht und in der Antwort an alt angehaengt', strpos($db, 'hasAlt2') !== false
    && strpos($db, 'hasAlt3') !== false
    && strpos($db, 'AS alt2') !== false
    && strpos($db, 'AS alt3') !== false
    && strpos($db, 'OR alt2 LIKE ? ESCAPE ?') !== false
    && strpos($db, 'OR alt3 LIKE ? ESCAPE ?') !== false
    && strpos($db, '(string) ($r[\'alt2\'] ?? \'\')') !== false
    && strpos($db, '(string) ($r[\'alt3\'] ?? \'\')') !== false);

$import = file_get_contents(__DIR__ . '/import-geonames.php');
ok('import-geonames.php nutzt die Auswahl fuer die alt-Spalten (alt, alt2, alt3)', strpos($import, 'nf_alt_teile($p[3], $p[1], $altBudget)') !== false
    && strpos($import, "'alt3' => 'VARCHAR(255) NULL'") !== false
    && strpos($import, 'UPDATE orte SET alt = ?, alt2 = ?, alt3 = ? WHERE geonameid = ?') !== false);
ok('import-geonames.php liest die echte Spaltenbreite (INFORMATION_SCHEMA) und legt alt als VARCHAR(255) an', strpos($import, 'CHARACTER_MAXIMUM_LENGTH') !== false && strpos($import, "'alt' => 'VARCHAR(255) NULL'") !== false);

echo $failures === 0 ? "\nALLE PRUEFUNGEN OK\n" : "\n" . $failures . " PRUEFUNG(EN) FEHLGESCHLAGEN\n";
exit($failures === 0 ? 0 : 1);
