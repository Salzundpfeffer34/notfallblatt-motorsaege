#!/usr/bin/env php
<?php
/*
 * import-plz.php – Version 2026-12-17.18
 * Einheitlicher PLZ-Nachzug pro Land (ersetzt/ergaenzt die Einzelskripte
 * import-postal-gb.php / import-postal-ch.php / import-postal-eu.php, die als
 * Fallback weiter bestehen). Gemeinsame Logik siehe tools/import-plz.lib.php.
 *
 * Aufruf:
 *   php tools/import-plz.php --land gb --holen                 (ONSPD, ZIP, fortsetzbar)
 *   php tools/import-plz.php --land ch --holen                 (post.ch-Mirror)
 *   php tools/import-plz.php --land fr --holen                 (La Poste Hexasmal)
 *   php tools/import-plz.php --land es --holen                 (kodens-dev/Spain-Postal-Codes, Zentroiden)
 *   php tools/import-plz.php --land be --holen                 (spatie/belgian-cities-geocoded)
 *   php tools/import-plz.php --land nl --holen                 (Bagdata-nl/postcodes-nederland, PC4-JSON)
 *   php tools/import-plz.php --land at --file PLZ.csv|json     (data.gv.at / RTR)
 *   php tools/import-plz.php --land all --holen               (alle mit URL)
 *   Optionen: --behalten, --bleiben (kein Selbst-Umzug), --frisch (GB: DELETE statt Resume)
 *
 * Neues Land hinzufuegen: Eintrag in $LAENDER unten ergaenzen (cc, url oder file-only,
 * zip/regex, comment, ccFilter, map, upsert). Rest laeuft ueber die Lib.
 */
if (PHP_SAPI !== 'cli') { http_response_code(403); exit(1); }
ini_set('memory_limit', '1024M');

require __DIR__ . '/import-plz.lib.php';

const SKRIPT_VERSION = '2026-12-17.18';

