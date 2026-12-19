#!/usr/bin/env php
<?php
/*
 * wetter-proxy-pflege.php – Version 2026-12-19.2
 *
 * Pflege und Diagnose für wetter-proxy.php. Das Skript prüft, ob die Dateien
 * am richtigen Ort liegen, ob die Key-Datei im erwarteten Format vorliegt und
 * richtig geschützt ist, ob die PHP-Umgebung passt, ob der Selbsttest des
 * Proxys läuft, ob die Anbieter erreichbar sind und ob der Stand auf dem
 * Server dem Stand im Repo entspricht.
 *
 * Aufruf (immer über die Kommandozeile, nie über den Browser):
 *   php tools/wetter-proxy-pflege.php                 Status: Pfade, Key-Format, Rechte, Umgebung
 *   php tools/wetter-proxy-pflege.php --pruefen       Status + Selbsttest des Proxys
 *   php tools/wetter-proxy-pflege.php --live          Anbieter direkt abfragen (braucht den Key)
 *   php tools/wetter-proxy-pflege.php --url=https://fotoweb.li    Stand auf dem Server vergleichen
 *   php tools/wetter-proxy-pflege.php --reparieren    Cache-Ordner, .htaccess, Rechte in Ordnung bringen
 *   php tools/wetter-proxy-pflege.php --cache-leeren  Gemeinde-Liste (AEMET) wegwerfen
 *   php tools/wetter-proxy-pflege.php --selbsttest    ohne Netz und ohne Key (CI)
 *
 * Das Skript gibt nie einen Key aus – nur «gesetzt» und die Anzahl Zeichen.
 * Es schreibt nichts ausserhalb von geschuetzt/ (und nur mit --reparieren).
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit(1);
}

const SKRIPT_VERSION = '2026-12-19.2';
const PROXY_DATEI = 'wetter-proxy.php';
const KEY_DATEI = 'wetter-zugang.local.php';
const CACHE_DATEI = 'aemet-gemeinden.json';

$zeilen = ['ok' => 0, 'warn' => 0, 'fehler' => 0];

function meldung(string $art, string $text): void
{
    global $zeilen;
    $zeichen = ['ok' => 'OK    ', 'warn' => 'WARN  ', 'fehler' => 'FEHLER'];
    echo $zeichen[$art] . ' ' . $text . "\n";
    $zeilen[$art]++;
}

function abschnitt(string $titel): void
{
    echo "\n" . $titel . "\n" . str_repeat('-', mb_strlen($titel)) . "\n";
}

/* Wurzelverzeichnis: das Skript liegt in tools/, der Proxy im Webroot.
   Wird das Skript einmal direkt neben den Proxy gelegt, greift der zweite Pfad. */
function wurzel(): string
{
    static $wurzel = null;
    if ($wurzel !== null) {
        return $wurzel;
    }
    foreach ([dirname(__DIR__), __DIR__] as $kandidat) {
        if (is_file($kandidat . '/' . PROXY_DATEI)) {
            $wurzel = $kandidat;
            return $wurzel;
        }
    }
    $wurzel = dirname(__DIR__);
    return $wurzel;
}

/** @return list<string> Beide vom Proxy unterstützten Ablageorte für die Key-Datei. */
function keyKandidaten(): array
{
    return [
        wurzel() . '/geschuetzt/' . KEY_DATEI,
        dirname(wurzel()) . '/private/' . KEY_DATEI,
    ];
}

function cacheOrdner(): string
{
    return wurzel() . '/geschuetzt/cache';
}

/** Version aus wetter-proxy.php lesen, ohne die Datei auszuführen. */
function proxyVersion(string $inhalt): string
{
    if (preg_match('/const\s+PROXY_VERSION\s*=\s*\'([^\']+)\'/', $inhalt, $treffer)) {
        return $treffer[1];
    }
    return '';
}

