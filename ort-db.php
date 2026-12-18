<?php
declare(strict_types=1);

/*
 * ort-db.php – Version 2026-12-17.5
 * Naechster Ort im Umkreis aus MySQL/MariaDB (Haversine).
 *
 * Die Versionsnummer steht hier in der ersten Kommentarzeile (sichtbar nach dem
 * Upload) und in der Konstante ORT_DB_VERSION. Im Browser pruefbar ueber
 * ort-db.php?version=1 -> {"version":"2026-12-15.8"} (ohne Datenbankzugriff).
 *
 * Aufruf (nur same-origin, von sonne-mond.html):
 *   ort-db.php?lat=47.3779&lon=8.5403&maxkm=60
 *   -> 200 JSON {"name":"Zuerich","lat":47.377,"lon":8.542,"cc":"CH","distKm":0.16,"dem":457}
 *      (dem = Meereshoehe in m; null wenn unbekannt / ältere Schemas ohne dem-Spalte)
 *   -> 404 JSON {"error":"..."} wenn kein Ort im Umkreis
 *   ort-db.php?q=zurich&lang=fr   -> Namenssuche (alt/alt2/alt3 = Alternativnamen; mit lang=
 *                                    zuerst in der Sprachspalte name_fr, indexiert)
 *   -> 200 JSON [{"name":"Zürich","lat":47.3769,"lon":8.5417,"cc":"CH","dem":429,"alt":"Zurich,Zurigo","tz":"Europe/Zurich","admin1":"ZH"}, ...]
 *      Hat der Ort keinen eigenen IATA-Code, kommt der naechste Flughafen als
 *      iataNear + iataNearKm (z. B. {"iataNear":"ZRH","iataNearKm":9.4}); ohne
 *      Flughafen im Umkreis fehlen beide Felder.
 *      (max. 10 Treffer; exakte/Präfix-Treffer zuerst; dem/alt/alt2/alt3 nur wenn die Spalten existieren;
 *       alt2 und alt3 (weitere Namensspalten, je max. 240 Zeichen) werden in der Antwort an alt angehaengt)
 *      Suchstrategie in drei Stufen (seit 2026-12-15.7):
 *        Stufe 1  Praefix auf norm und auf die Sprachspalte - Bereichsscan ueber idx_norm.
 *        Stufe 1b IATA-Code, indexiert (ZRH).
 *        Stufe 2  die OR-Abfrage ueber alt/alt2/alt3 - ein Vollscan ueber alle Zeilen und
 *                 deshalb NUR als Rueckfall, wenn Stufe 1 weniger als 10 Treffer hatte.
 *        Stufe 3  Tippfehler: an den ersten drei Zeichen ansetzen, Abstand (Levenshtein)
 *                 in PHP messen - erst wenn beide Stufen leer blieben.
 *      Gerankt wird in PHP (ortDbTrefferWert): exakter Name vor Praefix vor Wortanfang vor
 *      Teilstring, dazu Einwohnerzahl und - wenn &lat=&lon= mitkommt - die Naehe.
 *   ort-db.php?count=1  -> 200 JSON {"count":65076} (Kontrolle nach dem Import)
 *   ort-db.php?version=1 -> 200 JSON {"version":"2026-12-15.8"} (welche Fassung laeuft)
 *   ort-db.php?count=1&debug=1 -> Fehlermeldung nennt zusaetzlich den Pfad der gelesenen
 *                                    Zugangsdatei (diagnose; ohne debug=1 bleibt sie weg)
 *   -> 400/500 JSON {"error":"..."} bei falschen Parametern / DB-Fehler
 *
 * Zugangsdatei: db-lesen.local.php (Benutzer mit SELECT-Rechten). Der Name sagt die
 * Rolle: db-lesen = nur lesen (dieser Endpunkt), db-schreiben = schreiben (die
 * Werkzeuge in tools/). Beide stehen in .gitignore und werden bei Git-Deploys weder
 * ueberschrieben noch committet. Auf dem Server anlegen (Plesk/FTP/SSH):
 *   <?php
 *   define('DB_HOST', 'localhost');
 *   define('DB_NAME', 'DATENBANKNAME');
 *   define('DB_USER', 'DB_BENUTZER');
 *   define('DB_PASS', 'DB_PASSWORT');
 * Gesucht wird an drei Stellen, die erste vorhandene Datei gewinnt:
 *   <docroot>/db-lesen.local.php
 *   <docroot>/geschuetzt/db-lesen.local.php   (per .htaccess gesperrt, liegt aber im Git-Bereich)
 *   <docroot>/../private/db-lesen.local.php    (ausserhalb von httpdocs - ueberlebt jeden Deploy)
 * Die Werkzeuge in tools/ kennen dieselben drei Stellen, dort zuerst mit
 * db-schreiben.local.php (Schreib-User, INSERT/UPDATE/DELETE) und erst als
 * Rueckfall mit db-lesen.local.php. Die frueheren Namen import.local.php und
 * ort-db.local.php werden NICHT mehr gelesen - wer noch solche Dateien hat,
 * benennt sie um; genau diese Verwechslung hat einmal einen ganzen Tag gekostet.
 * Ohne PHP/MySQL (z. B. GitHub Pages) antwortet die Datei nicht – sonne-mond.html
 * faellt dann auf die lokale js/ort-db.js zurueck (Offline-Fallback).
 *
 * Haertung: prepared statements (PDO), Parameter-Validierung, nosniff/CSP/no-store,
 * JSON-Ausgabe mit UNESCAPED_UNICODE, keine Logs mit Koordinaten.
 */

$nfZugangDatei = '';
foreach ([__DIR__ . '/db-lesen.local.php', __DIR__ . '/geschuetzt/db-lesen.local.php', __DIR__ . '/../private/db-lesen.local.php'] as $nfZugang) {
    if (is_file($nfZugang)) {
        require $nfZugang;
        $nfZugangDatei = $nfZugang;
        break;
    }
}
unset($nfZugang);
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }
// Versionsstempel: steht in der ersten Kommentarzeile und wird bei ?version=1
// ausgegeben. Damit laesst sich nach dem Upload ohne Dateizugriff pruefen, ob
// wirklich die neue Fassung laeuft.
const ORT_DB_VERSION = '2026-12-17.5';
const DEFAULT_MAXKM = 60.0;
const MAX_MAXKM = 500.0;

function ortDbHeaders(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'");
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex');
}

