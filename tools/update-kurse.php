<?php
/**
 * Wechselkurse aktualisieren (Cron-Job).
 *
 * Holt die aktuellen EZB-Kurse (über frankfurter.dev, gratis, ohne API-Key)
 * und schreibt sie atomar nach kurse.json (Root; js/ darf nur *.js enthalten – siehe CI).
 * Bei Fehler bleibt die alte Datei stehen – der Rechner fällt auf Standardwerte zurück.
 *
 * Cron (Hosttech/Plesk) – stündlich zur vollen Stunde; WICHTIG: KEINE Umleitung (>> log)
 * im Plesk-Feld eintragen! Eine Umleitung in ein nicht existierendes Verzeichnis bricht
 * die Shell ab, bevor das Skript läuft (Job endet nach 1 Sekunde ohne Log). Das Skript
 * loggt selbst nach private/kurse.log (../private oder ./private), sobald stdout kein TTY ist.
 *
 *   0 * * * * /opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/update-kurse.php
 *
 * Manuell testen:  php tools/update-kurse.php --dry-run
 */

$dryRun = in_array('--dry-run', $argv ?? [], true);

// Cron-Modus (stdout kein TTY): selbst nach private/ loggen statt stdout
$logPfad = null;
if (!function_exists('posix_isatty') || !@posix_isatty(STDOUT)) {
    foreach ([__DIR__ . '/../private', __DIR__ . '/private'] as $d) {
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

out('Kurse aktualisiert (Stand ' . $payload['stand'] . ', abgerufen ' . $payload['abgerufen'] . '): '
    . implode(', ', array_map(fn($c) => "$c=" . $rates[$c], array_keys($rates))));
