<?php
declare(strict_types=1);
/* wetter-proxy.php – Version 2026-12-19.1
 *
 * Warum es diese Datei gibt: einige nationale Wetterdienste liefern ihre Daten
 * ohne CORS-Header (der Browser darf sie also nicht direkt lesen) oder verlangen
 * einen API-Key, der nicht in eine statische Seite gehört. Dieser Endpunkt holt
 * die Daten serverseitig und gibt ein einheitliches JSON aus – dieselbe Form, die
 * js/wetter.js auch direkt von Open-Meteo/NWS/vedur.is bekommt:
 *
 *   { quelle, anbieter, jetzt: {temp, gefuehlt, feuchte, wind, code, mm, max, min},
 *     tage: [ {tag, max, min, mm, p, wind} ], stand }
 *
 * Sicherheit (das ist KEIN offener Proxy):
 *   - nur die Anbieter aus $PROXY_ANBIETER, niemals eine URL aus dem Request,
 *   - ausschliesslich GET, Eingaben numerisch geprüft (lat ±90, lon ±180, tage 1..5),
 *   - Upstream-URLs werden aus festen Hosts + Zahlen gebaut (keine Verkettung
 *     von Nutzereingaben in Pfade), Zeitlimit 8 s, Antwortgrösse begrenzt,
 *   - CORS nur für die eigenen Hosts (Same-Origin braucht gar keinen Header),
 *   - keine Umleitungen (ein Key darf nie an einen fremden Host gehen),
 *   - kein Logging von Koordinaten, kein Cache auf der Platte.
 *
 * API-Keys (FMI verlangt inzwischen einen kostenlosen Key, AEMET/KNMI/Météo-France
 * u. a. ebenfalls) stehen NICHT im Repository, sondern in
 * geschuetzt/wetter-zugang.local.php oder ../private/wetter-zugang.local.php:
 *   <?php return ['fmi' => ['apikey' => '...'], 'aemet' => ['apikey' => '...']];
 * Fehlt die Datei, antworten diese Anbieter mit «nicht konfiguriert»; die Seite
 * fällt dann automatisch auf Open-Meteo zurück.
 *
 * Selbsttest (ohne Netz, für die CI): php wetter-proxy.php --selbsttest
 */

const PROXY_VERSION = '2026-12-19.2';
const PROXY_TIMEOUT = 8;
const PROXY_MAX_BYTES = 2097152;           // 2 MB reichen für jede Antwort
const PROXY_MAX_TAGE = 5;
const PROXY_CACHE_SEK = 300;

/* Erlaubte Origins für CORS – die eigene Seite (Plesk) und die GitHub-Pages-Kopie. */
const PROXY_ORIGINS = [
    'https://fotoweb.li',
    'https://www.fotoweb.li',
    'https://salzundpfeffer34.github.io',
];

/**
 * Anbieter-Registry. 'url' baut die Upstream-Adresse aus festen Hosts und den
 * bereits geprüften Zahlen; '%s' bekommt die formatierte Zahl (Punkt als
 * Dezimaltrenner, kein Exponent), damit nichts aus dem Request in den Pfad läuft.
 */
function proxyAnbieter(): array
{
    return [
        'smhi' => [
            'name' => 'SMHI',
            'format' => 'json',
            'key' => null,
            'url' => static function (string $lat, string $lon, int $tage): string {
                return 'https://opendata-download-metfcst.smhi.se/api/category/pmp3g/version/2'
                    . '/geotype/point/lon/' . $lon . '/lat/' . $lat . '/data.json';
            },
        ],
        'fmi' => [
            'name' => 'Ilmatieteen laitos',
            'format' => 'xml',
            'key' => 'fmi-apikey',
            'url' => static function (string $lat, string $lon, int $tage): string {
                return 'https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature'
                    . '&storedquery_id=fmi::forecast::hirlam::surface::point::simple'
                    . '&latlon=' . $lat . ',' . $lon
                    . '&parameters=temperature,windspeedms,weathersymbol3,humidity';
            },
        ],
    ];
}

/** @return array<string,mixed> Zugangsdaten aus der lokalen, nicht versionierten Datei. */
function proxyZugang(): array
{
    foreach ([__DIR__ . '/geschuetzt/wetter-zugang.local.php', __DIR__ . '/../private/wetter-zugang.local.php'] as $datei) {
        if (is_file($datei)) {
            $daten = include $datei;
            if (is_array($daten)) {
                return $daten;
            }
        }
    }
    return [];
}