function ortDbOut(int $code, array $payload): void
{
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function ortDbFail(int $code, string $msg): void
{
    ortDbOut($code, ['error' => $msg]);
}

/*
 * Ratenbegrenzung: 120 Anfragen pro IP und Minute. Die Abfrage mit den
 * OR-Ketten ueber 5,75 Mio. Zeilen ist teuer; ohne Bremse kann ein einzelner
 * Client den Datenbankserver auslasten oder die Tabelle seitenweise abschoepfen.
 * Gespeichert wird nur sha256(IP) mit Zeitstempel im Temp-Verzeichnis, keine
 * IP-Adresse und kein Verlauf.
 */
function ortDbThrottle(): void
{
    $ip = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
    if ($ip === '') {
        return;
    }
    $datei = sys_get_temp_dir() . '/ort-db-rl-' . hash('sha256', 'ort-db|' . $ip);
    $jetzt = time();
    $fenster = 60;
    $max = 120;
    $stand = ['t' => $jetzt, 'n' => 0];
    if (is_file($datei)) {
        $roh = (string) @file_get_contents($datei);
        $j = json_decode($roh, true);
        if (is_array($j) && isset($j['t'], $j['n']) && $jetzt - (int) $j['t'] < $fenster) {
            $stand = ['t' => (int) $j['t'], 'n' => (int) $j['n']];
        }
    }
    $stand['n']++;
    @file_put_contents($datei, json_encode($stand), LOCK_EX);
    if ($stand['n'] > $max) {
        header('Retry-After: ' . ($fenster - ($jetzt - $stand['t'])));
        ortDbFail(429, 'Zu viele Anfragen - bitte kurz warten.');
    }
}

/** Zaehlerstand fuer ?count=1: 60 s aus dem Temp-Verzeichnis, spart die COUNT(*)-Abfrage. */
function ortDbCountCache(): ?int
{
    $datei = sys_get_temp_dir() . '/ort-db-count.json';
    if (!is_file($datei)) {
        return null;
    }
    $j = json_decode((string) @file_get_contents($datei), true);
    if (!is_array($j) || !isset($j['t'], $j['n']) || time() - (int) $j['t'] > 60) {
        return null;
    }
    return (int) $j['n'];
}

function ortDbCountMerken(int $n): void
{
    @file_put_contents(sys_get_temp_dir() . '/ort-db-count.json', json_encode(['t' => time(), 'n' => $n]), LOCK_EX);
}

function geohashOf(float $lat, float $lon, int $prec): string
{
    $base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
    $li = [-90.0, 90.0];
    $lo = [-180.0, 180.0];
    $h = '';
    $bits = 0;
    $bit = 0;
    $even = true;
    while (strlen($h) < $prec) {
        if ($even) {
            $mid = ($lo[0] + $lo[1]) / 2;
            if ($lon >= $mid) { $bits = ($bits << 1) | 1; $lo[0] = $mid; } else { $bits <<= 1; $lo[1] = $mid; }
        } else {
            $mid = ($li[0] + $li[1]) / 2;
            if ($lat >= $mid) { $bits = ($bits << 1) | 1; $li[0] = $mid; } else { $bits <<= 1; $li[1] = $mid; }
        }
        $even = !$even;
        if ($bit === 4) { $h .= $base32[$bits]; $bits = 0; $bit = 0; } else { $bit++; }
    }
    return $h;
}

function normQuery(string $q): string
{
    $s = function_exists('iconv') ? @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $q) : $q;
    if ($s === false) { $s = $q; }
    $s = strtolower($s);
    $s = preg_replace('/[^a-z0-9 ]+/', ' ', $s);
    return trim(preg_replace('/\s+/', ' ', $s));
}

/*
 * Bewertet einen Treffer fuer die Rangliste der Namenssuche (ort-db.php?q=).
 * Hoeher ist besser. Reihenfolge: exakter Name (1000) > IATA-Code (900) >
 * exakter Sprachtreffer (880) > Praefix (800) > Wortanfang (700) >
 * Teilstring im Namen (600) > Teilstring in den Alternativnamen (500) >
 * Tippfehler (450, minus 25 je Zeichen Abstand).
 *
 * Dazu zwei Zugaben, die die frueheren Sortierungen im SQL nachbilden, aber
 * getrennt von der Trefferart: hoechstens 120 Punkte nach Einwohnerzahl
 * (logarithmisch, damit eine Metropole nicht alle Nachbardorfer verdraengt) und
 * 100 Punkte, wenn der Ort hoechstens 25 km von der mitgegebenen Koordinate
 * entfernt liegt. Damit kommt bei "zurich" die Stadt in der Schweiz vor
 * Zurich, Kansas - und bei "springfield" die naechste der vielen Staedte.
 */
function ortDbTrefferWert(array $r, string $q, string $nq, ?float $latW, ?float $lonW): int
{
    $wert = 0;
    $nameN = normQuery((string) ($r['name'] ?? ''));
    if ($nq === '') {
        $wert = 0;
    } elseif ($nameN === $nq) {
        $wert = 1000;
    } elseif (strncmp($nameN, $nq, strlen($nq)) === 0) {
        $wert = 800;
    } elseif (strpos(' ' . $nameN, ' ' . $nq) !== false) {
        $wert = 700;
    } elseif (strpos($nameN, $nq) !== false) {
        $wert = 600;
    }
    if (isset($r['iata']) && $r['iata'] !== null && $r['iata'] !== ''
        && strtoupper((string) $r['iata']) === strtoupper($q)) {
        $wert = max($wert, 900);
    }
    if ($nq !== '' && isset($r['nameLang']) && $r['nameLang'] !== null
        && normQuery((string) $r['nameLang']) === $nq) {
        $wert = max($wert, 880);
    }
    if ($wert < 500 && $nq !== '') {
        $alle = mb_strtolower((string) ($r['alt'] ?? '') . ',' . (string) ($r['alt2'] ?? '') . ',' . (string) ($r['alt3'] ?? ''));
        if (strpos($alle, $nq) !== false) {
            // Steht der Begriff als eigener Name in der Liste (",zirik,.."), ist das ein
            // starkes Signal - staerker als ein Praefix eines fremden Ortes. Live gesehen:
            // "zirik" lieferte Zirikan/Zirike Bulake/Zirikla vor Zuerich, obwohl "Zirik"
            // ein echter Alternativname von Zuerich ist.
            $wert = (strpos(',' . $alle . ',', ',' . $nq . ',') !== false) ? 860 : 500;
        }
    }
    if ($wert === 0 && $nq !== '') {
        // substr: levenshtein() wirft ab 256 Zeichen einen Fehler - Ortsnamen sind
        // kurz, aber die Absicherung kostet nichts.
        $abstand = levenshtein(substr($nq, 0, 255), substr($nameN, 0, 255));
        if ($abstand <= 2) { $wert = 450 - $abstand * 25; }
    }
    $pop = isset($r['pop']) && $r['pop'] !== null ? (int) $r['pop'] : 0;
    if ($pop > 0) {
        $wert += min(120, (int) round(log10($pop + 1) * 25));
    }
    if ($latW !== null && $lonW !== null && isset($r['lat'], $r['lon'])) {
        $la = (float) $r['lat'];
        $lo = (float) $r['lon'];
        $cos = cos(deg2rad($latW)) * cos(deg2rad($la)) * cos(deg2rad($lonW) - deg2rad($lo))
            + sin(deg2rad($latW)) * sin(deg2rad($la));
        $d = 6371.0 * acos(max(-1.0, min(1.0, $cos)));
        if ($d <= 25.0) { $wert += 100; } elseif ($d <= 100.0) { $wert += 40; }
    }
    return $wert;
}