/** Soll-Version aus tools/pruef-dateien.php (dort steht die Soll-Liste). */
function sollVersion(): string
{
    $datei = __DIR__ . '/pruef-dateien.php';
    if (!is_file($datei)) {
        return '';
    }
    $inhalt = (string) file_get_contents($datei);
    if (preg_match('/\[\s*\'wetter-proxy\.php\'\s*,\s*\'PROXY_VERSION\'\s*,\s*\'([^\']+)\'\s*\]/', $inhalt, $treffer)) {
        return $treffer[1];
    }
    return '';
}

/** Cache-Version aus einer sw.js-Datei lesen. */
function swCacheVersion(string $inhalt): string
{
    if (preg_match('/var\s+CACHE\s*=\s*\'([^\']+)\'/', $inhalt, $treffer)) {
        return $treffer[1];
    }
    return '';
}

/**
 * Prüft den Text einer Key-Datei auf das erwartete Format.
 * Gibt eine Liste von Meldungen zurück: [art, text].
 *
 * @return list<array{0:string,1:string}>
 */
function keyFormatPruefen(string $inhalt): array
{
    $meldungen = [];
    if (!str_starts_with(ltrim($inhalt), '<?php')) {
        $meldungen[] = ['fehler', 'beginnt nicht mit <?php'];
    }
    if (str_contains($inhalt, '?>')) {
        $meldungen[] = ['warn', 'enthält «?>» (schliesst die PHP-Datei, nachfolgender Text würde ausgegeben)'];
    }
    if (!preg_match('/\breturn\b/', $inhalt)) {
        $meldungen[] = ['fehler', 'kein «return» – der Proxy bekommt kein Array'];
    }
    $anbieter = [];
    if (preg_match_all('/\'([a-z]+)\'\s*=>\s*\[/', $inhalt, $treffer)) {
        $anbieter = $treffer[1];
    }
    $anzahlKeys = preg_match_all('/\'apikey\'\s*=>\s*\'([^\']*)\'/', $inhalt, $werte);
    if ($anzahlKeys === 0) {
        $meldungen[] = ['fehler', 'kein «\'apikey\' => \'…\'» gefunden'];
    } else {
        foreach ($werte[1] as $index => $wert) {
            $name = $anbieter[$index] ?? ('Eintrag ' . ($index + 1));
            if ($wert === '') {
                $meldungen[] = ['fehler', $name . ': apikey ist leer'];
                continue;
            }
            if (preg_match('/\s/', $wert)) {
                $meldungen[] = ['warn', $name . ': apikey enthält Leerzeichen oder einen Zeilenumbruch'];
            }
            if (strlen($wert) < 16) {
                $meldungen[] = ['warn', $name . ': apikey ist nur ' . strlen($wert) . ' Zeichen lang'];
            }
            $meldungen[] = ['ok', $name . ': apikey gesetzt (' . strlen($wert) . ' Zeichen)'];
        }
    }
    return $meldungen;
}

function dateiRechte(string $datei): string
{
    $rechte = @fileperms($datei);
    return $rechte === false ? '?' : substr(sprintf('%o', $rechte), -4);
}

/* ---------------- Status ---------------- */