function proxyFehler(int $status, string $grund, string $meldung): never
{
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, 'FEHLER ' . $status . ' ' . $grund . ': ' . $meldung . "\n");
        exit(1);
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    echo json_encode(['fehler' => $grund, 'meldung' => $meldung, 'proxy' => PROXY_VERSION], JSON_UNESCAPED_UNICODE);
    exit;
}

function proxyOriginErlaubt(?string $origin): ?string
{
    if ($origin === null || $origin === '') {
        return null;
    }
    foreach (PROXY_ORIGINS as $erlaubt) {
        if (strcasecmp($origin, $erlaubt) === 0) {
            return $erlaubt;
        }
    }
    return null;
}

/* Holt eine Upstream-Adresse mit Zeitlimit und Grössenbegrenzung.
   Umleitungen sind absichtlich nicht erlaubt: eine Anfrage mit API-Key darf den
   Key nicht an einen fremden Host weiterschicken (nur der eingetragene Anbieter). */
function proxyHole(string $url, array $header = []): string
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => PROXY_TIMEOUT,
            CURLOPT_TIMEOUT => PROXY_TIMEOUT,
            CURLOPT_USERAGENT => 'notfallblatt-motorsaege/wetter-proxy ' . PROXY_VERSION,
            CURLOPT_HTTPHEADER => array_merge(['Accept: application/json, application/xml, text/xml;q=0.9'], $header),
        ]);
        $antwort = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $fehler = curl_error($ch);
        curl_close($ch);
        if ($antwort === false || $status < 200 || $status >= 300) {
            proxyFehler(502, 'upstream', 'Wetterdienst antwortet nicht (' . ($fehler !== '' ? $fehler : 'HTTP ' . $status) . ')');
        }
        if (strlen($antwort) > PROXY_MAX_BYTES) {
            proxyFehler(502, 'upstream', 'Antwort des Wetterdienstes ist zu gross.');
        }
        return $antwort;
    }

    $kontext = stream_context_create([
        'http' => [
            'timeout' => PROXY_TIMEOUT,
            'header' => implode("\r\n", array_merge([
                'User-Agent: notfallblatt-motorsaege/wetter-proxy ' . PROXY_VERSION,
                'Accept: application/json, application/xml, text/xml;q=0.9',
            ], $header)),
        ],
    ]);
    $antwort = @file_get_contents($url, false, $kontext, 0, PROXY_MAX_BYTES);
    if ($antwort === false) {
        proxyFehler(502, 'upstream', 'Wetterdienst antwortet nicht.');
    }
    return $antwort;
}

function proxyZahl(mixed $wert): ?float
{
    if ($wert === null || $wert === '') {
        return null;
    }
    return is_numeric($wert) ? (float) $wert : null;
}

/* SMHI liefert eigene Symbolnummern 1..27 (Wsymb2). Zuordnung auf WMO-Codes,
   damit die Seite dieselben Symbole wie bei Open-Meteo/NWS verwenden kann. */
function proxyWmoAusSmhi(int $symbol): int
{
    return match (true) {
        $symbol === 1 => 0,                  // klar
        $symbol === 2 => 1,                  // fast klar
        in_array($symbol, [3, 4, 5, 6], true) => 3,   // halb/wechselnd/bewölkt
        $symbol === 7 => 45,                 // Nebel
        in_array($symbol, [8, 9, 10], true) => 80,    // Schauer
        in_array($symbol, [11, 12], true) => 95,      // Gewitter
        in_array($symbol, [13, 14], true) => 95,      // Gewitter mit Hagel
        in_array($symbol, [15, 16, 17], true) => 73,  // Schnee
        in_array($symbol, [18, 19, 20], true) => 85,  // Schneeschauer
        in_array($symbol, [21, 22], true) => 95,      // Gewitter mit Schnee
        in_array($symbol, [23, 24], true) => 66,      // Eisregen
        $symbol === 25 => 61,                // Regen
        in_array($symbol, [26, 27], true) => 80,      // Regenschauer
        default => 3,
    };
}