function ortDbColumns(PDO $pdo): array
{
    try {
        $cols = $pdo->query("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte'")->fetchAll(PDO::FETCH_COLUMN);
        return array_flip($cols ?: []);
    } catch (Throwable $e) {
        return [];
    }
}

/* Naechster Flughafen mit IATA-Code zu einer Koordinate (Spalte iata, Index idx_iata).
   Rueckgabe ['iata' => 'ZRH', 'km' => 9.4] oder null, wenn keiner in maxKm liegt.
   Gedacht fuer Orte ohne eigenen Code (IATA-Zeile der Detailansicht). */
function ortDbIataNear(PDO $pdo, float $lat, float $lon, float $maxKm = 150.0): ?array
{
    static $stmt = null, $ok = null;
    if ($ok === null) {
        $ok = false;
        try {
            $stmt = $pdo->prepare("SELECT iata, 6371.0 * ACOS(LEAST(1.0,
                COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon))
                + SIN(RADIANS(?)) * SIN(RADIANS(lat)))) AS distKm
                FROM orte
                WHERE iata IS NOT NULL AND iata <> '' AND lat BETWEEN ? AND ?
                ORDER BY distKm ASC LIMIT 1");
            $ok = true;
        } catch (Throwable $e) {
            $ok = false;
            $stmt = null;
        }
    }
    if (!$ok || $stmt === null) { return null; }
    try {
        $dLat = $maxKm / 111.0;
        $stmt->execute([$lat, $lon, $lat, $lat - $dLat, $lat + $dLat]);
        $p = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$p || (string) $p['iata'] === '' || (float) $p['distKm'] > $maxKm) { return null; }
        return ['iata' => strtoupper((string) $p['iata']), 'km' => round((float) $p['distKm'], 1)];
    } catch (Throwable $e) {
        return null;
    }
}

/* Naechste PLZ zu einer Koordinate im selben Land (Tabelle plz aus tools/import-postal.php).
   Ohne Tabelle (z. B. GitHub Pages / frisches Schema) oder weiter als 60 km entfernt: null. */
function ortDbPlzNear(PDO $pdo, float $lat, float $lon, string $cc): ?string
{
    static $stmt = null, $ok = null;
    if ($ok === null) {
        $ok = false;
        try {
            $ok = ((int) $pdo->query("SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'plz'")->fetchColumn()) > 0;
            if ($ok) {
                // Bounding-Box-Praefpog (Index idx_cc_latlon auf (cc, lat, lon)) statt Vollscans:
                // ohne Index scannt jede Suche die ganze plz-Tabelle (~1,1 Mio+ Zeilen) -
                // 10 Treffer x Vollscann = 10-20 s Ladezeit. Box: 60 km im Umkreis.
                $stmt = $pdo->prepare('SELECT plz, 6371.0 * ACOS(LEAST(1.0,
                    COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon))
                    + SIN(RADIANS(?)) * SIN(RADIANS(lat)))) AS distKm
                    FROM plz
                    WHERE cc = ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
                    ORDER BY distKm ASC LIMIT 1');
            }
        } catch (Throwable $e) {
            $ok = false;
            $stmt = null;
        }
    }
    if (!$ok || $stmt === null) { return null; }
    try {
        $dLat = 0.6;
        $dLon = 0.6 / max(0.01, cos(deg2rad($lat)));
        $stmt->execute([$lat, $lon, $lat, $cc, $lat - $dLat, $lat + $dLat, $lon - $dLon, $lon + $dLon]);
        $p = $stmt->fetch(PDO::FETCH_ASSOC);
        return ($p && (float) $p['distKm'] <= 60.0) ? (string) $p['plz'] : null;
    } catch (Throwable $e) {
        return null;
    }
}

function ortDbConnect(): PDO
{
    $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
    $pdo = new PDO($dsn, DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 5,
    ]);
    return $pdo;
}

/**
 * Kurze Ursache einer fehlgeschlagenen Verbindung, ohne Zugangsdaten zu verraten.
 * Ohne diese Unterscheidung steht im Browser nur "nicht erreichbar", und man
 * sucht an der falschen Stelle: fehlende Datei, falsches Passwort und falscher
 * Datenbankname sehen dort alle gleich aus.
 */
function ortDbGrund(Throwable $e, string $zugangDatei): string
{
    $grund = ortDbGrundText($e, $zugangDatei);
    // Diagnose: ?debug=1 haengt den Pfad der gelesenen Zugangsdatei an (kein
    // Geheimnis, aber ohne den Schalter unnoetig). Zusaetzlich Benutzer und
    // Passwortlaenge - die aber NUR, wenn die Datei selbst define('ORT_DB_DEBUG',
    // true) setzt. So verraet der oeffentliche Aufruf nie mehr als den Pfad.
    // Frueher haengte auch ?debug=1 den Pfad an. Das verriet einem Fremden den
    // absoluten Serverpfad der Zugangsdatei. Jetzt nur noch, wenn die Datei
    // selbst define('ORT_DB_DEBUG', true) setzt - der oeffentliche Aufruf nennt
    // nur die Ursache, nie den Pfad.
    $debugVoll = defined('ORT_DB_DEBUG') && ORT_DB_DEBUG;
    if ($debugVoll) {
        $grund .= ' [Datei: ' . ($zugangDatei === '' ? '(keine)' : $zugangDatei);
        if ($debugVoll) {
            $grund .= ', Benutzer: ' . DB_USER . ', Passwortlaenge: ' . strlen(DB_PASS);
        }
        $grund .= ']';
    }
    return $grund;
}

