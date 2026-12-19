<?php
declare(strict_types=1);
/* wetter-proxy.php – Version 2026-12-19.5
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
 * Keine veralteten Funktionen: jede Deprecated-Warnung würde im JSON landen und
 * die Antwort unlesbar machen (curl_close() ist ab PHP 8.5 veraltet und wird
 * hier nicht mehr aufgerufen). Die Wartung prüft das:
 *   php tools/wetter-proxy-pflege.php   (Status zeigt veraltete Aufrufe an)
 *
 * Selbsttest (ohne Netz, für die CI): php wetter-proxy.php --selbsttest
 */

const PROXY_VERSION = '2026-12-19.5';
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
            'keyImQuery' => false,
            'normalisieren' => 'proxyNormalisiereSmhi',
            'url' => static function (string $lat, string $lon, int $tage): string {
                /* Die alte Kategorie pmp3g/version/2 wurde am 31.03.2026 eingestellt. */
                return 'https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1'
                    . '/geotype/point/lon/' . $lon . '/lat/' . $lat . '/data.json';
            },
        ],
        'fmi' => [
            'name' => 'Ilmatieteen laitos',
            'format' => 'xml',
            'key' => 'fmi-apikey',
            'keyImQuery' => false,
            'normalisieren' => 'proxyNormalisiereFmi',
            'url' => static function (string $lat, string $lon, int $tage): string {
                return 'https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature'
                    . '&storedquery_id=fmi::forecast::hirlam::surface::point::simple'
                    . '&latlon=' . $lat . ',' . $lon
                    . '&parameters=temperature,windspeedms,weathersymbol3,humidity';
            },
        ],
        /* AEMET (Spanien) veroeffentlicht die Vorhersage pro Gemeinde und
           verlangt einen kostenlosen Key. AEMET erwartet ihn als
           Query-Parameter (api_key), nicht als Header. */
        'aemet' => [
            'name' => 'AEMET',
            'format' => 'json',
            'key' => 'api_key',
            'keyImQuery' => true,
            'normalisieren' => 'proxyNormalisiereAemet',
            'url' => static function (string $lat, string $lon, int $tage, string $key = ''): string {
                return 'https://opendata.aemet.es/opendata/api/prediccion/especifica/municipio/diaria/'
                    . proxyAemetGemeinde($lat, $lon, $key);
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
function proxyHole(string $url, array $header = [], int $maxBytes = PROXY_MAX_BYTES): string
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
        /* Kein curl_close(): seit PHP 8.0 wirkungslos und ab PHP 8.5 veraltet –
           die Deprecated-Warnung wuerde sonst in die JSON-Antwort geschrieben
           (der Server laeuft auf PHP 8.5). Das Handle gibt PHP selbst frei. */
        if ($antwort === false || $status < 200 || $status >= 300) {
            proxyFehler(502, 'upstream', 'Wetterdienst antwortet nicht (' . ($fehler !== '' ? $fehler : 'HTTP ' . $status) . ')');
        }
        if (strlen($antwort) > $maxBytes) {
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
    $antwort = @file_get_contents($url, false, $kontext, 0, $maxBytes);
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
        /* Regenmenge summieren, Regenwahrscheinlichkeit als Tagesmaximum – sonst
           blieben «mm» und «p» in der Tagesliste leer (SMHI liefert beides). */
        if (isset($s['mm']) && $s['mm'] !== null) {
            $tage[$tag]['mm'] = ($tage[$tag]['mm'] ?? 0) + $s['mm'];
        }
        if (isset($s['p']) && $s['p'] !== null) {
            $tage[$tag]['p'] = $tage[$tag]['p'] === null ? $s['p'] : max($tage[$tag]['p'], $s['p']);
        }
    }
    $tage = array_values($tage);
    foreach ($tage as $i => $tagWerte) {
        if ($tagWerte['mm'] !== null) {
            $tage[$i]['mm'] = round($tagWerte['mm'], 1);
        }
    }
    return array_slice($tage, 0, $anzahl);
}

/** SMHI-JSON -> einheitliche Form. */
/* SMHI hat die alte pmp3g-v2-API am 31.03.2026 eingestellt (alle Pfade der
   Kategorie antworten seither mit 404). Nachfolgerin ist snow1g/version/1 mit
   flachem «data»-Objekt statt «parameters[]». Beide Formen werden gelesen –
   die Parameter heissen dort air_temperature, wind_speed, relative_humidity,
   precipitation_amount_mean_deterministic, probability_of_precipitation und
   symbol_code; das Symbol ist wie früher eine Zahl (1..27). */
function proxyNormalisiereSmhi(string $json, int $tage): array
{
    $daten = json_decode($json, true);
    if (!is_array($daten) || !isset($daten['timeSeries']) || !is_array($daten['timeSeries'])) {
        proxyFehler(502, 'upstream', 'SMHI-Antwort ohne timeSeries.');
    }
    $stunden = [];
    $neuesFormat = false;
    foreach ($daten['timeSeries'] as $eintrag) {
        $zeit = false;
        if (isset($eintrag['time'])) {
            $zeit = strtotime((string) $eintrag['time']);
        } elseif (isset($eintrag['validTime'])) {
            $zeit = strtotime((string) $eintrag['validTime']);
        }
        if ($zeit === false) {
            continue;
        }
        $symbol = null;
        $feuchte = null;
        $regenwahrscheinlichkeit = null;
        if (isset($eintrag['data']) && is_array($eintrag['data'])) {
            $neuesFormat = true;
            $werte = $eintrag['data'];
            $temp = proxyZahl($werte['air_temperature'] ?? null);
            $wind = proxyZahl($werte['wind_speed'] ?? null);
            $feuchte = proxyZahl($werte['relative_humidity'] ?? null);
            $mm = proxyZahl($werte['precipitation_amount_mean_deterministic'] ?? null);
            $regenwahrscheinlichkeit = proxyZahl($werte['probability_of_precipitation'] ?? null);
            $symbol = proxyZahl($werte['symbol_code'] ?? null);
        } else {
            $werte = [];
            foreach (($eintrag['parameters'] ?? []) as $param) {
                $name = (string) ($param['name'] ?? '');
                if ($name !== '' && isset($param['values'][0])) {
                    $werte[$name] = proxyZahl($param['values'][0]);
                }
            }
            $temp = $werte['t'] ?? null;
            $wind = $werte['ws'] ?? null;
            $feuchte = $werte['r'] ?? null;
            $mm = $werte['pmean'] ?? null;
            $symbol = $werte['Wsymb2'] ?? null;
        }
        if ($temp === null) {
            continue;
        }
        $stunden[] = [
            't' => $zeit * 1000,
            'temp' => $temp,
            'wind' => $wind === null ? null : (int) round($wind * 3.6),
            'feuchte' => $feuchte,
            'mm' => $mm,
            'p' => $regenwahrscheinlichkeit,
            'symbol' => $symbol === null ? null : (int) $symbol,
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
        'format' => $neuesFormat ? 'snow1g' : 'pmp3g',
        'jetzt' => [
            'temp' => $aktuell['temp'],
            'gefuehlt' => proxyGefuehlt($aktuell['temp'], $aktuell['feuchte'], $aktuell['wind']),
            'feuchte' => $aktuell['feuchte'],
            'wind' => $aktuell['wind'],
            'code' => $aktuell['symbol'] === null ? 3 : proxyWmoAusSmhi($aktuell['symbol']),
            'mm' => $aktuell['mm'],
            'p' => $aktuell['p'],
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
/* ---------- AEMET (Spanien) ---------- */

/* Nur https und nur der erwartete Host (die Daten-URL kommt aus der Antwort des
   Anbieters – ohne diese Pruefung waere sie ein Einfallstor fuer fremde Hosts). */
function proxyUrlErlaubt(string $url, string $host): bool
{
    $teile = parse_url($url);
    if (!is_array($teile) || ($teile['scheme'] ?? '') !== 'https') {
        return false;
    }
    $hostTeil = strtolower((string) ($teile['host'] ?? ''));
    return $hostTeil === $host || str_ends_with($hostTeil, '.' . $host);
}

function proxyAbstandKm(float $lat1, float $lon1, float $lat2, float $lon2): float
{
    $r = 6371.0;
    $p = M_PI / 180;
    $dLat = ($lat2 - $lat1) * $p;
    $dLon = ($lon2 - $lon1) * $p;
    $a = sin($dLat / 2) ** 2 + cos($lat1 * $p) * cos($lat2 * $p) * sin($dLon / 2) ** 2;
    return 2 * $r * asin(min(1.0, sqrt($a)));
}

/* AEMET nennt Koordinaten je nach Feld als Dezimalzahl («40.4168») oder als
   Grad/Minuten/Sekunden mit Himmelsrichtung («402500N»). Beides wird hier zu
   Dezimalgrad; S und W (bzw. O) werden negativ. */
function proxyAemetGrad(string $text): ?float
{
    $roh = strtoupper(trim($text));
    if ($roh === '') {
        return null;
    }
    $richtung = '';
    if (preg_match('/([NSOEW])$/', $roh, $treffer)) {
        $richtung = $treffer[1];
    }
    if (preg_match('/[.,]/', $roh)) {
        $wert = proxyZahl(str_replace(',', '.', preg_replace('/[^0-9.,\-]/', '', $roh)));
        if ($wert === null) {
            return null;
        }
    } else {
        $ziffern = (string) preg_replace('/\D/', '', $roh);
        if (strlen($ziffern) < 4) {
            return null;
        }
        $laenge = strlen($ziffern);
        $grad = (int) substr($ziffern, 0, $laenge - 4);
        $minuten = (int) substr($ziffern, $laenge - 4, 2);
        $sekunden = (int) substr($ziffern, $laenge - 2, 2);
        $wert = $grad + $minuten / 60 + $sekunden / 3600;
    }
    if ($richtung === 'S' || $richtung === 'W' || $richtung === 'O') {
        $wert = -abs($wert);
    }
    return $wert;
}

/* AEMET liefert die Daten als ISO-8859-1; ist die Antwort schon UTF-8, bleibt
   sie unangetastet (sonst waeren die Umlaute zerstoert). */
function proxyAemetUtf8(string $text): string
{
    if (str_starts_with($text, "\xEF\xBB\xBF")) {
        return substr($text, 3);
    }
    if (function_exists('mb_check_encoding') && mb_check_encoding($text, 'UTF-8')) {
        return $text;
    }
    if (function_exists('mb_convert_encoding')) {
        return mb_convert_encoding($text, 'UTF-8', 'ISO-8859-1');
    }
    if (function_exists('iconv')) {
        return (string) iconv('ISO-8859-1', 'UTF-8', $text);
    }
    return $text;
}

/** @return list<array{id:string,lat:float,lon:float}> */
function proxyAemetAusListe(string $roh): array
{
    $daten = json_decode($roh, true);
    if (!is_array($daten)) {
        $daten = json_decode(proxyAemetUtf8($roh), true);
    }
    if (!is_array($daten)) {
        return [];
    }
    $orte = [];
    foreach ($daten as $eintrag) {
        if (!is_array($eintrag)) {
            continue;
        }
        $id = (string) ($eintrag['id'] ?? '');
        $id = (string) preg_replace('/\D/', '', (string) preg_replace('/^id/i', '', $id));
        if ($id === '' || strlen($id) > 5) {
            continue;
        }
        $lat = proxyAemetGrad((string) ($eintrag['latitud'] ?? ''));
        $lon = proxyAemetGrad((string) ($eintrag['longitud'] ?? ''));
        if ($lat === null || $lon === null || $lat < -90 || $lat > 90 || $lon < -180 || $lon > 180) {
            continue;
        }
        $orte[] = ['id' => str_pad($id, 5, '0', STR_PAD_LEFT), 'lat' => $lat, 'lon' => $lon];
    }
    return $orte;
}

/* Gemeindeliste (rund 8000 Eintraege, ~1,5 MB) – einmal pro Woche geholt und
   in der temporaeren Ablage gehalten, damit nicht jede Wetterzeile sie zieht.
   AEMET antwortet zweistufig: erst {datos: <url>}, dann die Daten selbst. */
/* Ablage der Gemeindeliste: zuerst die temporaere Ablage, sonst
   geschuetzt/cache (per .htaccess gesperrt, in .gitignore). Ist beides nicht
   beschreibbar, wird die Liste je Anfrage geholt – langsam, aber funktional. */
function proxyAemetCacheDatei(): string
{
    static $datei = null;
    if ($datei !== null) {
        return $datei;
    }
    $kandidaten = [sys_get_temp_dir() . '/notfallblatt-aemet-gemeinden.json'];
    $eigenes = __DIR__ . '/geschuetzt/cache';
    if (!is_dir($eigenes)) {
        @mkdir($eigenes, 0770, true);
    }
    if (is_dir($eigenes)) {
        $kandidaten[] = $eigenes . '/aemet-gemeinden.json';
    }
    foreach ($kandidaten as $pfad) {
        if (is_writable(dirname($pfad))) {
            $datei = $pfad;
            return $datei;
        }
    }
    $datei = $kandidaten[0];
    return $datei;
}

function proxyAemetGemeindenListe(string $key): array
{
    $cacheDatei = proxyAemetCacheDatei();
    if (is_file($cacheDatei) && (time() - (int) filemtime($cacheDatei)) < 604800) {
        $zwischen = json_decode((string) @file_get_contents($cacheDatei), true);
        if (is_array($zwischen) && $zwischen !== []) {
            return $zwischen;
        }
    }
    $roh = proxyHole('https://opendata.aemet.es/opendata/api/maestro/municipios?api_key=' . $key, [], 8388608);
    $orte = proxyAemetAusListe($roh);
    if ($orte === []) {
        $daten = json_decode($roh, true);
        $url = is_array($daten) && isset($daten['datos']) ? (string) $daten['datos'] : '';
        if ($url === '' || !proxyUrlErlaubt($url, 'opendata.aemet.es')) {
            proxyFehler(502, 'upstream', 'AEMET-Gemeindeliste ist nicht abrufbar.');
        }
        $orte = proxyAemetAusListe(proxyHole($url, [], 8388608));
    }
    if ($orte === []) {
        proxyFehler(502, 'upstream', 'AEMET-Gemeindeliste enthaelt keine Orte.');
    }
    @file_put_contents($cacheDatei, json_encode($orte, JSON_UNESCAPED_UNICODE));
    return $orte;
}

function proxyAemetGemeinde(string $lat, string $lon, string $key): string
{
    $orte = proxyAemetGemeindenListe($key);
    $bester = '';
    $besterAbstand = INF;
    foreach ($orte as $ort) {
        $d = proxyAbstandKm((float) $lat, (float) $lon, $ort['lat'], $ort['lon']);
        if ($d < $besterAbstand) {
            $besterAbstand = $d;
            $bester = $ort['id'];
        }
    }
    if ($bester === '' || $besterAbstand > 60) {
        proxyFehler(502, 'upstream', 'AEMET: keine Gemeinde in Reichweite.');
    }
    return $bester;
}

/* AEMET-Codes fuer estadoCielo -> WMO. Die Zuordnung folgt der offiziellen
   Code-Tabelle (11 despejado … 83 calima). */
function proxyWmoAusAemet(int $code): int
{
    return match (true) {
        $code === 11 => 0,
        $code === 12, $code === 17 => 1,
        $code === 13 => 2,
        $code === 14, $code === 15, $code === 16 => 3,
        $code >= 23 && $code <= 26 => $code >= 25 ? 65 : 63,
        $code >= 43 && $code <= 46 => 61,
        $code >= 51 && $code <= 58 => 95,
        $code >= 61 && $code <= 64 => $code >= 63 ? 75 : 71,
        $code >= 71 && $code <= 74 => 71,
        $code >= 81 && $code <= 83 => 45,
        default => 3,
    };
}

/** Erster nicht-leerer Wert einer AEMET-Liste ([{periodo, value}] bzw. velocidad). */
function proxyAemetErsterWert(mixed $liste, string $feld = 'value'): ?float
{
    if (!is_array($liste)) {
        return null;
    }
    foreach ($liste as $eintrag) {
        if (!is_array($eintrag) || !isset($eintrag[$feld])) {
            continue;
        }
        $wert = proxyZahl($eintrag[$feld]);
        if ($wert !== null) {
            return $wert;
        }
    }
    return null;
}

/* Erste nicht-leere Zustandsangabe (estadoCielo) als AEMET-Code. */
function proxyAemetErsterCode(mixed $liste): int
{
    if (!is_array($liste)) {
        return 0;
    }
    foreach ($liste as $eintrag) {
        if (!is_array($eintrag) || !isset($eintrag['value']) || $eintrag['value'] === '') {
            continue;
        }
        $code = (int) $eintrag['value'];
        if ($code > 0) {
            return $code;
        }
    }
    return 0;
}

/* AEMET antwortet zweistufig: {descripcion, estado, datos: <url>}, erst die
   zweite Antwort enthaelt die Vorhersage. $datosRoh dient dem Selbsttest. */
function proxyNormalisiereAemet(string $json, int $tage, ?string $datosRoh = null): array
{
    $daten = json_decode($json, true);
    if (!is_array($daten)) {
        proxyFehler(502, 'upstream', 'AEMET-Antwort ist kein JSON.');
    }
    if ((int) ($daten['estado'] ?? 0) !== 200) {
        $meldung = is_string($daten['descripcion'] ?? null) ? $daten['descripcion'] : 'unbekannt';
        proxyFehler(502, 'upstream', 'AEMET meldet: ' . $meldung);
    }
    if ($datosRoh === null) {
        $url = is_string($daten['datos'] ?? null) ? (string) $daten['datos'] : '';
        if ($url === '' || !proxyUrlErlaubt($url, 'opendata.aemet.es')) {
            proxyFehler(502, 'upstream', 'AEMET liefert keine brauchbare Daten-URL.');
        }
        $datosRoh = proxyHole($url, [], 4194304);
    }
    $vorhersage = json_decode($datosRoh, true);
    if (!is_array($vorhersage)) {
        $vorhersage = json_decode(proxyAemetUtf8($datosRoh), true);
    }
    if (!is_array($vorhersage) || !isset($vorhersage[0]) || !is_array($vorhersage[0])) {
        proxyFehler(502, 'upstream', 'AEMET-Vorhersage ist leer.');
    }
    $ort = $vorhersage[0];
    $dia = $ort['prediccion']['dia'] ?? null;
    if (!is_array($dia) || $dia === []) {
        proxyFehler(502, 'upstream', 'AEMET-Vorhersage ohne Tage.');
    }

    $tageListe = [];
    $jetztTemp = null;
    $jetztFeuchte = null;
    foreach ($dia as $eintrag) {
        if (!is_array($eintrag)) {
            continue;
        }
        $datum = substr((string) ($eintrag['fecha'] ?? ''), 0, 10);
        if ($datum === '') {
            continue;
        }
        $temp = is_array($eintrag['temperatura'] ?? null) ? $eintrag['temperatura'] : [];
        $feuchteBlock = is_array($eintrag['humedadRelativa'] ?? null) ? $eintrag['humedadRelativa'] : [];
        $feuchte = proxyAemetErsterWert($feuchteBlock['dato'] ?? null);
        if ($feuchte === null) {
            $feuchte = proxyZahl($feuchteBlock['maxima'] ?? null);
        }
        $code = proxyAemetErsterCode($eintrag['estadoCielo'] ?? null);
        $wind = proxyAemetErsterWert($eintrag['viento'] ?? null, 'velocidad');
        if ($tageListe === []) {
            $jetztTemp = proxyAemetErsterWert($temp['dato'] ?? null);
            $jetztFeuchte = $feuchte;
        }
        $tageListe[] = [
            'tag' => $datum,
            'max' => proxyZahl($temp['maxima'] ?? null),
            'min' => proxyZahl($temp['minima'] ?? null),
            'mm' => proxyAemetErsterWert($eintrag['precipitacion'] ?? null),
            'p' => proxyAemetErsterWert($eintrag['probPrecipitacion'] ?? null),
            'wind' => $wind,
            'code' => $code === 0 ? 3 : proxyWmoAusAemet($code),
        ];
    }
    if ($tageListe === []) {
        proxyFehler(502, 'upstream', 'AEMET-Vorhersage ohne verwertbare Tage.');
    }

    $heute = $tageListe[0];
    return [
        'quelle' => 'AEMET',
        'anbieter' => 'aemet',
        'jetzt' => [
            'temp' => $jetztTemp,
            'gefuehlt' => proxyGefuehlt($jetztTemp, $jetztFeuchte, $heute['wind']),
            'feuchte' => $jetztFeuchte,
            'wind' => $heute['wind'],
            'code' => $heute['code'],
            'mm' => $heute['mm'],
            'max' => $heute['max'],
            'min' => $heute['min'],
            'p' => $heute['p'],
        ],
        'tage' => array_slice($tageListe, 0, max(1, min(PROXY_MAX_TAGE, $tage))),
        'stand' => gmdate('c'),
    ];
}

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

    /* Neues Format (snow1g, seit 31.03.2026): flaches data-Objekt. Die Zeiten
       werden relativ zu jetzt gesetzt, damit der Fall unabhängig von der
       Uhrzeit des Testlaufs ist. */
    $smhiNeu = json_encode([
        'createdTime' => gmdate('c', time() - 7200),
        'referenceTime' => gmdate('c', time() - 7200),
        'geometry' => ['type' => 'Point', 'coordinates' => [[18.07, 59.33]]],
        'timeSeries' => [
            ['time' => gmdate('c', time() - 7200), 'intervalParametersStartTime' => gmdate('c', time() - 10800), 'data' => [
                'air_temperature' => 5.0,
                'wind_speed' => 3.4,
                'relative_humidity' => 98,
                'precipitation_amount_mean_deterministic' => 0.1,
                'probability_of_precipitation' => 55,
                'symbol_code' => 4,
            ]],
            ['time' => gmdate('c', time() - 3600), 'intervalParametersStartTime' => gmdate('c', time() - 7200), 'data' => [
                'air_temperature' => 6.5,
                'wind_speed' => 5.0,
                'relative_humidity' => 90,
                'precipitation_amount_mean_deterministic' => 0.4,
                'probability_of_precipitation' => 70,
                'symbol_code' => 18,
            ]],
        ],
    ], JSON_UNESCAPED_UNICODE);
    $smhiNeuErg = proxyNormalisiereSmhi($smhiNeu, 3);
    $pruefe('SMHI snow1g: Format erkannt', ($smhiNeuErg['format'] ?? '') === 'snow1g');
    $pruefe(
        'SMHI snow1g: jetzt aus data-Objekt (Temperatur, Wind, mm, Regenwahrscheinlichkeit)',
        $smhiNeuErg['jetzt']['temp'] === 6.5
            && $smhiNeuErg['jetzt']['wind'] === 18
            && $smhiNeuErg['jetzt']['mm'] === 0.4
            && $smhiNeuErg['jetzt']['p'] === 70.0,
        (string) json_encode($smhiNeuErg['jetzt'])
    );
    $pruefe('SMHI snow1g: symbol_code 18 -> WMO', $smhiNeuErg['jetzt']['code'] === proxyWmoAusSmhi(18));
    $pruefe('SMHI snow1g: Tagesliste gefüllt', count($smhiNeuErg['tage']) >= 1);
    $pruefe(
        'SMHI snow1g: Tagesregen summiert, Regenwahrscheinlichkeit als Tagesmaximum',
        abs(array_sum(array_column($smhiNeuErg['tage'], 'mm')) - 0.5) < 0.001
            && max(array_column($smhiNeuErg['tage'], 'p')) === 70.0,
        (string) json_encode($smhiNeuErg['tage'])
    );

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

    // --- AEMET (Spanien) ---
    $orte = proxyAemetAusListe(json_encode([
        ['id' => 'id28079', 'nombre' => 'Madrid', 'latitud' => '402500N', 'longitud' => '034250W'],
        ['id' => 'id08019', 'nombre' => 'Barcelona', 'latitud' => '41.3874', 'longitud' => '2.1686'],
        ['id' => 'id99999', 'nombre' => 'Kaputt', 'latitud' => '', 'longitud' => ''],
    ], JSON_UNESCAPED_UNICODE));
    $pruefe('AEMET: Gemeindeliste geparst (2 von 3, eine ohne Koordinaten)', count($orte) === 2, (string) count($orte));
    $pruefe(
        'AEMET: Koordinaten Grad/Minuten/Sekunden und Dezimal',
        count($orte) === 2
            && $orte[0]['id'] === '28079'
            && abs($orte[0]['lat'] - 40.4167) < 0.001
            && abs($orte[0]['lon'] + 3.7139) < 0.001
            && abs($orte[1]['lat'] - 41.3874) < 0.0001
            && abs($orte[1]['lon'] - 2.1686) < 0.0001,
        (string) json_encode($orte)
    );
    $pruefe('AEMET: Grad-Parser Randfaelle', proxyAemetGrad('') === null && proxyAemetGrad('12') === null
        && proxyAemetGrad('402500N') !== null && proxyAemetGrad('034250W') !== null);
    $pruefe('AEMET: nur https und nur der eigene Host', proxyUrlErlaubt('https://opendata.aemet.es/opendata/sh/abc', 'opendata.aemet.es')
        && !proxyUrlErlaubt('http://opendata.aemet.es/opendata/sh/abc', 'opendata.aemet.es')
        && !proxyUrlErlaubt('https://boese.example/x', 'opendata.aemet.es')
        && !proxyUrlErlaubt('https://opendata.aemet.es.boese.example/x', 'opendata.aemet.es'));

    $aemetErste = json_encode([
        'descripcion' => 'exito',
        'estado' => 200,
        'datos' => 'https://opendata.aemet.es/opendata/sh/beispiel',
    ], JSON_UNESCAPED_UNICODE);
    $aemetDaten = json_encode([[
        'id' => '28079', 'municipio' => 'Madrid', 'provincia' => 'Madrid', 'nombre' => 'Madrid',
        'prediccion' => ['dia' => [
            [
                'fecha' => '2026-12-19',
                'probPrecipitacion' => [['value' => '0', 'periodo' => '00-24']],
                'estadoCielo' => [['value' => '', 'descripcion' => '', 'periodo' => '00-12'], ['value' => '11', 'descripcion' => 'Despejado', 'periodo' => '12-24']],
                'viento' => [['direccion' => 'C', 'velocidad' => '10', 'periodo' => '00-24']],
                'temperatura' => ['maxima' => '12', 'minima' => '3', 'dato' => [['value' => '5', 'hora' => '06'], ['value' => '9', 'hora' => '12']]],
                'humedadRelativa' => ['maxima' => '80', 'minima' => '45', 'dato' => [['value' => '70', 'hora' => '06']]],
                'precipitacion' => [['value' => '0', 'periodo' => '00-24']],
            ],
            [
                'fecha' => '2026-12-20',
                'probPrecipitacion' => [['value' => '75', 'periodo' => '00-24']],
                'estadoCielo' => [['value' => '25', 'descripcion' => 'Muy nuboso con lluvia', 'periodo' => '00-24']],
                'viento' => [['direccion' => 'SO', 'velocidad' => '25', 'periodo' => '00-24']],
                'temperatura' => ['maxima' => '14', 'minima' => '6', 'dato' => [['value' => '8', 'hora' => '06']]],
                'humedadRelativa' => ['maxima' => '90', 'minima' => '50', 'dato' => [['value' => '85', 'hora' => '06']]],
                'precipitacion' => [['value' => '4.2', 'periodo' => '00-24']],
            ],
        ]],
    ]], JSON_UNESCAPED_UNICODE);
    $aemetErg = proxyNormalisiereAemet($aemetErste, 3, $aemetDaten);
    $pruefe('AEMET: zwei Tage, Quelle gesetzt', count($aemetErg['tage']) === 2 && $aemetErg['quelle'] === 'AEMET');
    $pruefe(
        'AEMET: heute (leerer Zustand wird uebersprungen, dato-Wert als aktuelle Temperatur)',
        $aemetErg['jetzt']['temp'] === 5.0
            && $aemetErg['jetzt']['max'] === 12.0
            && $aemetErg['jetzt']['min'] === 3.0
            && $aemetErg['jetzt']['code'] === 0
            && $aemetErg['jetzt']['p'] === 0.0
            && $aemetErg['jetzt']['wind'] === 10.0
            && $aemetErg['jetzt']['feuchte'] === 70.0,
        (string) json_encode($aemetErg['jetzt'])
    );
    $pruefe(
        'AEMET: zweiter Tag (Regen 25 -> WMO 65, 4.2 mm, 75 %)',
        $aemetErg['tage'][1]['tag'] === '2026-12-20'
            && $aemetErg['tage'][1]['code'] === 65
            && $aemetErg['tage'][1]['mm'] === 4.2
            && $aemetErg['tage'][1]['p'] === 75.0
            && $aemetErg['tage'][1]['wind'] === 25.0,
        (string) json_encode($aemetErg['tage'][1])
    );
    $pruefe('AEMET: Wettercodes auf WMO', proxyWmoAusAemet(11) === 0 && proxyWmoAusAemet(13) === 2
        && proxyWmoAusAemet(16) === 3 && proxyWmoAusAemet(23) === 63 && proxyWmoAusAemet(26) === 65
        && proxyWmoAusAemet(43) === 61 && proxyWmoAusAemet(52) === 95 && proxyWmoAusAemet(63) === 75
        && proxyWmoAusAemet(71) === 71 && proxyWmoAusAemet(81) === 45);
    $aemetListe = proxyAnbieter();
    $pruefe('AEMET: in der Anbieter-Registry, Key als Query-Parameter',
        isset($aemetListe['aemet'])
        && ($aemetListe['aemet']['keyImQuery'] ?? false) === true
        && ($aemetListe['aemet']['key'] ?? '') === 'api_key'
        && ($aemetListe['aemet']['normalisieren'] ?? '') === 'proxyNormalisiereAemet'
        && ($aemetListe['smhi']['normalisieren'] ?? '') === 'proxyNormalisiereSmhi'
        && ($aemetListe['fmi']['normalisieren'] ?? '') === 'proxyNormalisiereFmi');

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
$key = '';
if ($anbieter['key'] !== null) {
    $zugang = proxyZugang();
    $key = $zugang[$kennung]['apikey'] ?? '';
    if (!is_string($key) || $key === '') {
        proxyFehler(503, 'nicht-konfiguriert', 'Fuer ' . $anbieter['name'] . ' fehlt der API-Key (geschuetzt/wetter-zugang.local.php).');
    }
    if (($anbieter['keyImQuery'] ?? false) === true) {
        $key = rawurlencode($key);
    } else {
        $header[] = $anbieter['key'] . ': ' . $key;
    }
}

$url = ($anbieter['url'])($latText, $lonText, $tage, $key);
if (($anbieter['keyImQuery'] ?? false) === true && $key !== '') {
    $url .= (str_contains($url, '?') ? '&' : '?') . $anbieter['key'] . '=' . $key;
}
$antwort = proxyHole($url, $header);

$ergebnis = ($anbieter['normalisieren'])($antwort, $tage);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: public, max-age=' . PROXY_CACHE_SEK);
echo json_encode($ergebnis, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