function status(): void
{
    abschnitt('Pfade');
    $proxy = wurzel() . '/' . PROXY_DATEI;
    if (is_file($proxy)) {
        meldung('ok', 'wetter-proxy.php: ' . realpath($proxy));
    } else {
        meldung('fehler', 'wetter-proxy.php fehlt in ' . wurzel());
        meldung('warn', 'Erwartet wird die Datei im Webroot (neben index.html), nicht in tools/.');
        return;
    }
    $gefunden = [];
    foreach (keyKandidaten() as $pfad) {
        if (is_file($pfad)) {
            $gefunden[] = $pfad;
        }
    }
    if ($gefunden === []) {
        meldung('warn', 'Key-Datei fehlt (im Repo normal – auf dem Server ist sie zwingend). Erwartet an einem dieser Orte:');
        foreach (keyKandidaten() as $pfad) {
            echo '        ' . $pfad . "\n";
        }
    } else {
        foreach ($gefunden as $pfad) {
            meldung('ok', 'Key-Datei: ' . realpath($pfad) . ' (' . dateiRechte($pfad) . ')');
        }
        if (count($gefunden) > 1) {
            meldung('warn', 'Zwei Key-Dateien vorhanden – der Proxy nimmt die erste (geschuetzt/).');
        }
    }
    $ordner = dirname(keyKandidaten()[0]);
    if (is_dir($ordner)) {
        $htaccess = $ordner . '/.htaccess';
        if (is_file($htaccess)) {
            meldung('ok', 'Schutz: geschuetzt/.htaccess vorhanden (' . dateiRechte($htaccess) . ')');
        } else {
            meldung('fehler', 'geschuetzt/.htaccess fehlt – die Key-Datei wäre über HTTP abrufbar. «--reparieren» legt sie an.');
        }
        meldung(is_writable($ordner) ? 'ok' : 'warn', 'geschuetzt/ ist ' . (is_writable($ordner) ? 'beschreibbar' : 'nicht beschreibbar') . ' (' . dateiRechte($ordner) . ')');
    }
    if (is_dir(cacheOrdner())) {
        meldung(is_writable(cacheOrdner()) ? 'ok' : 'warn', 'Cache-Ordner: geschuetzt/cache (' . dateiRechte(cacheOrdner()) . ')');
    } else {
        meldung('warn', 'Cache-Ordner geschuetzt/cache fehlt – die AEMET-Gemeindeliste würde bei jeder Anfrage neu geholt. «--reparieren» legt ihn an.');
    }
    $cacheDatei = cacheOrdner() . '/' . CACHE_DATEI;
    if (is_file($cacheDatei)) {
        $alter = time() - (int) filemtime($cacheDatei);
        meldung('ok', 'Gemeindeliste im Cache: ' . round($alter / 3600, 1) . ' h alt (' . number_format((int) filesize($cacheDatei), 0, '.', '') . ' Bytes)');
        if ($alter > 7 * 86400) {
            meldung('warn', 'Gemeindeliste älter als eine Woche – wird bei der nächsten Anfrage neu geholt.');
        }
    } else {
        meldung('ok', 'Gemeindeliste noch nicht im Cache (wird beim ersten AEMET-Aufruf geholt).');
    }

    abschnitt('Key-Datei');
    if ($gefunden !== []) {
        $inhalt = (string) file_get_contents($gefunden[0]);
        foreach (keyFormatPruefen($inhalt) as [$art, $text]) {
            meldung($art, $text);
        }
        $rechte = octdec(dateiRechte($gefunden[0]));
        if (($rechte & 0004) !== 0 || ($rechte & 0002) !== 0) {
            meldung('warn', 'Key-Datei ist für andere lesbar oder schreibbar – «--reparieren» setzt 0600.');
        }
    }

    abschnitt('Versionen');
    $proxyInhalt = (string) file_get_contents($proxy);
    $version = proxyVersion($proxyInhalt);
    $soll = sollVersion();
    if ($version === '') {
        meldung('fehler', 'PROXY_VERSION nicht gefunden');
    } else {
        meldung('ok', 'wetter-proxy.php: ' . $version);
    }
    if ($soll === '') {
        meldung('warn', 'Soll-Eintrag in tools/pruef-dateien.php nicht gefunden');
    } elseif ($soll === $version) {
        meldung('ok', 'Soll-Eintrag in tools/pruef-dateien.php stimmt überein');
    } else {
        meldung('fehler', 'Soll-Eintrag ' . $soll . ' ≠ Datei ' . $version . ' – tools/pruef-dateien.php nachziehen');
    }
    /* Nur das schliessende ?> am Dateiende ist schaedlich (es wuerde
       nachfolgenden Text ausgeben). Ein «?>» mitten im Code – etwa im
       XML-Beispiel des Selbsttests – ist harmlos. */
    if (preg_match('/\?>\s*$/', $proxyInhalt)) {
        meldung('fehler', 'wetter-proxy.php endet mit «?>» – das schliessende Tag gehört weg');
    } else {
        meldung('ok', 'wetter-proxy.php endet ohne schliessendes «?>»');
    }

    abschnitt('Veraltete Funktionen');
    /* Diese Funktionen schreiben ab einer bestimmten PHP-Version eine
       Deprecated-Warnung – bei einer Web-Antwort landet sie im JSON und der
       Browser kann es nicht mehr lesen (auf fotoweb.li passiert: PHP 8.5). */
    $veraltet = [
        'curl_close' => 'PHP 8.5',
        'utf8_encode' => 'PHP 8.2',
        'utf8_decode' => 'PHP 8.2',
        'strftime' => 'PHP 8.1',
        'each' => 'PHP 8.0',
        'create_function' => 'PHP 8.0',
        'money_format' => 'PHP 8.0',
    ];
    $gefunden = [];
    foreach ($veraltet as $funktion => $ab) {
        // nur echte Aufrufe am Zeilenanfang, nicht Erwähnungen in Kommentaren
        if (preg_match('/^\s*\\?' . preg_quote($funktion, '/') . '\s*\(/m', $proxyInhalt)) {
            $gefunden[] = $funktion . ' (ab ' . $ab . ' veraltet)';
        }
    }
    if ($gefunden === []) {
        meldung('ok', 'keine veralteten Funktionsaufrufe in wetter-proxy.php');
    } else {
        foreach ($gefunden as $eintrag) {
            meldung('warn', $eintrag . ' – die Warnung landet sonst in der JSON-Antwort');
        }
    }

    abschnitt('Umgebung');
    meldung(version_compare(PHP_VERSION, '8.0.0', '>=') ? 'ok' : 'fehler',
        'PHP ' . PHP_VERSION . (version_compare(PHP_VERSION, '8.0.0', '>=') ? '' : ' – der Proxy braucht PHP 8.0 oder neuer'));
    meldung(function_exists('curl_init') ? 'ok' : 'warn',
        function_exists('curl_init') ? 'curl-Erweiterung vorhanden' : 'curl fehlt – es greift der langsamere file_get_contents-Weg');
    meldung((bool) ini_get('allow_url_fopen') ? 'ok' : 'warn',
        (bool) ini_get('allow_url_fopen') ? 'allow_url_fopen ist an' : 'allow_url_fopen ist aus (nur mit curl erreichbar)');
    meldung(function_exists('mb_convert_encoding') ? 'ok' : 'warn',
        function_exists('mb_convert_encoding') ? 'mbstring vorhanden (AEMET-Daten in ISO-8859-1)' : 'mbstring fehlt – AEMET-Texte werden über iconv gewandelt');
    $temp = sys_get_temp_dir();
    meldung(is_writable($temp) ? 'ok' : 'warn',
        is_writable($temp) ? 'temporäre Ablage beschreibbar (' . $temp . ')' : 'temporäre Ablage nicht beschreibbar (' . $temp . ') – der Cache fällt auf geschuetzt/cache zurück');
}