// Overpass-Mirrors (Fallback-Kette, ersterским Treffer gewinnt)
const OVERPASS_MIRRORS = ['https://overpass.osm.ch/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
echo 'import-plz.php Version ' . SKRIPT_VERSION . "\n";

$LAENDER = [
    'gb' => [
        'cc' => 'GB', 'label' => 'Grossbritannien (ONSPD)',
        'url' => 'https://www.arcgis.com/sharing/rest/content/items/9e5a92a3cfb14dc7ad43d6ea7a7b8c7f/data',
        'zip' => true, 'zipCsvRegex' => '/(^|\/)ONSPD_.*\.csv$/i',
        'resume' => true, 'upsert' => false, 'batch' => 10000, 'disableKeys' => true,
        'comment' => '', 'ccFilter' => '',
        'map' => [
            'plz' => ['pcds', 'pcd2', 'postcode'],
            'name' => ['admin_district', 'cty', 'parish', 'rgion'],
            'lat' => ['lat', 'latitude'], 'lon' => ['long', 'lon', 'longitude'],
            'admin1' => ['ctry', 'ctry26cd', 'country'],
            'cc' => [],
        ],
        'admin1Map' => ['E92000001' => 'England', 'N92000002' => 'Northern Ireland', 'S92000003' => 'Scotland', 'W92000004' => 'Wales', 'L93000001' => 'Channel Islands', 'M83000003' => 'Isle of Man', 'E92000002' => 'Wales', 'E92000003' => 'Scotland', 'E92000004' => 'Northern Ireland'],
        'admin1Fallback' => 'United Kingdom',
    ],
    'ch' => [
        'cc' => 'CH', 'label' => 'Schweiz (post.ch)',
        'url' => 'https://raw.githubusercontent.com/gamba/swiss-geolocation/master/post-codes.csv',
        'comment' => '#', 'ccFilter' => 'CH', 'upsert' => true, 'batch' => 5000,
        'map' => [
            'plz' => ['zip', 'plz', 'postcode'],
            'name' => ['post_district', 'ort', 'gemeinde', 'town', 'city', 'name'],
            'lat' => ['lat', 'latitude'], 'lon' => ['lng', 'lon', 'long', 'longitude'],
            'admin1' => ['region', 'kanton', 'admin1'], 'cc' => ['country_code', 'cc'],
        ],
    ],
    'at' => [
        'cc' => 'AT', 'label' => 'Oesterreich (Post AG / RTR)', 'url' => '',
        'upsert' => true, 'batch' => 5000,
        'map' => [
            'plz' => ['plz', 'zip', 'postcode', 'code_postal'],
            'name' => ['ort', 'gemeinde', 'name', 'ortschaft', 'town', 'city'],
            'lat' => ['lat', 'latitude'], 'lon' => ['lng', 'lon', 'long', 'longitude'],
            'admin1' => ['bundesland', 'admin1', 'region'], 'cc' => [],
        ],
    ],
    'fr' => [
        'cc' => 'FR', 'label' => 'Frankreich (La Poste Hexasmal)',
        'url' => 'https://data.laposte.fr/data-fair/api/v1/datasets/laposte-hexasmal/metadata-attachments/base-officielle-codes-postaux.csv',
        'delimAuto' => true, 'upsert' => true, 'batch' => 5000,
        'map' => [
            'plz' => ['code postal', 'code_postal', 'plz', 'zip', 'cp'],
            'name' => ['commune', 'nom_de_la_commune', 'libelle_d_acheminement', 'ville', 'ort', 'name', 'localite'],
            'lat' => ['lat', 'latitude'], 'lon' => ['lon', 'long', 'lng', 'longitude'],
            'admin1' => ['departement', 'region', 'admin1'], 'cc' => [],
        ],
    ],
    'es' => [
        'cc' => 'ES', 'label' => 'Spanien (kodens-dev/Spain-Postal-Codes)', 'url' => 'https://raw.githubusercontent.com/kodens-dev/Spain-Postal-Codes/main/postcodes-centroid.csv',
        'delimAuto' => true, 'upsert' => true, 'batch' => 5000,
        'map' => [
            'plz' => ['cp', 'codigo_postal', 'postal_code', 'plz', 'zip', 'postcode'],
            'name' => ['municipio', 'localidad', 'poblacion', 'ort', 'name', 'city'],
            'lat' => ['lat', 'latitude', 'centroid_lat'], 'lon' => ['lon', 'long', 'lng', 'longitude', 'centroid_lng'],
            'admin1' => ['provincia', 'province', 'admin1'], 'cc' => [],
        ],
    ],
    'be' => [
        'cc' => 'BE', 'label' => 'Belgien (spatie/belgian-cities-geocoded)', 'url' => 'https://raw.githubusercontent.com/spatie/belgian-cities-geocoded/master/belgian-cities-geocoded.csv',
        'delimAuto' => true, 'upsert' => true, 'batch' => 5000,
        'map' => [
            'plz' => ['plz', 'zip', 'postcode', 'postal_code', 'postal', 'code postal'],
            'name' => ['gemeente', 'municipality', 'commune', 'ort', 'name', 'city'],
            'lat' => ['lat', 'latitude'], 'lon' => ['lon', 'long', 'lng', 'longitude'],
            'admin1' => ['gewest', 'region', 'province', 'admin1'], 'cc' => [],
        ],
    ],
    'nl' => [
        'cc' => 'NL', 'label' => 'Niederlande (Bagdata-nl PC4)', 'url' => 'https://raw.githubusercontent.com/Bagdata-nl/postcodes-nederland/main/data/pc4.json',
        'upsert' => true, 'batch' => 5000,
        'map' => [
            'plz' => ['pc4', 'postcode4', 'postcode', 'plz', 'zip'],
            'name' => ['woonplaats', 'plaats', 'ort', 'name', 'city'],
            'lat' => ['lat', 'latitude'], 'lon' => ['lon', 'long', 'lng', 'longitude'],
            'admin1' => ['provincie', 'province', 'admin1'], 'cc' => [],
        ],
    ],
    'ie' => [
        'cc' => 'IE', 'label' => 'Irland (OpenStreetMap Overpass, addr:postcode)',
        'urls' => array_map(function ($m) { return $m . '?data=' . urlencode('[out:json][timeout:180];area["ISO3166-1"="IE"]->.a;nwr["addr:postcode"](area.a);out tags center;'); }, OVERPASS_MIRRORS),
        'overpass' => true, 'upsert' => true, 'batch' => 2000,
        'map' => [
            'plz' => ['postcode'], 'name' => ['city'],
            'lat' => ['lat'], 'lon' => ['lon'],
            'admin1' => [], 'cc' => [],
        ],
    ],
];

$opts = getopt('', ['land:', 'file:', 'holen', 'behalten', 'bleiben', 'frisch', 'overpass', 'help']);
if (isset($opts['help'])) {
    echo "Aufruf: php tools/import-plz.php --land gb|ch|at|fr|es|be|nl|ie|all [--holen|--file PFAD] [--behalten] [--bleiben] [--frisch]\n";
    echo "Laender mit URL: gb, ch, fr, es, be, nl, ie (--holen); nur at braucht --file (CSV/JSON/ZIP)\n";
    echo "Jedes ISO-Land per Overpass: --land xx --overpass --holen (z. B. --land de --overpass --holen)\n";
    exit(0);
}
$landArg = strtolower((string) ($opts['land'] ?? ''));
if ($landArg === '') { fwrite(STDERR, "FEHLER: --land fehlt (gb|ch|at|fr|es|be|nl|ie|all)\n"); exit(2); }
$lands = $landArg === 'all' ? array_keys($LAENDER) : explode(',', $landArg);
$hatOverpass = isset($opts['overpass']);
foreach ($lands as $l) {
    if (!isset($LAENDER[$l])) {
        if ($hatOverpass && preg_match('/^[a-z]{2}$/', $l)) {
            $cc2 = strtoupper($l);
            $LAENDER[$l] = [
                'cc' => $cc2, 'label' => $cc2 . ' (OpenStreetMap Overpass, addr:postcode)',
                'urls' => array_map(function ($m) use ($cc2) { return $m . '?data=' . urlencode('[out:json][timeout:180];area["ISO3166-1"="' . $cc2 . '"]->.a;nwr["addr:postcode"](area.a);out tags center;'); }, OVERPASS_MIRRORS),
                'overpass' => true, 'upsert' => true, 'batch' => 2000,
                'map' => ['plz' => ['postcode'], 'name' => ['city'], 'lat' => ['lat'], 'lon' => ['lon'], 'admin1' => [], 'cc' => []],
            ];
        } else {
            fwrite(STDERR, "FEHLER: unbekanntes Land '$l' – verfuegbar: " . implode(',', array_keys($LAENDER)) . " (+ ISO-2-Buchstaben mit --overpass)\n"); exit(2);
        }
    }
}
$hatFile = !empty($opts['file']);
$hatHolen = isset($opts['holen']);
if (!$hatFile && !$hatHolen) { fwrite(STDERR, "FEHLER: --holen oder --file fehlt\n"); exit(2); }
if ($hatOverpass && !$hatHolen) { fwrite(STDERR, "FEHLER: --overpass braucht --holen\n"); exit(2); }

$pdo = plz_zugang();
$self = $_SERVER['SCRIPT_FILENAME'] ?? __FILE__;
$behalten = isset($opts['behalten']);
$bleiben = isset($opts['bleiben']);
$frisch = isset($opts['frisch']);
$privateDir = plz_private_dir();
if ($hatFile && strpos((string) $opts['file'], '/') === false && strpos((string) $opts['file'], '\\') === false) {
    $opts['file'] = $privateDir . '/' . $opts['file'];
    echo "--file ohne Pfad -> $opts[file]\n";
}

$bericht = [];
register_shutdown_function(function () use (&$bericht, $privateDir) {
    $mail = 'import-plz.php ' . SKRIPT_VERSION . ' – Lauf ' . date('c') . "\n\n"
        . ($bericht ? implode("\n", $bericht) . "\n" : "(keine Laender verarbeitet)\n");
    @file_put_contents($privateDir . '/mail.txt', $mail);
});

foreach ($lands as $land) {
    $cfg = $LAENDER[$land];
    $cc = $cfg['cc'];
    echo "=== $cc ({$cfg['label']}) ===\n";

    // Eingabe beschaffen
    $dateien = [];
    if ($hatFile) {
        $file = (string) $opts['file'];
        if (preg_match('/\.zip$/i', $file)) {
            $regex = $cfg['zipCsvRegex'] ?? '/\.csv$/i';
            $dateien = plz_unzip_csvs($file, sys_get_temp_dir() . '/plz-' . $land, $regex);
        } else {
            $dateien[] = $file;
        }
    } else {
        $urls = $cfg['urls'] ?? (!empty($cfg['url']) ? [$cfg['url']] : []);
        if (empty($urls)) {
            if (count($lands) > 1) { echo "-- $land hat keine URL, wird bei --holen uebersprungen (nur per --file)\n"; $bericht[] = "SKIP    $land – keine URL (nur per --file)"; continue; }
            fwrite(STDERR, "FEHLER: $land hat keine URL – bitte --file verwenden\n"); exit(2);
        }
        $ext = 'csv';
        $dl = '';
        foreach ($urls as $u) {
            echo "-- $land: lade " . substr($u, 0, 80) . "...\n"; flush();
            if (preg_match('/\.(zip|json|csv)($|\?)/i', $u, $m)) { $ext = strtolower($m[1]); }
            $dl = plz_download($u, $privateDir . '/plz-' . $land, 'download-' . $land . '.' . $ext, $behalten);
            if ($dl !== '') { break; }
            echo "-- $land: Mirror fehlgeschlagen, naechster Versuch...\n";
        }
        if ($dl === '') {
            if (count($lands) > 1) { echo "-- $land: Download fehlgeschlagen, wird uebersprungen\n"; $bericht[] = "FEHLER  $land – Download fehlgeschlagen (alle Mirrors)"; continue; }
            $bericht[] = "FEHLER  $land – Download fehlgeschlagen (alle Mirrors)";
            fwrite(STDERR, "FEHLER: Download fehlgeschlagen – Ersatz: Datei von Hand holen und --file verwenden\n"); exit(1);
        }
        if (preg_match('/\.zip$/i', $dl)) {
            $dateien = plz_unzip_csvs($dl, sys_get_temp_dir() . '/plz-' . $land, $cfg['zipCsvRegex'] ?? '/\.csv$/i');
        } else {
            $dateien[] = $dl;
        }
    }

    // Resume (nur GB): Fortschritt ueberlebt Task-Timeouts
    $progressPfad = $privateDir . '/import-plz-' . $land . '.progress.json';
    $fortschritt = [];
    if (!empty($cfg['resume']) && !$frisch && is_file($progressPfad)) {
        $j = json_decode((string) @file_get_contents($progressPfad), true);
        if (is_array($j)) { $fortschritt = $j; }
    }
    if (!empty($cfg['resume']) && $frisch) {
        $pdo->exec("DELETE FROM plz WHERE cc = '$cc'");
        @unlink($progressPfad);
        echo "--frisch: $cc wird komplett neu importiert\n";
    } elseif (empty($cfg['upsert']) && empty($cfg['resume'])) {
        $pdo->exec("DELETE FROM plz WHERE cc = '$cc'");
        echo "Alte $cc-PLZ geloescht\n";
    } elseif (empty($cfg['upsert']) && !empty($cfg['resume']) && !is_file($progressPfad)) {
        $pdo->exec("DELETE FROM plz WHERE cc = '$cc'");
        echo "Alte $cc-PLZ geloescht (kein Resume-Fortschritt vorhanden)\n";
    }
    if (!empty($cfg['disableKeys'])) {
        try { $pdo->exec('ALTER TABLE plz DISABLE KEYS'); $pdo->exec('SET SESSION unique_checks=0'); } catch (Throwable $e) {}
    }

    set_time_limit(0);
    $pdo->beginTransaction();
    $n = 0;
    $neu = 0;
    $mitKoords = 0;
    $buf = [];
    $batch = (int) ($cfg['batch'] ?? 5000);
    foreach ($dateien as $file) {
        $kurz = basename($file);
        if (!empty($cfg['resume']) && isset($fortschritt[$kurz])) { continue; }
        list($header, $rows) = plz_parse_file($file, $cfg);
        $col = array_change_key_case(array_flip(array_map('trim', $header)), CASE_LOWER);
        $iPlz  = plz_spalte($col, $cfg['map']['plz']);
        $iName = plz_spalte($col, $cfg['map']['name']);
        $iLat  = plz_spalte($col, $cfg['map']['lat']);
        $iLon  = plz_spalte($col, $cfg['map']['lon']);
        $iAdm1 = plz_spalte($col, $cfg['map']['admin1']);
        $iCc   = plz_spalte($col, $cfg['map']['cc']);
        if ($iPlz < 0 || ($iLat < 0 && $iLon < 0 && empty($cfg['allowNoCoords']))) {
            fwrite(STDERR, "uebersprungen (keine PLZ-Spalte): $kurz – Spalten: " . implode(',', $header) . "\n");
            continue;
        }
        foreach ($rows as $line) {
            $n++;
            $plz = strtoupper(preg_replace('/[^0-9A-Za-z -]/', '', trim((string) ($line[$iPlz] ?? ''))));
            if ($plz === '' || strlen($plz) > 12) { continue; }
            if ($iCc >= 0 && !empty($cfg['ccFilter'])) {
                $rowCc = strtoupper(trim((string) ($line[$iCc] ?? '')));
                if ($rowCc !== '' && $rowCc !== $cc) { continue; }
            }
            $name = $iName >= 0 ? trim((string) ($line[$iName] ?? '')) : '';
            if ($name === '') { $name = $cc; }
            $admin1 = $iAdm1 >= 0 ? trim((string) ($line[$iAdm1] ?? '')) : null;
            if (isset($cfg['admin1Map'][$admin1])) { $admin1 = $cfg['admin1Map'][$admin1]; }
            if (($admin1 === null || $admin1 === '') && !empty($cfg['admin1Fallback'])) { $admin1 = $cfg['admin1Fallback']; }
            if ($admin1 !== null && strlen($admin1) > 20) { $admin1 = substr($admin1, 0, 20); }
            $lat = $iLat >= 0 && is_numeric($line[$iLat] ?? null) ? (float) $line[$iLat] : null;
            $lon = $iLon >= 0 && is_numeric($line[$iLon] ?? null) ? (float) $line[$iLon] : null;
            if ($lat !== null && (abs($lat) > 90.0 || abs($lon) > 180.0)) { $lat = null; $lon = null; }
            if ($lat !== null && $lon !== null) { $mitKoords++; }
            $buf[] = [$plz, $cc, $name, $admin1, $lat, $lon];
            if (count($buf) >= $batch) {
                $neu += plz_insert_batch($pdo, $buf, !empty($cfg['upsert']));
                $buf = [];
            }
            if ($n % 50000 === 0) { $pdo->commit(); $pdo->beginTransaction(); echo "$n…\n"; flush(); }
        }
        if ($buf) { $neu += plz_insert_batch($pdo, $buf, !empty($cfg['upsert'])); $buf = []; }
        if (!empty($cfg['resume'])) {
            $fortschritt[$kurz] = true;
            @file_put_contents($progressPfad, json_encode($fortschritt));
        }
        echo $kurz . " verarbeitet (bisher $n Zeilen" . (!empty($cfg['resume']) ? ', ' . count($fortschritt) . '/' . count($dateien) . ' Dateien' : '') . ")\n";
    }
    $pdo->commit();
    if (!empty($cfg['disableKeys'])) {
        try { $pdo->exec('ALTER TABLE plz ENABLE KEYS'); } catch (Throwable $e) {}
    }
    echo "FERTIG $cc: $neu PLZ importiert ($n Zeilen gelesen)\n";
    $bericht[] = "OK      $cc – $neu PLZ importiert ($n Zeilen gelesen, $mitKoords mit Koords)";
}

plz_self_move($self, $bleiben);