function ortDbGrundText(Throwable $e, string $zugangDatei): string
{
    if ($zugangDatei === '') {
        return 'keine Zugangsdatei gefunden (gesucht: db-lesen.local.php in httpdocs/, in httpdocs/geschuetzt/ und neben httpdocs)';
    }
    if (DB_USER === 'CHANGEME' || DB_PASS === 'CHANGEME') {
        return 'Zugangsdatei ' . basename($zugangDatei) . ' enthaelt noch DB_USER/DB_PASS = CHANGEME';
    }
    $m = $e->getMessage();
    // MySQL meldet zwei verschiedene Faelle mit "Access denied": 1045 = Passwort
    // falsch, 1044 = Passwort richtig, aber keine Rechte auf die Datenbank (nach dem
    // Umstellen auf "nur lesen" gut moeglich). Ohne die Unterscheidung sucht man
    // am falschen Ort - am Passwort, obwohl die Zuordnung fehlt.
    if (stripos($m, 'to database') !== false) {
        return 'Passwort stimmt, aber der Benutzer hat keine Rechte auf die Datenbank "' . DB_NAME
            . '" - in Plesk die Datenbank dem Benutzer zuordnen (Recht: nur lesen)';
    }
    if (stripos($m, 'Access denied') !== false) {
        return 'Zugang abgelehnt (Access denied 1045) - DB_USER/DB_PASS in ' . basename($zugangDatei) . ' stimmen nicht';
    }
    if (stripos($m, 'Unknown database') !== false) {
        return 'Datenbank "' . DB_NAME . '" existiert nicht - DB_NAME in ' . basename($zugangDatei) . ' pruefen';
    }
    if (stripos($m, 'refused') !== false || stripos($m, 'No such file') !== false) {
        return 'Server nicht erreichbar - DB_HOST in ' . basename($zugangDatei) . ' pruefen (meist localhost)';
    }
    return 'Verbindungsfehler - Zugangsdaten in ' . basename($zugangDatei) . ' pruefen';
}

// Self-Test (nur mit Token aus db-lesen.local.php: define('ORT_DB_SELFTEST_TOKEN','...')):
// ort-db.php?selftest=1&token=... -> JSON mit DB-Ping, Count, Beispiel-Abfragen (mit ms + EXPLAIN-Index-Check)
function ortDbSelfTest(PDO $pdo): void
{
    $tok = defined('ORT_DB_SELFTEST_TOKEN') ? ORT_DB_SELFTEST_TOKEN : '';
    if ($tok === '' || !isset($_GET['token']) || !hash_equals($tok, (string) $_GET['token'])) {
        ortDbFail(404, 'nicht gefunden');
    }
    $out = ['ok' => true, 'tests' => []];
    $t = function (string $name, callable $fn) use (&$out) {
        $t0 = microtime(true);
        try {
            $r = $fn();
            $out['tests'][$name] = ['ms' => round((microtime(true) - $t0) * 1000, 1), 'result' => $r];
        } catch (Throwable $e) {
            $out['ok'] = false;
            $out['tests'][$name] = ['ms' => round((microtime(true) - $t0) * 1000, 1), 'error' => $e->getMessage()];
        }
    };
    $t('ping', function () use ($pdo) { return $pdo->query('SELECT 1')->fetchColumn(); });
    $t('count', function () use ($pdo) { return (int) $pdo->query('SELECT COUNT(*) FROM orte')->fetchColumn(); });
    $t('q_zrh', function () use ($pdo) {
        $st = $pdo->prepare("SELECT name, iata FROM orte WHERE iata = ? LIMIT 1");
        $st->execute(['ZRH']);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    });
    $t('nearest', function () use ($pdo) {
        $st = $pdo->prepare('SELECT name, 6371.0 * ACOS(LEAST(1.0, COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon)) + SIN(RADIANS(?)) * SIN(RADIANS(lat)))) AS d FROM orte WHERE gh LIKE ? ORDER BY d LIMIT 1');
        $st->execute([47.3769, 8.5417, 47.3769, 'u0fj%']);
        return $st->fetch(PDO::FETCH_ASSOC) ?: null;
    });
    $t('index_check', function () use ($pdo) {
        $st = $pdo->prepare('EXPLAIN SELECT name FROM orte WHERE gh LIKE ? LIMIT 1');
        $st->execute(['u0fj%']);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return ['key' => $row['Key'] ?? null, 'possible_keys' => $row['possible_keys'] ?? null];
    });
    ortDbOut(200, $out);
}

ortDbHeaders();

// Versionsabfrage vor allem anderen: so sieht man nach dem Upload sofort, ob
// die neue Datei laeuft - ohne Dateimanager und ohne Datenbankverbindung.
if (isset($_GET['version'])) {
    ortDbOut(200, ['version' => ORT_DB_VERSION]);
}

// Bremse fuer alles Weitere (die Versionsabfrage bleibt frei, damit man nach dem
// Upload jederzeit pruefen kann).
ortDbThrottle();

if (isset($_GET['selftest'])) {
    try { ortDbSelfTest(ortDbConnect()); } catch (Throwable $e) { ortDbFail(500, 'Datenbank nicht erreichbar: ' . ortDbGrund($e, $nfZugangDatei)); }
}