/* ---------------- Selbsttest des Proxys ---------------- */

function proxySelbsttest(): void
{
    abschnitt('Selbsttest des Proxys');
    $proxy = wurzel() . '/' . PROXY_DATEI;
    if (!is_file($proxy)) {
        meldung('fehler', 'ohne wetter-proxy.php kein Selbsttest');
        return;
    }
    if (!function_exists('exec')) {
        meldung('warn', 'exec ist gesperrt – bitte «php wetter-proxy.php --selbsttest» von Hand laufen lassen');
        return;
    }
    $zeilenAusgabe = [];
    $code = 1;
    exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($proxy) . ' --selbsttest 2>&1', $zeilenAusgabe, $code);
    $pass = 0;
    $fail = 0;
    foreach ($zeilenAusgabe as $zeile) {
        if (str_starts_with($zeile, 'PASS')) {
            $pass++;
        } elseif (str_starts_with($zeile, 'FAIL')) {
            $fail++;
            echo '        ' . $zeile . "\n";
        }
    }
    meldung($code === 0 && $fail === 0 ? 'ok' : 'fehler', 'Selbsttest: ' . $pass . ' bestanden, ' . $fail . ' fehlgeschlagen');
}

/* ---------------- Live: Anbieter direkt ---------------- */

/** @return array{0:int,1:string} Status und Rumpf einer GET-Anfrage. */
function hole(string $url, int $sekunden = 15): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => $sekunden,
            CURLOPT_TIMEOUT => $sekunden,
            CURLOPT_USERAGENT => 'notfallblatt-motorsaege/wetter-proxy-pflege ' . SKRIPT_VERSION,
        ]);
        $rumpf = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        /* kein curl_close(): ab PHP 8.5 veraltet, seit 8.0 wirkungslos */
        return [$status, is_string($rumpf) ? $rumpf : ''];
    }
    $kontext = stream_context_create(['http' => [
        'timeout' => $sekunden,
        'header' => 'User-Agent: notfallblatt-motorsaege/wetter-proxy-pflege ' . SKRIPT_VERSION,
        'ignore_errors' => true,
    ]]);
    $rumpf = @file_get_contents($url, false, $kontext);
    $status = 0;
    foreach ($http_response_header ?? [] as $kopf) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $kopf, $treffer)) {
            $status = (int) $treffer[1];
        }
    }
    return [$status, is_string($rumpf) ? $rumpf : ''];
}

