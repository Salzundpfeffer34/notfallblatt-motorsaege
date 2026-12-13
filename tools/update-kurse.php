<?php
/**
 * Wechselkurse aktualisieren (Cron-Job).
 *
 * Holt die aktuellen EZB-Kurse (über frankfurter.dev, gratis, ohne API-Key)
 * und schreibt sie atomar nach kurse.json (Root; js/ darf nur *.js enthalten – siehe CI).
 * Bei Fehler bleibt die alte Datei stehen – der Rechner fällt auf Standardwerte zurück.
 *
 * Cron (Hosttech/Plesk), z. B. täglich 06:00:
 *   0 6 * * * /opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/update-kurse.php >> /var/www/vhosts/fotoweb.li/private/kurse.log 2>&1
 *
 * Manuell testen:  php tools/update-kurse.php --dry-run
 */

$dryRun = in_array('--dry-run', $argv ?? [], true);
$ziel = __DIR__ . '/../kurse.json';
$symbole = 'CHF,USD,GBP,PLN,CZK,DKK,SEK,NOK,JPY';
$url = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=' . $symbole;

$ctx = stream_context_create(['http' => ['timeout' => 10], 'ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
$antwort = @file_get_contents($url, false, $ctx);
if ($antwort === false) {
    fwrite(STDERR, date('c') . " Kurs-Update fehlgeschlagen: API nicht erreichbar\n");
    exit(1);
}

$data = json_decode($antwort, true);
if (!is_array($data) || empty($data['rates']) || !is_array($data['rates'])) {
    fwrite(STDERR, date('c') . " Kurs-Update fehlgeschlagen: ungültige API-Antwort\n");
    exit(1);
}

$rates = [];
foreach (explode(',', $symbole) as $code) {
    $v = filter_var($data['rates'][$code] ?? null, FILTER_VALIDATE_FLOAT);
    if ($v === false || $v === null || $v <= 0) {
        fwrite(STDERR, date('c') . " Kurs-Update fehlgeschlagen: Kurs für $code fehlt/ungültig\n");
        exit(1);
    }
    $rates[$code] = $v;
}

$payload = [
    'stand' => (string) ($data['date'] ?? date('Y-m-d')),
    'quelle' => 'EZB via frankfurter.dev',
    'rates' => $rates,
];
$json = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";

if ($dryRun) {
    echo "Dry-Run, würde schreiben:\n$json";
    exit(0);
}

// Atomar schreiben: erst Temp-Datei, dann umbenennen
$tmp = $ziel . '.tmp';
if (@file_put_contents($tmp, $json, LOCK_EX) === false) {
    fwrite(STDERR, date('c') . " Kurs-Update fehlgeschlagen: Schreiben nach $tmp nicht möglich\n");
    exit(1);
}
if (!@rename($tmp, $ziel)) {
    @unlink($tmp);
    fwrite(STDERR, date('c') . " Kurs-Update fehlgeschlagen: Umbenennen nach $ziel nicht möglich\n");
    exit(1);
}

echo date('c') . ' Kurse aktualisiert (Stand ' . $payload['stand'] . '): '
    . implode(', ', array_map(fn($c) => "$c=" . $rates[$c], array_keys($rates))) . "\n";
