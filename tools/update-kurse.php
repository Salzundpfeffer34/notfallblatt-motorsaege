<?php

// Nur auf der Konsole: Cron-Werkzeug, schreibt kurse.json (kein DB-Zugriff).
// tools/.htaccess sperrt das Verzeichnis zusaetzlich auf Webserver-Ebene.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
/**
 * update-kurse.php – Version 2026-12-15.5
 * Wechselkurse aktualisieren (Cron-Job).
 *
 * Die Versionsnummer steht hier in der ersten Kommentarzeile, in der Konstante
 * SKRIPT_VERSION und in der ersten Logzeile jedes Laufs. tools/pruef-dateien.php
 * vergleicht Konstante und Kopfzeile - so faellt auf, wenn auf dem Server noch
 * eine alte Fassung liegt.
 * Holt die aktuellen EZB-Kurse (über frankfurter.dev, gratis, ohne API-Key)
 * und schreibt sie atomar nach kurse.json (Root; js/ darf nur *.js enthalten – siehe CI).
 * Bei Fehler bleibt die alte Datei stehen – der Rechner fällt auf Standardwerte zurück.
 *
 * Cron (Hosttech/Plesk) – stündlich zur vollen Stunde; WICHTIG: KEINE Umleitung (>> log)
 * im Plesk-Feld eintragen! Eine Umleitung in ein nicht existierendes Verzeichnis bricht
 * die Shell ab, bevor das Skript läuft (Job endet nach 1 Sekunde ohne Log). Das Skript
 * loggt selbst nach kurse.log (httpdocs/geschuetzt zuerst, sonst private neben httpdocs), sobald stdout kein TTY ist.
 *
 *   0 * * * * /opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/update-kurse.php
 *
 * Manuell testen:  php tools/update-kurse.php --dry-run
 */

// Versionsstempel: erste Logzeile jedes Laufs (und Konstante fuer pruef-dateien.php).
const SKRIPT_VERSION = '2026-12-15.5';

$dryRun = in_array('--dry-run', $argv ?? [], true);

// Cron-Modus (stdout kein TTY): selbst nach private/ loggen statt stdout
$logPfad = null;
if (!function_exists('posix_isatty') || !@posix_isatty(STDOUT)) {
    // Reihenfolge: httpdocs/geschuetzt zuerst - dieser Ordner ist per .htaccess
    // (und zusaetzlich per RedirectMatch in der Root-.htaccess) gesperrt und im
    // Dateimanager zu finden, ohne dass man httpdocs verlaesst. Danach das
    // Datenverzeichnis neben httpdocs. Ist keiner der beiden vorhanden, bleibt
    // es bei der Ausgabe ins Panel (kein Fehler).
    //
    // Frueher stand hier ../private - der Ordner IM Docroot, der seit
    // 15.12.2026 geschuetzt heisst. Ein Log ist nicht geheim (Kursdatum und
    // Zahlen), darum ist die gesperrte Reserve-Ebene der richtige Ort dafuer.
    foreach ([__DIR__ . '/../geschuetzt', __DIR__ . '/../../private'] as $d) {
        if (is_dir($d) && is_writable($d)) {
            $logPfad = $d . '/kurse.log';
            break;
        }
    }
}

function out(string $msg, bool $fehler = false): void
{
    global $logPfad;
    $zeile = date('c') . ' ' . $msg . "\n";
    if ($logPfad !== null) {
        @file_put_contents($logPfad, $zeile, FILE_APPEND | LOCK_EX);
    } elseif ($fehler) {
        fwrite(STDERR, $zeile);
    } else {
        echo $zeile;
    }
}

out('update-kurse.php Version ' . SKRIPT_VERSION);

$ziel = __DIR__ . '/../kurse.json';
$symbole = 'CHF,USD,GBP,PLN,CZK,DKK,SEK,NOK,JPY,ISK';
$url = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=' . $symbole;

$ctx = stream_context_create(['http' => ['timeout' => 10], 'ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
$antwort = @file_get_contents($url, false, $ctx);
if ($antwort === false) {
    out('Kurs-Update fehlgeschlagen: API nicht erreichbar', true);
    exit(1);
}

$data = json_decode($antwort, true);
if (!is_array($data) || empty($data['rates']) || !is_array($data['rates'])) {
    out('Kurs-Update fehlgeschlagen: ungültige API-Antwort', true);
    exit(1);
}

$rates = [];
foreach (explode(',', $symbole) as $code) {
    $v = filter_var($data['rates'][$code] ?? null, FILTER_VALIDATE_FLOAT);
    if ($v === false || $v === null || $v <= 0) {
        out("Kurs-Update fehlgeschlagen: Kurs für $code fehlt/ungültig", true);
        exit(1);
    }
    $rates[$code] = $v;
}

$payload = [
    'stand' => (string) ($data['date'] ?? date('Y-m-d')),
    'abgerufen' => date('Y-m-d H:i:s'), // wann der Cron-Job die Kurse geholt hat
    'quelle' => 'EZB via frankfurter.dev',
    'rates' => $rates,
];
$json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";

if ($dryRun) {
    out("Dry-Run, würde schreiben:\n$json");
    exit(0);
}

// Atomar schreiben: erst Temp-Datei, dann umbenennen
$tmp = $ziel . '.tmp';
if (@file_put_contents($tmp, $json, LOCK_EX) === false) {
    out("Kurs-Update fehlgeschlagen: Schreiben nach $tmp nicht möglich", true);
    exit(1);
}
if (!@rename($tmp, $ziel)) {
    @unlink($tmp);
    out("Kurs-Update fehlgeschlagen: Umbenennen nach $ziel nicht möglich", true);
    exit(1);
}
// Rechte ausdruecklich LESBAR setzen: laeuft der Cron als anderer Benutzer
// (z. B. root) und gilt eine umask von 077, entsteht eine Datei, die
// preisrechner.php nicht lesen kann. Der Rechner zeigt dann stillschweigend
// wieder seine Standardwerte (0.93), und im Browser ist kurse.json ein 404 -
// genau das war am 15.12.2026 der Fall. In der Datei steht nur der Tageskurs.
if (!@chmod($ziel, 0644)) {
    out("Hinweis: chmod 0644 auf $ziel nicht moeglich - Rechte mit ls -l pruefen", true);
}

out('Kurse aktualisiert (Stand ' . $payload['stand'] . ', abgerufen ' . $payload['abgerufen'] . '): '
    . implode(', ', array_map(fn($c) => "$c=" . $rates[$c], array_keys($rates))));