// PLZ-Suche: ort-db.php?plz=8000[&cc=DE] -> [{plz,name,cc,lat,lon}, ...]
// (Tabelle plz, via tools/import-postal.php). Der Dump enthaelt alle Laender
// (~1,1 Mio Zeilen) und PLZ sind nicht weltweit eindeutig - «8000» und «1000» gibt
// es in mehreren Laendern. Deshalb: exakter Treffer zuerst, dann das Wunschland
// (Standard CH, per ?cc= aenderbar), dann kurze vor langen Codes, dann alphabetisch.
if (isset($_GET['plz'])) {
    $plz = preg_replace('/[^0-9A-Za-z -]/', '', (string) $_GET['plz']);
    if ($plz === '' || strlen($plz) > 12) { ortDbFail(400, 'Parameter plz ungueltig.'); }
    $plzVariants = array_values(array_unique([$plz, strtoupper(preg_replace('/\s+/', '', $plz))]));
    $landWunsch = strtoupper(substr(preg_replace('/[^A-Za-z]/', '', (string) ($_GET['cc'] ?? '')), 0, 2));
    $vorLand = $landWunsch !== '' ? $landWunsch : 'CH';
    try {
        $pdo = ortDbConnect();
        $like = implode(' OR ', array_fill(0, count($plzVariants), 'plz LIKE ? ESCAPE ?'));
        $sql = 'SELECT plz, cc, name, admin1, lat, lon FROM plz WHERE (' . $like . ')';
        $args = [];
        foreach ($plzVariants as $v) { $args[] = $v . '%'; $args[] = '!'; }
        if ($landWunsch !== '') {
            $sql .= ' AND cc = ?';
            $args[] = $landWunsch;
        }
        $in = implode(',', array_fill(0, count($plzVariants), '?'));
        $sql .= ' ORDER BY (plz IN (' . $in . ')) DESC, (cc = ?) DESC, CHAR_LENGTH(plz) ASC, plz ASC, name ASC LIMIT 20';
        foreach ($plzVariants as $v) { $args[] = $v; }
        $args[] = $vorLand;
        $st = $pdo->prepare($sql);
        $st->execute($args);
        ortDbOut(200, $st->fetchAll(PDO::FETCH_ASSOC));
    } catch (Throwable $e) {
        ortDbFail(404, 'Tabelle plz fehlt - tools/import-postal.php ausfuehren.');
    }
}