/* FMI-Symbole (weathersymbol3) 1..9 → WMO. */
function proxyWmoAusFmi(int $symbol): int
{
    return match ($symbol) {
        1 => 0,     // klar
        2 => 1,     // fast klar
        3 => 2,     // halb bewölkt
        4 => 3,     // bewölkt
        5 => 45,    // Nebel
        6 => 80,    // Schauer
        7 => 65,    // Regen
        8 => 95,    // Gewitter
        9 => 73,    // Schnee
        default => 3,
    };
}

/** Gefühlte Temperatur wie in js/wetter.js (Temperatur, Luftfeuchte 0..100, Wind km/h). */
function proxyGefuehlt(?float $temp, ?float $feuchte, ?float $windKmh): ?float
{
    if ($temp === null) {
        return null;
    }
    $rh = $feuchte ?? 60.0;
    $e = $rh / 100.0 * 6.105 * exp(17.27 * $temp / (237.7 + $temp));
    $ws = ($windKmh ?? 0.0) / 3.6;
    return round($temp + 0.33 * $e - 0.70 * $ws - 4.00, 1);
}

/** Tagesgruppen aus Stundenwerten: max/min/wind je Kalendertag (UTC). */
function proxyTageAusStunden(array $stunden, int $anzahl): array
{
    $tage = [];
    foreach ($stunden as $s) {
        $tag = gmdate('Y-m-d', (int) ($s['t'] / 1000));
        if (!isset($tage[$tag])) {
            $tage[$tag] = ['tag' => $tag, 'max' => null, 'min' => null, 'mm' => null, 'p' => null, 'wind' => null];
        }
        if ($s['temp'] !== null) {
            $tage[$tag]['max'] = $tage[$tag]['max'] === null ? $s['temp'] : max($tage[$tag]['max'], $s['temp']);
            $tage[$tag]['min'] = $tage[$tag]['min'] === null ? $s['temp'] : min($tage[$tag]['min'], $s['temp']);
        }
        if ($s['wind'] !== null) {
            $tage[$tag]['wind'] = $tage[$tag]['wind'] === null ? $s['wind'] : max($tage[$tag]['wind'], $s['wind']);
        }
    }
    return array_slice(array_values($tage), 0, $anzahl);
}

/** SMHI-JSON -> einheitliche Form. */
function proxyNormalisiereSmhi(string $json, int $tage): array
{
    $daten = json_decode($json, true);
    if (!is_array($daten) || !isset($daten['timeSeries']) || !is_array($daten['timeSeries'])) {
        proxyFehler(502, 'upstream', 'SMHI-Antwort ohne timeSeries.');
    }
    $stunden = [];
    foreach ($daten['timeSeries'] as $eintrag) {
        $zeit = isset($eintrag['validTime']) ? strtotime((string) $eintrag['validTime']) : false;
        if ($zeit === false) {
            continue;
        }
        $werte = [];
        foreach (($eintrag['parameters'] ?? []) as $param) {
            $name = (string) ($param['name'] ?? '');
            if ($name !== '' && isset($param['values'][0])) {
                $werte[$name] = proxyZahl($param['values'][0]);
            }
        }
        if (!isset($werte['t'])) {
            continue;
        }
        $stunden[] = [
            't' => $zeit * 1000,
            'temp' => $werte['t'],
            'wind' => isset($werte['ws']) ? (int) round($werte['ws'] * 3.6) : null,
            'feuchte' => $werte['r'] ?? null,
            'mm' => $werte['pmean'] ?? null,
            'symbol' => isset($werte['Wsymb2']) ? (int) $werte['Wsymb2'] : null,
        ];
    }
    if ($stunden === []) {
        proxyFehler(502, 'upstream', 'SMHI-Antwort ohne brauchbare Stundenwerte.');
    }
    $jetztMs = (int) round(microtime(true) * 1000);
    $aktuell = $stunden[0];
    foreach ($stunden as $s) {
        if ($s['t'] <= $jetztMs) {
            $aktuell = $s;
        } else {
            break;
        }
    }
    $tagesListe = proxyTageAusStunden($stunden, $tage);
    return [
        'quelle' => 'SMHI',
        'anbieter' => 'smhi',
        'jetzt' => [
            'temp' => $aktuell['temp'],
            'gefuehlt' => proxyGefuehlt($aktuell['temp'], $aktuell['feuchte'], $aktuell['wind']),
            'feuchte' => $aktuell['feuchte'],
            'wind' => $aktuell['wind'],
            'code' => $aktuell['symbol'] === null ? 3 : proxyWmoAusSmhi($aktuell['symbol']),
            'mm' => $aktuell['mm'],
            'max' => $tagesListe[0]['max'] ?? null,
            'min' => $tagesListe[0]['min'] ?? null,
        ],
        'tage' => $tagesListe,
        'stand' => gmdate('c'),
    ];
}