function keyFuer(string $anbieter): string
{
    foreach (keyKandidaten() as $pfad) {
        if (!is_file($pfad)) {
            continue;
        }
        $inhalt = (string) file_get_contents($pfad);
        if (preg_match('/\'' . preg_quote($anbieter, '/') . '\'\s*=>\s*\[[^\]]*\'apikey\'\s*=>\s*\'([^\']*)\'/s', $inhalt, $treffer)) {
            return $treffer[1];
        }
    }
    return '';
}

function live(): void
{
    abschnitt('Anbieter direkt (ohne eigenen Server)');
    $proben = [
        'smhi' => 'https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/18.07/lat/59.33/data.json',
        'fmi' => 'https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature'
            . '&storedquery_id=fmi::forecast::hirlam::surface::point::simple&latlon=60.17,24.94'
            . '&parameters=temperature',
        'aemet' => 'https://opendata.aemet.es/opendata/api/prediccion/especifica/municipio/diaria/28079',
    ];
    foreach ($proben as $name => $url) {
        $key = keyFuer($name);
        if ($name !== 'smhi') {
            if ($key === '') {
                meldung('warn', $name . ': kein Key hinterlegt – übersprungen (die Seite nutzt dort Open-Meteo)');
                continue;
            }
            if ($name === 'fmi') {
                // FMI erwartet den Key als Header, AEMET als Query-Parameter.
                $ch = function_exists('curl_init') ? curl_init($url) : null;
                if ($ch === null) {
                    meldung('warn', 'fmi: ohne curl nicht prüfbar');
                    continue;
                }
                curl_setopt_array($ch, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_TIMEOUT => 15,
                    CURLOPT_HTTPHEADER => ['fmi-apikey: ' . $key],
                ]);
                $rumpf = (string) curl_exec($ch);
                $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                /* kein curl_close(): ab PHP 8.5 veraltet */
            } else {
                $url .= '?api_key=' . rawurlencode($key);
                [$status, $rumpf] = hole($url);
            }
        } else {
            [$status, $rumpf] = hole($url);
        }
        if ($status === 200 && trim($rumpf) !== '') {
            meldung('ok', $name . ': HTTP 200, ' . number_format(strlen($rumpf), 0, '.', '') . ' Bytes');
        } elseif ($status === 401 || $status === 403) {
            meldung('fehler', $name . ': HTTP ' . $status . ' – der Key wird abgelehnt (bei AEMET kann die Freischaltung bis zu einem Tag dauern)');
        } elseif ($status === 404) {
            meldung('fehler', $name . ': HTTP 404 – Endpunkt eingestellt oder Pfad geändert (SMHI hat die alte pmp3g-API am 31.03.2026 abgeschaltet, aktuell ist snow1g/version/1)');
        } else {
            meldung('fehler', $name . ': HTTP ' . $status . ' – Anbieter antwortet nicht wie erwartet');
        }
    }
}