// Namenssuche: ort-db.php?q=begriff (sucht in name und – falls vorhanden – alt)
if (isset($_GET['q'])) {
    $q = trim((string) $_GET['q']);
    $q = preg_replace('/[\x00-\x1F\x7F]/u', '', $q) ?? '';
    if ($q === '' || mb_strlen($q) > 80) {
        ortDbFail(400, 'Parameter q fehlt oder ist ungueltig (1-80 Zeichen).');
    }
    try {
        $pdo = ortDbConnect();
    } catch (Throwable $e) {
        ortDbFail(500, 'Datenbank nicht erreichbar: ' . ortDbGrund($e, $nfZugangDatei));
    }
    $cols = ortDbColumns($pdo);
    $hasDem = isset($cols['dem']);
    $hasAlt = isset($cols['alt']);
    $hasAlt2 = isset($cols['alt2']);
    $hasAlt3 = isset($cols['alt3']);
    $hasNorm = isset($cols['norm']);
$hasPop = isset($cols['pop']);
$hasIata = isset($cols['iata']);
$iotaSel = $hasIata ? 'iata' : 'CAST(NULL AS CHAR(3))';
    /* Sprache aus ?lang=fr: die passende Sprachspalte (name_fr) wird indexiert
       als Praefix gesucht und vorne einsortiert. Fehlt die Spalte, bleibt alles
       wie bisher. */
    $sprachSpalte = '';
    $langWunsch = strtolower((string) ($_GET['lang'] ?? ''));
    if (preg_match('/^[a-z]{2}$/', $langWunsch) === 1 && isset($cols['name_' . $langWunsch])) {
        $sprachSpalte = 'name_' . $langWunsch;
    }
    $langSel = $sprachSpalte !== '' ? $sprachSpalte : 'CAST(NULL AS CHAR(120))';
    $demSel = $hasDem ? 'dem' : 'CAST(NULL AS SIGNED)';
    $altSel = $hasAlt ? 'alt' : "CAST('' AS CHAR(255))";
    $alt2Sel = $hasAlt2 ? 'alt2' : "CAST('' AS CHAR(255))";
    $alt3Sel = $hasAlt3 ? 'alt3' : "CAST('' AS CHAR(255))";
    $esc = function (string $s): string { return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $s); };

    /*
     * Suchstrategie seit 2026-12-15.8 - drei Stufen statt eines Vollscans:
     *
     *   Stufe 1 (billig)  Praefix auf norm und auf die Sprachspalte. Kann idx_norm
     *                     benutzen und ist damit ein Bereichsscan: Millisekunden.
     *   Stufe 1b          IATA-Code, wenn die Eingabe wie ein Code aussieht (ZRH).
     *   Stufe 2 (teuer)   die bisherige OR-Abfrage ueber alt/alt2/alt3 - ein Vollscan
     *                     ueber alle 5,75 Mio. Zeilen. Laeuft NUR, wenn Stufe 1 weniger
     *                     als 10 Treffer gebracht hat. Genau dafuer ist sie da: sie
     *                     findet "Zirik", "Zurigo" oder "ZRH", die nur in alt stehen.
     *   Stufe 3           Tippfehler, erst wenn beide Stufen leer blieben: an den ersten
     *                     drei Zeichen ansetzen (Bereichsscan) und den Abstand in PHP messen.
     *
     * Am Ende rankt ortDbTrefferWert() die gesammelten Treffer.
     */
    $nq = normQuery($q);
    $hasGeo = isset($cols['geonameid']);
    $hasTz = isset($cols['tz']);
    $hasAdmin1 = isset($cols['admin1']);
    $popSel = $hasPop ? 'pop' : 'CAST(NULL AS SIGNED)';
    $tzSel = $hasTz ? 'tz' : "CAST('' AS CHAR(40))";
    $admin1Sel = $hasAdmin1 ? 'admin1' : "CAST('' AS CHAR(20))";
    $felder = ($hasGeo ? 'geonameid, ' : '')
        . 'name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $popSel . ' AS pop, '
        . $altSel . ' AS alt, ' . $alt2Sel . ' AS alt2, ' . $alt3Sel . ' AS alt3, ' . $iotaSel . ' AS iata, '
        . $tzSel . ' AS tz, ' . $admin1Sel . ' AS admin1'
        . ($sprachSpalte !== '' ? ', ' . $sprachSpalte . ' AS nameLang' : '');
    $popSort = $hasPop ? 'pop DESC, ' : '';
    // Koordinate ist bei der Namenssuche optional - wer sie mitgibt, bekommt den
    // naechsten Ort zuerst ("springfield" in Massachusetts vor Springfield, Missouri).
    $latW = is_numeric($_GET['lat'] ?? null) ? (float) $_GET['lat'] : null;
    $lonW = is_numeric($_GET['lon'] ?? null) ? (float) $_GET['lon'] : null;

    // Treffer sammeln: nach geonameid entdoppelt, die fruehere Stufe gewinnt.
    // Rueckgabe: Anzahl der neu aufgenommenen Zeilen (fuer die IATA-Abkennung).
    $rows = [];
    $gesehen = [];
    $merken = function (array $treffer) use (&$rows, &$gesehen, $hasGeo): int {
        $neu = 0;
        foreach ($treffer as $r) {
            $k = ($hasGeo && isset($r['geonameid']) && $r['geonameid'] !== null)
                ? 'g' . (int) $r['geonameid']
                : 'n' . strtolower((string) $r['name']) . '|' . $r['lat'] . '|' . $r['lon'];
            if (isset($gesehen[$k])) {
                continue;
            }
            $gesehen[$k] = true;
            $rows[] = $r;
            $neu++;
        }
        return $neu;
    };
    // Stufe 1: Praefix auf norm/Sprachspalte. Scheitert sie (altes Schema ohne norm,
    // fehlender Index, Rechte), bleibt es still - dann macht Stufe 2 die Arbeit.
    $stufe1 = function (array $kandidaten) use ($pdo, $felder, $popSort, $esc, $sprachSpalte, $merken): void {
        foreach ($kandidaten as $kand) {
            $kand = trim($kand);
            if ($kand === '') {
                continue;
            }
            $sql1 = 'SELECT ' . $felder . '
                FROM orte
                WHERE norm LIKE ? ESCAPE ?' . ($sprachSpalte !== '' ? ' OR ' . $sprachSpalte . ' LIKE ? ESCAPE ?' : '') . '
                ORDER BY (norm = ?) DESC, ' . $popSort . 'name
                LIMIT 25';
            $p1 = [$esc($kand) . '%', '!'];
            if ($sprachSpalte !== '') {
                $p1[] = $esc($kand) . '%';
                $p1[] = '!';
            }
            // exakte Treffer zuerst: sonst verdraengen grosse Praefix-Nachbarn (Zuerich
            // mit seinen Stadtkreisen) die kleinen exakten Namen (Zurich/Kansas, pop 679)
            $p1[] = $kand;
            try {
                $st = $pdo->prepare($sql1);
                $st->execute($p1);
                $merken($st->fetchAll(PDO::FETCH_ASSOC));
            } catch (Throwable $e) {
                // absichtlich still: Stufe 2 faengt es auf
            }
        }
    };
    // Kandidaten: die Eingabe selbst, bei mehreren Woertern auch ohne das letzte
    // ("zurich schweiz" -> "zurich"), wie es die Ortssuche auf sonne-mond.html macht.
    $kandidaten = [$nq];
    $teile = explode(' ', $nq);
    if (count($teile) > 1) {
        $kandidaten[] = implode(' ', array_slice($teile, 0, -1));
    }
    if ($hasNorm && $nq !== '') {
        $stufe1($kandidaten);
    }
    // Stufe 1b: IATA-Code (ZRH) - eigener, indexierter Zugriff. Ein exakter
    // Code-Treffer beendet die Suche: dann braucht es keinen Vollscan mehr.
    $iataExakt = false;
    if ($hasIata) {
        try {
            $st = $pdo->prepare('SELECT ' . $felder . ' FROM orte WHERE iata = ? LIMIT 5');
            $st->execute([strtoupper($q)]);
            $iataExakt = $merken($st->fetchAll(PDO::FETCH_ASSOC)) > 0;
        } catch (Throwable $e) {
            // iata-Spalte fehlt in ganz alten Schemas - kein Fehler
        }
    }
    $rowsStufe1 = count($rows);

    // Stufe 2: Vollscan nur als Rueckfall - wenn Stufe 1 weniger als 10 Treffer hat
    // und kein IATA-Code exakt gepasst hat (sonst waere der Vollscan reine Arbeit).
    if ($rowsStufe1 < 10 && !$iataExakt) {
    if ($hasNorm) {
        // indexierte Praefix-Suche ueber norm (akzentfrei/klein), alt nur als Volltext-Ergaenzung
        $normLike = $esc($nq) . '%';
        $sql = 'SELECT ' . $felder . '
                FROM orte
                WHERE norm LIKE ? ESCAPE ?' . ($hasAlt ? ' OR alt LIKE ? ESCAPE ?' : '') . ($hasAlt2 ? ' OR alt2 LIKE ? ESCAPE ?' : '') . ($hasAlt3 ? ' OR alt3 LIKE ? ESCAPE ?' : '') . ($hasIata ? ' OR iata = ?' : '') . ($sprachSpalte !== '' ? ' OR ' . $sprachSpalte . ' LIKE ? ESCAPE ?' : '') . '
                ORDER BY '
                // COALESCE: ohne das ist (iata = ?) bei den meisten Zeilen NULL,
                // und NULL landet bei DESC am Ende - dann steht jeder Flughafen
                // vor der Stadt, nur weil er ueberhaupt einen IATA-Code hat.
                . ($hasIata ? "(COALESCE(iata, '') = ?) DESC, " : '')
                . ($sprachSpalte !== '' ? '(COALESCE(`' . $sprachSpalte . "`, '') = ?) DESC, " : '')
                . "(COALESCE(norm, '') = ?) DESC, "
                . ($hasPop ? 'pop DESC, ' : '')
                . "(COALESCE(name, '') = ?) DESC, name\n"
                . '                LIMIT 30';
        $params = [$normLike, '!'];
        if ($hasAlt) { $params[] = '%' . $esc($q) . '%'; $params[] = '!'; }
        if ($hasAlt2) { $params[] = '%' . $esc($q) . '%'; $params[] = '!'; }
        if ($hasAlt3) { $params[] = '%' . $esc($q) . '%'; $params[] = '!'; }
        if ($hasIata) { $params[] = strtoupper($q); }
        if ($sprachSpalte !== '') { $params[] = $esc($q) . '%'; $params[] = '!'; }
        if ($hasIata) { $params[] = strtoupper($q); }
        if ($sprachSpalte !== '') { $params[] = $q; }
        $params[] = $nq;
        $params[] = $q;
    } else {
        $like = '%' . $esc($q) . '%';
        $sql = 'SELECT ' . $felder . '
                FROM orte
                WHERE name LIKE ? ESCAPE ?' . ($hasAlt ? ' OR alt LIKE ? ESCAPE ?' : '') . ($hasAlt2 ? ' OR alt2 LIKE ? ESCAPE ?' : '') . ($hasAlt3 ? ' OR alt3 LIKE ? ESCAPE ?' : '') . ($hasIata ? ' OR iata = ?' : '') . ($sprachSpalte !== '' ? ' OR ' . $sprachSpalte . ' LIKE ? ESCAPE ?' : '') . '
                ORDER BY '
                . ($hasIata ? "(COALESCE(iata, '') = ?) DESC, " : '')
                . ($sprachSpalte !== '' ? '(COALESCE(`' . $sprachSpalte . "`, '') = ?) DESC, " : '')
                . "(COALESCE(name, '') = ?) DESC, (COALESCE(name, '') LIKE ?) DESC, "
                . ($hasPop ? 'pop DESC, ' : '')
                . "name\n"
                . '                LIMIT 30';
        $params = [$like, '!'];
        if ($hasAlt) { $params[] = $like; $params[] = '!'; }
        if ($hasAlt2) { $params[] = $like; $params[] = '!'; }
        if ($hasAlt3) { $params[] = $like; $params[] = '!'; }
        if ($hasIata) { $params[] = strtoupper($q); }
        if ($sprachSpalte !== '') { $params[] = $esc($q) . '%'; $params[] = '!'; }
        if ($hasIata) { $params[] = strtoupper($q); }
        if ($sprachSpalte !== '') { $params[] = $q; }
        $params[] = $q;
        $params[] = $q . '%';
    }
    try {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $merken($stmt->fetchAll(PDO::FETCH_ASSOC));
    } catch (Throwable $e) {
        ortDbFail(500, 'Abfrage fehlgeschlagen.');
    }
    } // Ende Stufe 2: der Vollscan laeuft nur, wenn Stufe 1 zu wenig Treffer hatte.

    // Stufe 3: Tippfehler. Erst wenn beide Stufen leer geblieben sind, an den ersten
    // drei Zeichen ansetzen und den Abstand in PHP messen (Levenshtein). Das bleibt ein
    // Bereichsscan ueber den Index und findet "Zuerich" fuer "Zuerihc".
    if ($hasNorm && count($rows) === 0 && mb_strlen($nq) >= 4) {
        try {
            $st = $pdo->prepare('SELECT ' . $felder . ' FROM orte WHERE norm LIKE ? ESCAPE ? ORDER BY '
                . $popSort . 'name LIMIT 200');
            $st->execute([$esc(mb_substr($nq, 0, 3)) . '%', '!']);
            $nahe = [];
            foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
                if (levenshtein(substr($nq, 0, 255), substr(normQuery((string) $r['name']), 0, 255)) <= 2) {
                    $nahe[] = $r;
                }
            }
            $merken($nahe);
        } catch (Throwable $e) {
            // Tippfehler-Toleranz ist eine Zugabe, kein Muss
        }
    }

    // Rangliste: die Stufen liefern verschiedene Trefferarten, darum in PHP bewerten.
    // Exakter Name vor Praefix vor Wortanfang vor Teilstring, danach Einwohner und Naehe.
    usort($rows, function (array $a, array $b) use ($q, $nq, $latW, $lonW): int {
        $wa = ortDbTrefferWert($a, $q, $nq, $latW, $lonW);
        $wb = ortDbTrefferWert($b, $q, $nq, $latW, $lonW);
        if ($wa !== $wb) {
            return $wb <=> $wa;
        }
        $pa = isset($a['pop']) ? (int) $a['pop'] : 0;
        $pb = isset($b['pop']) ? (int) $b['pop'] : 0;
        if ($pa !== $pb) {
            return $pb <=> $pa;
        }
        return strcmp((string) $a['name'], (string) $b['name']);
    });
    $rows = array_slice($rows, 0, 10);
    $out = [];
    foreach ($rows as $r) {
        $e = [
            'name' => (string) $r['name'],
            'lat' => (float) $r['lat'],
            'lon' => (float) $r['lon'],
            'cc' => (string) $r['cc'],
            'dem' => $r['dem'] === null ? null : (int) $r['dem'],
            'alt' => trim((string) ($r['alt'] ?? '') . ',' . (string) ($r['alt2'] ?? '') . ',' . (string) ($r['alt3'] ?? ''), ','),
            'nameLang' => isset($r['nameLang']) ? (string) $r['nameLang'] : null,
            'tz' => (string) ($r['tz'] ?? ''),
            'admin1' => (string) ($r['admin1'] ?? ''),
        ];
        $plz = ortDbPlzNear($pdo, (float) $r['lat'], (float) $r['lon'], (string) $r['cc']);
        if ($plz !== null) { $e['plz'] = $plz; }
        if (isset($r['iata']) && (string) $r['iata'] !== '') {
            $e['iata'] = (string) $r['iata'];
        } else {
            $iataNear = ortDbIataNear($pdo, (float) $r['lat'], (float) $r['lon']);
            if ($iataNear !== null) { $e['iataNear'] = $iataNear['iata']; $e['iataNearKm'] = $iataNear['km']; }
        }
        $out[] = $e;
    }
    ortDbOut(200, $out);
}