/** FMI-WFS-XML -> einheitliche Form. */
function proxyNormalisiereFmi(string $xml, int $tage): array
{
    if (stripos($xml, '<') === false) {
        proxyFehler(502, 'upstream', 'FMI-Antwort ist kein XML.');
    }
    $stunden = [];
    if (preg_match_all('#<BsWfs:BsWfsElement[^>]*>(.*?)</BsWfs:BsWfsElement>#s', $xml, $treffer)) {
        foreach ($treffer[1] as $block) {
            if (!preg_match('#<BsWfs:Time>(.*?)</BsWfs:Time>#s', $block, $zeit) ||
                !preg_match('#<BsWfs:ParameterName>(.*?)</BsWfs:ParameterName>#s', $block, $name) ||
                !preg_match('#<BsWfs:ParameterValue>(.*?)</BsWfs:ParameterValue>#s', $block, $wert)) {
                continue;
            }
            $ms = strtotime(trim($zeit[1]));
            if ($ms === false) {
                continue;
            }
            $schluessel = (string) $ms;
            if (!isset($stunden[$schluessel])) {
                $stunden[$schluessel] = ['t' => $ms * 1000, 'temp' => null, 'wind' => null, 'feuchte' => null, 'mm' => null, 'symbol' => null];
            }
            $zahl = proxyZahl(trim($wert[1]));
            switch (trim($name[1])) {
                case 'temperature':
                    $stunden[$schluessel]['temp'] = $zahl;
                    break;
                case 'windspeedms':
                    $stunden[$schluessel]['wind'] = $zahl === null ? null : (int) round($zahl * 3.6);
                    break;
                case 'humidity':
                    $stunden[$schluessel]['feuchte'] = $zahl;
                    break;
                case 'precipitation1h':
                    $stunden[$schluessel]['mm'] = $zahl;
                    break;
                case 'weathersymbol3':
                    $stunden[$schluessel]['symbol'] = $zahl === null ? null : (int) $zahl;
                    break;
            }
        }
    }
    $stunden = array_values(array_filter($stunden, static fn (array $s): bool => $s['temp'] !== null));
    usort($stunden, static fn (array $a, array $b): int => $a['t'] <=> $b['t']);
    if ($stunden === []) {
        proxyFehler(502, 'upstream', 'FMI-Antwort ohne brauchbare Stundenwerte.');
    }
    $jetztMs = (int) round(microtime(true) * 1000);
    $aktuell = $stunden[0];
    foreach ($stunden as $s) {
        if ($s['t'] <= $jetztMs) {
            $aktuell = $s;
        } else {
            break;
        }
    }
    $tagesListe = proxyTageAusStunden($stunden, $tage);
    return [
        'quelle' => 'Ilmatieteen laitos',
        'anbieter' => 'fmi',
        'jetzt' => [
            'temp' => $aktuell['temp'],
            'gefuehlt' => proxyGefuehlt($aktuell['temp'], $aktuell['feuchte'], $aktuell['wind']),
            'feuchte' => $aktuell['feuchte'],
            'wind' => $aktuell['wind'],
            'code' => $aktuell['symbol'] === null ? 3 : proxyWmoAusFmi($aktuell['symbol']),
            'mm' => $aktuell['mm'],
            'max' => $tagesListe[0]['max'] ?? null,
            'min' => $tagesListe[0]['min'] ?? null,
        ],
        'tage' => $tagesListe,
        'stand' => gmdate('c'),
    ];
}