/* ---------------- Deploy-Stand über HTTP ---------------- */

function deployCheck(string $basis): void
{
    $basis = rtrim($basis, '/');
    abschnitt('Stand auf dem Server (' . $basis . ')');
    [$statusProxy, $rumpfProxy] = hole($basis . '/wetter-proxy.php');
    if ($statusProxy === 404) {
        meldung('fehler', 'wetter-proxy.php ist auf dem Server nicht vorhanden – «git pull» fehlt');
    } else {
        meldung('ok', 'wetter-proxy.php ist erreichbar (HTTP ' . $statusProxy . ')');
        // Die Fehlerantwort enthält die Version des laufenden Proxys.
        [$statusFalsch, $rumpfFalsch] = hole($basis . '/wetter-proxy.php?anbieter=boese&lat=1&lon=1');
        $daten = json_decode($rumpfFalsch, true);
        $live = is_array($daten) && isset($daten['proxy']) ? (string) $daten['proxy'] : '';
        $lokal = proxyVersion((string) @file_get_contents(wurzel() . '/' . PROXY_DATEI));
        if ($live === '') {
            meldung('warn', 'Version des laufenden Proxys nicht erkennbar');
        } elseif ($lokal !== '' && $live === $lokal) {
            meldung('ok', 'Proxy-Version auf dem Server = lokal (' . $live . ')');
        } else {
            meldung('warn', 'Proxy-Version auf dem Server ' . $live . ' ≠ lokal ' . $lokal . ' – «git pull» nötig');
        }
    }
    [$statusJs] = hole($basis . '/js/wetter.js');
    meldung($statusJs === 200 ? 'ok' : 'fehler', 'js/wetter.js: HTTP ' . $statusJs . ($statusJs === 200 ? '' : ' – fehlt auf dem Server'));
    [$statusSw, $rumpfSw] = hole($basis . '/sw.js');
    if ($statusSw === 200) {
        $live = swCacheVersion($rumpfSw);
        $lokal = swCacheVersion((string) @file_get_contents(wurzel() . '/sw.js'));
        meldung($live === $lokal ? 'ok' : 'warn', 'sw.js-Cache: Server ' . $live . ', lokal ' . $lokal);
    } else {
        meldung('fehler', 'sw.js: HTTP ' . $statusSw);
    }
    [$statusSeite, $rumpfSeite] = hole($basis . '/ort-suche.html');
    if ($statusSeite === 200) {
        $hosts = ['api.brightsky.dev', 'dataset.api.hub.geosphere.at', 'api.weather.gc.ca', 'www.jma.go.jp', 'api.ipma.pt', 'openaccess.pf.api.met.ie'];
        $fehlt = [];
        foreach ($hosts as $host) {
            if (!str_contains($rumpfSeite, $host)) {
                $fehlt[] = $host;
            }
        }
        meldung($fehlt === [] ? 'ok' : 'warn', $fehlt === []
            ? 'CSP der Live-Seite erlaubt alle Wetter-Hosts'
            : 'CSP der Live-Seite kennt diese Hosts noch nicht: ' . implode(', ', $fehlt));
    } else {
        meldung('warn', 'ort-suche.html: HTTP ' . $statusSeite);
    }
}

/* ---------------- Reparieren und Cache ---------------- */