try {
    $pdo = ortDbConnect();
} catch (Throwable $e) {
    ortDbFail(500, 'Datenbank nicht erreichbar: ' . ortDbGrund($e, $nfZugangDatei));
}

// Import-Kontrolle: ort-db.php?count=1 (vor der lat/lon-Validierung, damit count=1 ohne Koordinaten klappt)
if (isset($_GET['count'])) {
    $ausCache = ortDbCountCache();
    if ($ausCache !== null) {
        ortDbOut(200, ['count' => $ausCache]);
    }
    try {
        $c = (int) $pdo->query('SELECT COUNT(*) FROM orte')->fetchColumn();
        ortDbCountMerken($c);
        ortDbOut(200, ['count' => $c]);
    } catch (Throwable $e) {
        ortDbFail(500, 'Tabelle orte fehlt – ort-db.sql importieren.');
    }
}

// Parameter validieren
$rawLat = $_GET['lat'] ?? null;
$rawLon = $_GET['lon'] ?? null;
$lat = is_numeric($rawLat) ? (float) $rawLat : null;
$lon = is_numeric($rawLon) ? (float) $rawLon : null;
if ($lat === null || $lon === null || abs($lat) > 90.0 || abs($lon) > 180.0) {
    ortDbFail(400, 'Parameter lat/lon fehlen oder sind ungueltig (lat +-90, lon +-180).');
}
$maxkm = DEFAULT_MAXKM;
if (isset($_GET['maxkm']) && is_numeric($_GET['maxkm'])) {
    $maxkm = (float) $_GET['maxkm'];
    if ($maxkm < 1.0 || $maxkm > MAX_MAXKM) {
        ortDbFail(400, 'maxkm muss zwischen 1 und ' . MAX_MAXKM . ' liegen.');
    }
}