/** Selbsttest ohne Netz (CI): Parser gegen Beispielantworten im Dokumentformat. */
function proxySelbsttest(): int
{
    $fehler = 0;
    $pruefe = static function (string $name, bool $ok, string $detail = '') use (&$fehler): void {
        echo ($ok ? 'PASS  ' : 'FAIL  ') . $name . ($ok || $detail === '' ? '' : ' – ' . $detail) . "\n";
        if (!$ok) {
            $fehler++;
        }
    };

    $smhi = json_encode([
        'approvedTime' => '2026-12-19T06:00:00Z',
        'referenceTime' => '2026-12-19T05:00:00Z',
        'geometry' => ['type' => 'Point', 'coordinates' => [[18.07, 59.33, 30.0]]],
        'timeSeries' => [
            ['validTime' => '2026-12-19T05:00:00Z', 'parameters' => [
                ['name' => 't', 'values' => [-2]],
                ['name' => 'ws', 'values' => [4]],
                ['name' => 'r', 'values' => [80]],
                ['name' => 'Wsymb2', 'values' => [1]],
            ]],
            ['validTime' => '2026-12-19T07:00:00Z', 'parameters' => [
                ['name' => 't', 'values' => [3]],
                ['name' => 'ws', 'values' => [10]],
                ['name' => 'r', 'values' => [70]],
                ['name' => 'Wsymb2', 'values' => [26]],
            ]],
            ['validTime' => '2026-12-20T12:00:00Z', 'parameters' => [
                ['name' => 't', 'values' => [7]],
                ['name' => 'ws', 'values' => [2]],
                ['name' => 'Wsymb2', 'values' => [4]],
            ]],
        ],
    ], JSON_UNESCAPED_UNICODE);

    $smhiErg = proxyNormalisiereSmhi($smhi, 3);
    $pruefe('SMHI: jetzt.temp', $smhiErg['jetzt']['temp'] === -2.0 || $smhiErg['jetzt']['temp'] === 3.0);
    $pruefe('SMHI: Wind m/s -> km/h im Tageswert', $smhiErg['tage'][0]['wind'] === 36, (string) json_encode($smhiErg['tage'][0]['wind'] ?? null));
    $pruefe('SMHI: zwei Tagesgruppen', count($smhiErg['tage']) === 2, (string) count($smhiErg['tage']));
    $pruefe('SMHI: max/min der ersten Gruppe', $smhiErg['tage'][0]['max'] === 3.0 && $smhiErg['tage'][0]['min'] === -2.0);
    $pruefe('SMHI: Symbol 26 -> WMO 80', proxyWmoAusSmhi(26) === 80);
    $pruefe('SMHI: Quelle + Version', $smhiErg['quelle'] === 'SMHI' && PROXY_VERSION !== '');

    $fmi = '<?xml version="1.0" encoding="UTF-8"?><wfs:FeatureCollection><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T05:00:00Z</BsWfs:Time><BsWfs:ParameterName>temperature</BsWfs:ParameterName><BsWfs:ParameterValue>-4.5</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T05:00:00Z</BsWfs:Time><BsWfs:ParameterName>windspeedms</BsWfs:ParameterName><BsWfs:ParameterValue>5</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T05:00:00Z</BsWfs:Time><BsWfs:ParameterName>humidity</BsWfs:ParameterName><BsWfs:ParameterValue>90</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T05:00:00Z</BsWfs:Time><BsWfs:ParameterName>weathersymbol3</BsWfs:ParameterName><BsWfs:ParameterValue>9</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T09:00:00Z</BsWfs:Time><BsWfs:ParameterName>temperature</BsWfs:ParameterName><BsWfs:ParameterValue>-1</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T09:00:00Z</BsWfs:Time><BsWfs:ParameterName>windspeedms</BsWfs:ParameterName><BsWfs:ParameterValue>5</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T09:00:00Z</BsWfs:Time><BsWfs:ParameterName>humidity</BsWfs:ParameterName><BsWfs:ParameterValue>90</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member><wfs:member><BsWfs:BsWfsElement>'
        . '<BsWfs:Time>2026-12-19T09:00:00Z</BsWfs:Time><BsWfs:ParameterName>weathersymbol3</BsWfs:ParameterName><BsWfs:ParameterValue>9</BsWfs:ParameterValue>'
        . '</BsWfs:BsWfsElement></wfs:member></wfs:FeatureCollection>';

    $fmiErg = proxyNormalisiereFmi($fmi, 3);
    $pruefe('FMI: zwei Stundenwerte zusammengeführt', count($fmiErg['tage']) === 1, (string) count($fmiErg['tage']));
    $pruefe('FMI: Wind m/s -> km/h', $fmiErg['jetzt']['wind'] === 18, (string) json_encode($fmiErg['jetzt']['wind']));
    $pruefe('FMI: Feuchte uebernommen', $fmiErg['jetzt']['feuchte'] === 90.0);
    $pruefe('FMI: Symbol 9 -> WMO 73', $fmiErg['jetzt']['code'] === 73, (string) $fmiErg['jetzt']['code']);
    $pruefe('FMI: Tagesmaximum aus beiden Stunden', $fmiErg['tage'][0]['max'] === -1.0, (string) json_encode($fmiErg['tage'][0]['max']));
    $pruefe('FMI: Quelle', $fmiErg['quelle'] === 'Ilmatieteen laitos');

    $pruefe('Gefuehlte Temperatur plausibel', (function (): bool {
        $g = proxyGefuehlt(30.0, 60.0, 10.0);
        return $g !== null && $g > 30 && $g < 35;
    })());
    $pruefe('Gefuehlte Temperatur ohne Messwert = null', proxyGefuehlt(null, 60.0, 10.0) === null);

    echo $fehler === 0 ? "\nPROXY-SELBSTTEST OK\n" : "\n" . $fehler . " PRUEFUNG(EN) FEHLGESCHLAGEN\n";
    return $fehler === 0 ? 0 : 1;
}