function reparieren(): void
{
    abschnitt('Reparieren');
    $ordner = dirname(keyKandidaten()[0]);
    if (!is_dir($ordner)) {
        meldung(@mkdir($ordner, 0750, true) || is_dir($ordner) ? 'ok' : 'fehler',
            is_dir($ordner) ? 'geschuetzt/ vorhanden' : 'geschuetzt/ konnte nicht angelegt werden');
    } else {
        meldung('ok', 'geschuetzt/ vorhanden');
    }
    if (is_dir($ordner)) {
        $htaccess = $ordner . '/.htaccess';
        if (is_file($htaccess)) {
            meldung('ok', 'geschuetzt/.htaccess vorhanden – unverändert gelassen');
        } else {
            $inhalt = "# Sperrt das Verzeichnis komplett (Key-Dateien, Berichte, Cache).\n"
                . "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n"
                . "<IfModule !mod_authz_core.c>\n    Order deny,allow\n    Deny from all\n</IfModule>\n";
            meldung(@file_put_contents($htaccess, $inhalt) !== false ? 'ok' : 'fehler',
                'geschuetzt/.htaccess ' . (is_file($htaccess) ? 'angelegt' : 'konnte nicht angelegt werden'));
        }
        $cache = cacheOrdner();
        if (!is_dir($cache)) {
            meldung(@mkdir($cache, 0770, true) || is_dir($cache) ? 'ok' : 'warn',
                is_dir($cache) ? 'geschuetzt/cache angelegt' : 'geschuetzt/cache konnte nicht angelegt werden');
        } else {
            meldung('ok', 'geschuetzt/cache vorhanden');
        }
    }
    foreach (keyKandidaten() as $pfad) {
        if (!is_file($pfad)) {
            continue;
        }
        $rechte = octdec(dateiRechte($pfad));
        if (($rechte & 0077) !== 0) {
            meldung(@chmod($pfad, 0600) ? 'ok' : 'warn', 'Key-Datei: Rechte auf 0600 gesetzt (' . $pfad . ')');
        } else {
            meldung('ok', 'Key-Datei: Rechte bereits ' . dateiRechte($pfad));
        }
        $bak = $pfad . '.bak';
        if (is_file($bak)) {
            meldung('warn', 'Neben der Key-Datei liegt ' . basename($bak) . ' – löschen, sonst liegt der Key doppelt herum');
        }
    }
    if (!is_dir(cacheOrdner())) {
        meldung('warn', 'ohne Cache-Ordner holt der Proxy die AEMET-Liste bei jeder Anfrage neu');
    }
}

function cacheLeeren(): void
{
    abschnitt('Cache');
    $datei = cacheOrdner() . '/' . CACHE_DATEI;
    if (!is_file($datei)) {
        meldung('ok', 'kein Cache vorhanden – nichts zu tun');
        return;
    }
    meldung(@unlink($datei) ? 'ok' : 'fehler', 'Gemeindeliste gelöscht (wird bei der nächsten AEMET-Anfrage neu geholt)');
}

/* ---------------- Selbsttest dieses Skripts (ohne Netz, für die CI) ---------------- */