$cols = ortDbColumns($pdo);
$hasGh = isset($cols['gh']);
// dem-Spalte optional: aeltere Schemas ohne dem-Spalte nicht
$hasDem = false;
try {
    $hasDem = ((int) $pdo->query("SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte' AND COLUMN_NAME = 'dem'")->fetchColumn()) > 0;
} catch (Throwable $e) {}
$demSel = $hasDem ? 'dem' : 'CAST(NULL AS SIGNED)';
$lastmodSel = isset($cols['lastmod']) ? 'lastmod' : 'CAST(NULL AS DATE)';
// Zusatzspalten (aeltere Schemas kennen sie nicht): feat = Feature-Code (PPL/PPLX/PEAK/FRST ...),
// admin1/admin2 = Verwaltungseinheit, pop = Einwohner, tz = Zeitzone.
$featSel = isset($cols['feat']) ? 'feat' : "CAST('' AS CHAR(7))";
$admin1Sel = isset($cols['admin1']) ? 'admin1' : "CAST('' AS CHAR(20))";
$admin2Sel = isset($cols['admin2']) ? 'admin2' : "CAST('' AS CHAR(80))";
$popSel = isset($cols['pop']) ? 'pop' : 'CAST(NULL AS SIGNED)';
$tzSel = isset($cols['tz']) ? 'tz' : "CAST('' AS CHAR(40))";
$iataSel = isset($cols['iata']) ? 'iata' : 'CAST(NULL AS CHAR(3))';
$felder = 'name, lat, lon, cc, ' . $demSel . ' AS dem, ' . $lastmodSel . ' AS lastmod, '
    . $featSel . ' AS feat, ' . $admin1Sel . ' AS admin1, ' . $admin2Sel . ' AS admin2, '
    . $popSel . ' AS pop, ' . $tzSel . ' AS tz, ' . $iataSel . ' AS iata, ';
// Siedlungen zuerst (PPL/PPLA/PPLX ...), danach Gipfel, Wald, Bach & Co.: sonst gewinnt im
// Wald der naechste Bach statt des Ortsnamens. Innerhalb der Gruppe gewinnt der naechste.
$sortierung = "
        ORDER BY (COALESCE(feat, '') LIKE 'PPL%') DESC, distKm ASC
        LIMIT 25";

$haversine = '6371.0 * ACOS(LEAST(1.0,
            COS(RADIANS(?)) * COS(RADIANS(lat)) * COS(RADIANS(?) - RADIANS(lon))
            + SIN(RADIANS(?)) * SIN(RADIANS(lat))
          )) AS distKm';
if ($hasGh) {
    // Geohash-Praefix als Vorfilter (idx_gh), dann Haversine-Feinschliff.
    // Zellgroessen: gh4 ~ 39 km, gh3 ~ 156 km – passend zu maxkm waehlen.
    $prec = $maxkm <= 40 ? 5 : ($maxkm <= 150 ? 4 : 3);
    $prefix = geohashOf($lat, $lon, $prec);
    $sql = 'SELECT ' . $felder . $haversine . '
        FROM orte
        WHERE gh LIKE ? ESCAPE ?' . $sortierung;
    $params = [$lat, $lon, $lat, $prefix . '%', '!'];
} else {
    // Bounding-Box als Vorfilter (Index auf lat/lon), dann Haversine (6371 km Erdradius)
    $dLat = $maxkm / 111.0;
    $dLon = $maxkm / (111.0 * max(0.01, cos(deg2rad($lat))));
    $sql = 'SELECT ' . $felder . $haversine . '
        FROM orte
        WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?' . $sortierung;
    $params = [$lat, $lon, $lat, $lat - $dLat, $lat + $dLat, $lon - $dLon, $lon + $dLon];
}
try {
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
} catch (Throwable $e) {
    ortDbFail(500, 'Abfrage fehlgeschlagen.');
}

// Aus den naechsten 25: bevorzugt eine Siedlung im Umkreis, sonst irgendeinen Treffer im Umkreis.
$row = null;
$ersatz = null;
foreach ($rows as $r) {
    if ((float) $r['distKm'] > $maxkm) { continue; }
    if ($ersatz === null) { $ersatz = $r; }
    if ($row === null && strpos((string) $r['feat'], 'PPL') === 0) { $row = $r; }
}
if ($row === null) { $row = $ersatz; }

if (!$row) {
    ortDbFail(404, 'Kein Ort im Umkreis von ' . $maxkm . ' km.');
}

$out = [
    'name' => (string) $row['name'],
    'lat' => (float) $row['lat'],
    'lon' => (float) $row['lon'],
    'cc' => (string) $row['cc'],
    'distKm' => round((float) $row['distKm'], 2),
    'dem' => $row['dem'] === null ? null : (int) $row['dem'],
    'feat' => (string) ($row['feat'] ?? ''),
    'admin1' => (string) ($row['admin1'] ?? ''),
    'admin2' => (string) ($row['admin2'] ?? ''),
    'pop' => $row['pop'] === null ? null : (int) $row['pop'],
    'tz' => (string) ($row['tz'] ?? ''),
    'lastmod' => $row['lastmod'] === null ? null : (string) $row['lastmod'],
];
if (isset($row['iata']) && (string) $row['iata'] !== '') {
    $out['iata'] = (string) $row['iata'];
} else {
    $iataNear = ortDbIataNear($pdo, (float) $row['lat'], (float) $row['lon']);
    if ($iataNear !== null) { $out['iataNear'] = $iataNear['iata']; $out['iataNearKm'] = $iataNear['km']; }
}
$plz = ortDbPlzNear($pdo, (float) $row['lat'], (float) $row['lon'], (string) $row['cc']);
if ($plz !== null) { $out['plz'] = $plz; }
ortDbOut(200, $out);