// ---------- CLI (Selbsttest) ----------

if (PHP_SAPI === 'cli') {
    if (in_array('--selbsttest', $argv ?? [], true)) {
        exit(proxySelbsttest());
    }
    fwrite(STDERR, "wetter-proxy.php " . PROXY_VERSION . " – Web-Endpunkt.\n"
        . "Selbsttest: php wetter-proxy.php --selbsttest\n");
    exit(1);
}

// ---------- Web-Endpunkt ----------

$origin = isset($_SERVER['HTTP_ORIGIN']) ? (string) $_SERVER['HTTP_ORIGIN'] : null;
$erlaubt = proxyOriginErlaubt($origin);
if ($erlaubt !== null) {
    header('Access-Control-Allow-Origin: ' . $erlaubt);
    header('Vary: Origin');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    header('Allow: GET');
    proxyFehler(405, 'methode', 'Nur GET ist erlaubt.');
}

$rohLat = $_GET['lat'] ?? null;
$rohLon = $_GET['lon'] ?? null;
if (!is_string($rohLat) || !is_string($rohLon) || !is_numeric($rohLat) || !is_numeric($rohLon)) {
    proxyFehler(400, 'eingabe', 'lat und lon muessen Zahlen sein.');
}
$lat = (float) $rohLat;
$lon = (float) $rohLon;
if ($lat < -90.0 || $lat > 90.0 || $lon < -180.0 || $lon > 180.0) {
    proxyFehler(400, 'eingabe', 'Koordinaten ausserhalb des gueltigen Bereichs.');
}
/* Nur Punkt-Koordinaten mit 4 Dezimalstellen gehen an die Dienste – keine
   Zeichenketten, keine Pfadteile, kein Spielraum fuer Injection. */
$latText = number_format($lat, 4, '.', '');
$lonText = number_format($lon, 4, '.', '');

$tage = isset($_GET['tage']) && is_string($_GET['tage']) && ctype_digit($_GET['tage']) ? (int) $_GET['tage'] : 3;
$tage = max(1, min(PROXY_MAX_TAGE, $tage));

$kennung = isset($_GET['anbieter']) && is_string($_GET['anbieter']) ? strtolower(trim($_GET['anbieter'])) : '';
$anbieterListe = proxyAnbieter();
if ($kennung === '' || !isset($anbieterListe[$kennung])) {
    proxyFehler(400, 'anbieter', 'Unbekannter Anbieter. Erlaubt: ' . implode(', ', array_keys($anbieterListe)));
}
$anbieter = $anbieterListe[$kennung];

$header = [];
if ($anbieter['key'] !== null) {
    $zugang = proxyZugang();
    $key = $zugang[$kennung]['apikey'] ?? '';
    if (!is_string($key) || $key === '') {
        proxyFehler(503, 'nicht-konfiguriert', 'Fuer ' . $anbieter['name'] . ' fehlt der API-Key (geschuetzt/wetter-zugang.local.php).');
    }
    $header[] = $anbieter['key'] . ': ' . $key;
}

$url = ($anbieter['url'])($latText, $lonText, $tage);
$antwort = proxyHole($url, $header);

$ergebnis = $anbieter['format'] === 'json'
    ? proxyNormalisiereSmhi($antwort, $tage)
    : proxyNormalisiereFmi($antwort, $tage);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: public, max-age=' . PROXY_CACHE_SEK);
echo json_encode($ergebnis, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