function selbsttest(): void
{
    abschnitt('Selbsttest des Pflege-Skripts');
    $pruefe = static function (string $name, bool $ok, string $detail = ''): void {
        echo ($ok ? 'PASS  ' : 'FAIL  ') . $name . ($ok || $detail === '' ? '' : ' – ' . $detail) . "\n";
    };

    $pruefe('proxyVersion liest die Konstante', proxyVersion("<?php\nconst PROXY_VERSION = '2026-12-19.4';\n") === '2026-12-19.4');
    $pruefe('proxyVersion ohne Konstante = leer', proxyVersion('<?php echo 1;') === '');
    $pruefe('swCacheVersion liest CACHE', swCacheVersion("var CACHE = 'notfallblatt-v55';") === 'notfallblatt-v55');
    $pruefe('swCacheVersion ohne CACHE = leer', swCacheVersion('var x = 1;') === '');

    $gut = "<?php return ['aemet' => ['apikey' => 'abcdefghijklmnopqrstuvwxyz'], 'fmi' => ['apikey' => 'ABCDEFGHIJKLMNOP']];";
    $meldungen = keyFormatPruefen($gut);
    $arten = array_column($meldungen, 0);
    $pruefe('gute Key-Datei ohne Fehler', !in_array('fehler', $arten, true), json_encode($meldungen));
    $pruefe('gute Key-Datei meldet beide Anbieter', count(array_filter($arten, static fn ($a) => $a === 'ok')) === 2);

    $leer = "<?php return ['aemet' => ['apikey' => '']];";
    $pruefe('leerer Key = Fehler', in_array('fehler', array_column(keyFormatPruefen($leer), 0), true));

    $ohneReturn = "<?php ['aemet' => ['apikey' => 'abcdefghijklmnopqrstuvwxyz']];";
    $pruefe('fehlendes return = Fehler', in_array('fehler', array_column(keyFormatPruefen($ohneReturn), 0), true));

    $mitKlammer = "<?php return ['aemet' => ['apikey' => 'abcdefghijklmnopqrstuvwxyz']]; ?>";
    $pruefe('schliessendes ?> = Warnung', in_array('warn', array_column(keyFormatPruefen($mitKlammer), 0), true));

    $mitLeerzeichen = "<?php return ['aemet' => ['apikey' => 'abc def ghi jkl mno pqr']];";
    $pruefe('Leerzeichen im Key = Warnung', in_array('warn', array_column(keyFormatPruefen($mitLeerzeichen), 0), true));

    $pruefe('wurzel() findet den Webroot mit wetter-proxy.php',
        is_file(wurzel() . '/' . PROXY_DATEI), wurzel());
    $pruefe('keyKandidaten nennt beide Ablageorte', count(keyKandidaten()) === 2);
    $pruefe('sollVersion findet den Soll-Eintrag', sollVersion() !== '', sollVersion());
    $pruefe('Soll-Version = Proxy-Version',
        sollVersion() === proxyVersion((string) file_get_contents(wurzel() . '/' . PROXY_DATEI)),
        sollVersion() . ' / ' . proxyVersion((string) file_get_contents(wurzel() . '/' . PROXY_DATEI)));
}

/* ---------------- Hauptprogramm ---------------- */

$optionen = array_slice($argv, 1);
$lang = in_array('--help', $optionen, true) || in_array('-h', $optionen, true);

echo 'wetter-proxy-pflege.php Version ' . SKRIPT_VERSION . "\n";
echo 'PHP ' . PHP_VERSION . ' · Webroot: ' . wurzel() . "\n";

if ($lang) {
    echo "\nAufruf:\n"
        . "  php tools/wetter-proxy-pflege.php                 Status (Pfade, Key-Format, Rechte, Umgebung)\n"
        . "  php tools/wetter-proxy-pflege.php --pruefen       Status + Selbsttest des Proxys\n"
        . "  php tools/wetter-proxy-pflege.php --live          Anbieter direkt abfragen (mit Key)\n"
        . "  php tools/wetter-proxy-pflege.php --url=https://fotoweb.li    Server-Stand vergleichen\n"
        . "  php tools/wetter-proxy-pflege.php --reparieren    Cache, .htaccess, Rechte in Ordnung bringen\n"
        . "  php tools/wetter-proxy-pflege.php --cache-leeren  Gemeinde-Liste wegwerfen\n"
        . "  php tools/wetter-proxy-pflege.php --selbsttest    ohne Netz (CI)\n";
    exit(0);
}

if (in_array('--selbsttest', $optionen, true)) {
    selbsttest();
    exit(0);
}

status();

if (in_array('--pruefen', $optionen, true)) {
    proxySelbsttest();
}
if (in_array('--reparieren', $optionen, true)) {
    reparieren();
}
if (in_array('--cache-leeren', $optionen, true)) {
    cacheLeeren();
}
if (in_array('--live', $optionen, true)) {
    live();
}
foreach ($optionen as $option) {
    if (str_starts_with($option, '--url=')) {
        deployCheck(substr($option, 6));
    }
}

echo "\n" . $zeilen['ok'] . ' OK, ' . $zeilen['warn'] . ' Warnung(en), ' . $zeilen['fehler'] . " Fehler\n";
exit($zeilen['fehler'] === 0 ? 0 : 1);
