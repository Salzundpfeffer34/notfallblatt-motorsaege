<?php
/*
 * Ist die Verbindung HTTPS? $_SERVER['HTTPS'] ist bei PHP-FPM hinter einem
 * TLS-Proxy (hosttech) leer, obwohl der Besucher ueber https kommt - dann ginge
 * das Session-Cookie ohne Secure-Flag raus. Darum zusaetzlich X-Forwarded-Proto
 * pruefen.
 */
function ist_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    $proto = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
    return $proto === 'https';
}

// Session-Cookie härten (vor session_start, vor jeglicher Ausgabe)
session_set_cookie_params(['httponly' => true, 'samesite' => 'Lax', 'secure' => ist_https()]);
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}
// CSP-Nonce fuer das eine Inline-Script am Seitenende (alles andere: script-src 'self')
$csp_nonce = bin2hex(random_bytes(16));

function post_float(string $feld, float $default): float
{
    $roh = trim((string) (filter_input(INPUT_POST, $feld) ?? ''));
    if ($roh === '') {
        return $default;
    }
    // Deutsches/Schweizer Format normalisieren: "1.000,50" / "1'000.50" / "99,90" -> "1000.50" / "99.90"
    // Regel: das rechteste Trennzeichen (. oder ,) ist das Dezimalzeichen, alle anderen sind Tausendertrenner
    $roh = str_replace([' ', "'"], '', $roh);
    if (strpos($roh, '.') !== false && strpos($roh, ',') !== false) {
        if (strrpos($roh, ',') > strrpos($roh, '.')) {
            $roh = str_replace('.', '', $roh);  // "1.000,50" -> "1000,50"
            $roh = str_replace(',', '.', $roh);
        } else {
            $roh = str_replace(',', '', $roh); // "1,000.50" -> "1000.50"
        }
    } elseif (strpos($roh, ',') !== false) {
        $roh = str_replace(',', '.', $roh);      // nur Komma: "99,90" -> "99.90"
    } elseif (preg_match('/^-?\d{1,3}(\.\d{3})+$/', $roh)) {
        $roh = str_replace('.', '', $roh);       // nur Punkte als Tausender: "1.000" -> "1000"
    }
    $val = filter_var($roh, FILTER_VALIDATE_FLOAT);
    if ($val === false || $val === null || $val < 0 || $val > 1e12) {
        return $default; // ungültig, negativ oder absurd gross -> Standardwert (nie negativ/INF rechnen)
    }
    return $val;
}

function post_str(string $feld, array $erlaubt, string $default): string
{
    $roh = (string) (filter_input(INPUT_POST, $feld) ?? '');
    return in_array($roh, $erlaubt, true) ? $roh : $default;
}

function cookie_float(string $wert, float $default): float
{
    $roh = filter_var($wert, FILTER_VALIDATE_FLOAT);
    if ($roh === false || $roh === null) {
        return $default;
    }
    return $roh;
}

function e(?string $wert): string
{
    return htmlspecialchars((string) $wert, ENT_QUOTES, 'UTF-8');
}

// Freitext-Feld (Titel): Steuerzeichen + Cookie-Trenner '|' entfernen, Länge begrenzen
function post_text(string $feld, string $default, int $maxlen): string
{
    $roh = trim((string) (filter_input(INPUT_POST, $feld) ?? ''));
    $roh = str_replace(["|", "\r", "\n", "\0"], ' ', $roh);
    $roh = function_exists('mb_substr') ? mb_substr($roh, 0, $maxlen, 'UTF-8') : substr($roh, 0, $maxlen);
    return $roh === '' ? $default : $roh;
}

// de-CH-Zahlformat fürs CSV (Excel): 1'234.56 -> 1'234,56
function num_chf(float $v, int $stellen = 2): string
{
    return number_format($v, $stellen, ',', "'");
}

// Quellländer: Code => [Name, Währung, MwSt-Satz in %]. Ziel ist immer CHF (Schweiz).
// Kurse: 1 EUR = X Währung (kurse.json via Cron tools/update-kurse.php).
const LAENDER = [
    'DE' => ['Deutschland',          'EUR', 19.0],
    'AT' => ['Österreich',            'EUR', 20.0],
    'FR' => ['Frankreich',            'EUR', 20.0],
    'CH' => ['Schweiz',               'CHF',  8.1],
    'US' => ['USA',                   'USD',  0.0], // keine bundesweite MwSt
    'GB' => ['Vereinigtes Königreich', 'GBP', 20.0],
    'PL' => ['Polen',                 'PLN', 23.0],
    'CZ' => ['Tschechien',            'CZK', 21.0],
    'DK' => ['Dänemark',              'DKK', 25.0],
    'SE' => ['Schweden',              'SEK', 25.0],
    'NO' => ['Norwegen',              'NOK', 25.0],
    'JP' => ['Japan',                 'JPY', 10.0],
    'IS' => ['Island',                'ISK', 24.0],
];

// Währungszeichen pro Währung
const SYMBOLE = [
    'EUR' => '€', 'CHF' => 'CHF', 'USD' => '$', 'GBP' => '£',
    'PLN' => 'zł', 'CZK' => 'Kč', 'DKK' => 'kr', 'SEK' => 'kr',
    'NOK' => 'kr', 'JPY' => '¥', 'ISK' => 'kr',
];

function lade_kurse(): array
{
    $default = ['stand' => 'Standardwerte', 'abgerufen' => '', 'rates' => ['CHF' => 0.93, 'USD' => 1.08, 'GBP' => 0.86, 'PLN' => 4.30, 'CZK' => 25.20, 'DKK' => 7.46, 'SEK' => 11.40, 'NOK' => 11.80, 'JPY' => 160.0, 'ISK' => 150.0]];
    $pfad = __DIR__ . '/kurse.json';
    if (!is_readable($pfad)) {
        return $default;
    }
    $json = json_decode((string) file_get_contents($pfad), true);
    if (!is_array($json) || empty($json['rates']) || !is_array($json['rates'])) {
        return $default;
    }
    $codes = ['EUR', 'CHF', 'USD', 'GBP', 'PLN', 'CZK', 'DKK', 'SEK', 'NOK', 'JPY', 'ISK'];
    $rates = ['EUR' => 1.0];
    foreach ($codes as $code) {
        if ($code === 'EUR') { continue; }
        $v = filter_var($json['rates'][$code] ?? null, FILTER_VALIDATE_FLOAT);
        $rates[$code] = ($v !== false && $v !== null && $v > 0) ? $v : ($default['rates'][$code] ?? 0.93);
    }
    return ['stand' => (string) ($json['stand'] ?? $default['stand']), 'abgerufen' => (string) ($json['abgerufen'] ?? ''), 'rates' => $rates];
}

$kurse = lade_kurse();
$laender = array_keys(LAENDER);

$post_ok = false;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!hash_equals($_SESSION['csrf_token'], (string) ($_POST['csrf_token'] ?? ''))) {
        http_response_code(403);
        exit('Ungültige Anfrage.');
    }
    session_regenerate_id(true); // Session-Fixation verhindern
    $post_ok = true;
}

$letzter = ['preis' => '', 'rabatt1' => '', 'rabatt2' => '', 'rabatt_fix' => '', 'land' => '', 'zollfrei' => '1', 'verzollung' => '0', 'bank_an' => '0', 'bank_aufschlag' => '0.05', 'titel' => ''];
// Reset-Knopf: ?reset=1 löscht das Cookie serverseitig (httponly -> nicht per JS möglich) und alles Gespeicherte
if (isset($_GET['reset'])) {
    setcookie('handel_cookie', '', [
        'expires'  => time() - 3600,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure'   => ist_https(),
    ]);
    $_COOKIE['handel_cookie'] = '';
}
if (!empty($_COOKIE['handel_cookie'])) {
    $teile = explode('|', (string) $_COOKIE['handel_cookie']);
    if (count($teile) >= 7) {
        $letzter = [
            'preis'       => e($teile[0]),
            'rabatt1'     => e($teile[1]),
            'rabatt2'     => e($teile[2]),
            'rabatt_fix'  => e($teile[3]),
            'land'        => e($teile[4]),
            'zollfrei'    => e($teile[5]),
            'verzollung'  => e($teile[6]),
            'bank_an'     => e($teile[7] ?? '0'),
            'bank_aufschlag' => e($teile[8] ?? '0.05'),
            'titel'       => (string) ($teile[9] ?? ''), // roh; erst bei Ausgabe escapen
        ];
    }
}

// Jackbox: Zollfreigrenze anwenden? Abgewählt = null (keine Freigrenze, immer MwSt)
$zollfrei_anwenden = true;
$verzollung_anwenden = false;
// Jackbox: Bank-Aufschlag auf den EZB-Mittelkurs addieren? Default AUS (reiner EZB-Kurs)
$bank_an = false;
$bank_aufschlag = 0.05; // Default 5 Rappen, überschreibbar
$titel = ''; // freier Titel fürs Exportieren, default leer

if ($post_ok) {
    $preis     = post_float('preis', 0.0);
    $rabatt1   = post_float('rabatt1', 0.0);
    $rabatt2   = post_float('rabatt2', 0.0);
    $rabatt_fix = post_float('rabatt_fix', 0.0);
    $transport = post_float('transport', 0.0);
    $land      = post_str('land', $laender, 'DE');
    $zollfrei_anwenden = isset($_POST['zollfrei']) && $_POST['zollfrei'] === '1';
    $verzollung_anwenden = isset($_POST['verzollung']) && $_POST['verzollung'] === '1';
    if ($verzollung_anwenden) { $zollfrei_anwenden = true; } // Paket-Verzollung nur mit Zollfreigrenze
    $bank_an = isset($_POST['bankaufschlag_an']) && $_POST['bankaufschlag_an'] === '1';
    $bank_aufschlag = min(post_float('bankaufschlag', 0.05), 1.0); // max 1 CHF Aufschlag pro Einheit
    $titel = post_text('titel', '', 80);

    setcookie('handel_cookie', implode('|', [$preis, $rabatt1, $rabatt2, $rabatt_fix, $land, $zollfrei_anwenden ? '1' : '0', $verzollung_anwenden ? '1' : '0', $bank_an ? '1' : '0', $bank_aufschlag, $titel]), [
        'expires'  => time() + 60,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure'   => ist_https(),
    ]);
} else {
    $preis     = cookie_float($letzter['preis'] ?? '', 0.0);
    $rabatt1   = cookie_float($letzter['rabatt1'] ?? '', 0.0);
    $rabatt2   = cookie_float($letzter['rabatt2'] ?? '', 0.0);
    $rabatt_fix = cookie_float($letzter['rabatt_fix'] ?? '', 0.0);
    $transport = 0.0;
    $land      = in_array($letzter['land'] ?? '', $laender, true) ? $letzter['land'] : 'DE';
    $zollfrei_anwenden = ($letzter['zollfrei'] ?? '1') === '1';
    $verzollung_anwenden = ($letzter['verzollung'] ?? '0') === '1';
    $bank_an = ($letzter['bank_an'] ?? '0') === '1';
    $bank_aufschlag = min(cookie_float($letzter['bank_aufschlag'] ?? '', 0.05), 1.0);
    $titel = (string) ($letzter['titel'] ?? '');
}

// Quellland -> Währung, Zeichen und MwSt-Satz
$q_w = LAENDER[$land][1] ?? 'EUR';       // Quellwährung
$symbol_q = SYMBOLE[$q_w] ?? $q_w;          // Währungszeichen
$mwst_quelle = LAENDER[$land][2] ?? 0.0;   // ausländische MwSt (wird herausgerechnet)
$land_name = LAENDER[$land][0] ?? $land;

// Ziel ist immer die Schweiz
$waehrung = 'CHF';
$symbol_z = SYMBOLE['CHF'];

// Kreuzkurs: 1 Quellwährung = X CHF (EZB-Mittelkurs)
$notenkurs = ($kurse['rates']['CHF'] ?? 0.93) / ($kurse['rates'][$q_w] ?? 1.0);
// Bank-Aufschlag (z. B. 5 Rappen) auf den EZB-Kurs, nur wenn Jackbox aktiv UND Fremdwährung
// (bei Quellland Schweiz gibt es keinen Devisenhandel -> kein Aufschlag)
$kurs_effektiv = ($q_w !== 'CHF' && $bank_an) ? $notenkurs + $bank_aufschlag : $notenkurs;

define('zollfrei_grenze', 150); // CHF: darunter fällt keine Schweizer MwSt an (null = deaktiviert)
define('ch_mwst', 8.1);         // Schweizer MwSt-Satz

// Jackbox abgewählt -> Freigrenze null (ausgeschaltet)
$grenze = $zollfrei_anwenden ? zollfrei_grenze : null;

// 1) Rabatte auf den ausländischen Bruttopreis (inkl. ausl. MwSt)
$bruttoprabatt1 = $preis * $rabatt1 / 100;
$bruttoprabatt2 = ($preis - $bruttoprabatt1) * $rabatt2 / 100;
$totalrabatt_prozent = $rabatt1 + $rabatt2;
// fixer Rabatt (absoluter Betrag), nie mehr als der Preis
$rabatt_fix = min($rabatt_fix, max($preis - $bruttoprabatt1 - $bruttoprabatt2, 0.0));
$totalrabatt = $bruttoprabatt2 + $bruttoprabatt1 + $rabatt_fix;
$bruttopreis = $preis - ($bruttoprabatt1 + $bruttoprabatt2) - $rabatt_fix;
// 2) Ausländische MwSt herausrechnen (aus Brutto: mwst = brutto * satz/(100+satz))
$d_mwst = ($bruttopreis * $mwst_quelle) / (100 + $mwst_quelle);
// 3) Transport dazu, Einstandspreis in Quellwährung
$einstandspreis = ($bruttopreis + $transport) - $d_mwst;
// 4) In CHF umrechnen (mit effektivem Kurs: EZB + optionaler Bank-Aufschlag)
$brutto_chf = $einstandspreis * $kurs_effektiv;
// 5) Schweizer MwSt wieder dazu (8,1%), außer unter der Zollfreigrenze (nur wenn Jackbox aktiv)
$chf_mwst = ($grenze !== null && $brutto_chf <= $grenze) ? 0.0 : $brutto_chf * ch_mwst / 100;
// 6) Paket per Post: Verzollungsgebühr (post.ch: Grundgebühr EU 13 CHF / Nicht-EU 16 CHF + 3% Warenwert, max 70 CHF)
define('verzollung_grund_eu', 13.0);
define('verzollung_grund_nicht_eu', 16.0);
define('verzollung_zuschlag_prozent', 3.0);
define('verzollung_max', 70.0);
$verzollung_grund = in_array($land, ['DE', 'AT', 'FR'], true) ? verzollung_grund_eu : verzollung_grund_nicht_eu;
$verzollung = $verzollung_anwenden ? min($verzollung_grund + $brutto_chf * verzollung_zuschlag_prozent / 100, verzollung_max) : 0.0;
$nettopreis_chf = $brutto_chf + $chf_mwst + $verzollung;
$steuer_label = 'MwSt ' . e((string) ch_mwst) . '% (CH)';
$fehler = '<span data-i18n="prFehler">Fehler:</span> ';
// Kompakter Kursstand-Text: Datum als TT.MM.JJ, Uhrzeit nur wenn vorhanden
$kurs_stand_datum = date('d.m.y', strtotime($kurse['stand']) ?: time());
$kurs_text = 'Letzte Aktualisierung (EZB): ' . $kurs_stand_datum . (!empty($kurse['abgerufen']) ? ', ' . substr($kurse['abgerufen'], 11, 5) . ' Uhr' : '');

// CSV-Export der Berechnung (de-CH-Zahlen, Semikolon-Trenner, BOM fürs Excel)
$export_rows = [
    ['Berechnet am', date('d.m.Y, H:i') . ' Uhr'],
    ['Titel', $titel !== '' ? $titel : '-'],
    ['Quellland', $land_name . ' (' . $land . ')'],
    ['Preis', num_chf($preis) . ' ' . $symbol_q],
    ['Rabatt 1 (%)', num_chf($rabatt1)],
    ['Rabatt 2 (%)', num_chf($rabatt2)],
    ['Rabatt fix', num_chf($rabatt_fix) . ' ' . $symbol_q],
    ['Totalrabatt', num_chf($totalrabatt) . ' ' . $symbol_q],
    ['Bruttopreis (inkl. ausl. MwSt)', num_chf($bruttopreis) . ' ' . $symbol_q],
    ['MwSt ' . num_chf($mwst_quelle, 1) . '% (' . $land . ')', num_chf($d_mwst) . ' ' . $symbol_q],
    ['Transport', num_chf($transport) . ' ' . $symbol_q],
    ['Einstandspreis', num_chf($einstandspreis) . ' ' . $symbol_q],
    ['Wechselkurs EZB (1 ' . $q_w . ')', num_chf($notenkurs, 4) . ' CHF'],
    ['Bank-Aufschlag', ($bank_an && $q_w !== 'CHF') ? num_chf($bank_aufschlag) . ' CHF' : '-'],
    ['Wechselkurs effektiv (1 ' . $q_w . ')', num_chf($kurs_effektiv, 4) . ' CHF'],
    ['Bruttopreis CHF', num_chf($brutto_chf) . ' CHF'],
    ['MwSt ' . num_chf(ch_mwst, 1) . '% (CH)', num_chf($chf_mwst) . ' CHF'],
    ['Verzollungsgebuehr Post', num_chf($verzollung) . ' CHF'],
    ['Nettopreis CHF', num_chf($nettopreis_chf) . ' CHF'],
    ['Kursstand', $kurs_text],
];
$export_name = 'einstandspreis.csv';
if ($titel !== '') {
    $slug = trim((string) preg_replace('/[^A-Za-z0-9._-]+/u', '-', $titel), '-');
    if ($slug !== '') { $export_name = $slug . '-einstandspreis.csv'; }
}
?>
<!DOCTYPE html>
<html lang="de" data-i18n-title="prTitel">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#2f6db3">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="apple-touch-icon" sizes="180x180" href="img/apple-touch-icon.png">
<meta http-equiv="Content-Security-Policy" content="default-src 'self' blob:; script-src 'self' 'nonce-<?php echo $csp_nonce; ?>'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta http-equiv="Permissions-Policy" content="camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()">
<script src="js/theme.js"></script>
<script src="js/framebust.js"></script>
<script src="js/counter.js" defer></script>
<title>Einstandspreis · Notfallblatt &amp; Werkzeuge</title>
<link rel="icon" type="image/svg+xml" href="img/kompassrose.svg">
<link rel="icon" type="image/x-icon" sizes="16x16 32x32" href="img/favicon.ico">
<meta name="description" content="Einstandspreis-Rechner: Quellland, Währung, Rabatte, MwSt, Transport, Wechselkurs → CHF – inkl. Zollfreigrenze, Post-Verzollung und Währungsrechner.">
<link rel="stylesheet" href="css/style.css">
<link rel="stylesheet" href="css/buttons.css">
<link rel="stylesheet" href="css/navi.css">
<link rel="stylesheet" href="css/fuss.css">
<script src="js/texte-de.js" defer></script>
<script src="js/polylingo.js" defer></script>
<script src="js/navi.js" defer></script>
<link rel="manifest" href="manifest.webmanifest">
<style type="text/css">
/* Seiten-spezifisch, an site variables (css/style.css) angelehnt */
.wrap { max-width: 46em; margin: 1em auto; padding: 0 1em; }
.card h1 { border-bottom: 2px solid var(--rot); padding-bottom: 6px; }
table.calc{
	width:100%;
table.calc td { vertical-align: middle; }
table.calc td:nth-child(4) { padding-left: 0.5em; }
	border: hidden;
	margin:  0 auto;
}
.dt1{ text-align:right; }
th, dt { border: hidden; }
.error { color: var(--rot); font-weight: bold; }
form.preis{ padding:1em; }
input, select{
	border: 1px solid var(--linie);
	height:2.4em;
	padding:0.3em;
	margin: 0 0 0 0.5em;
	border-radius: 6px;
	background:#fff;
	font-family: inherit;
}
input:hover,select:hover{ border-color: var(--grau-dunkel); }
input:focus,select:focus { outline: 2px solid var(--rot); outline-offset: 0; border-color: var(--rot); }
input[type="submit"], input[type="reset"], button[type="submit"], button[type="reset"] {
	width: 11.2em;
	padding: 0.6em;
	border: 1px solid var(--linie);
	border-radius: 999px;
	background: #fff;
	cursor: pointer;
	margin: 1px auto;
}
input[type="submit"], button[type="submit"] { background: var(--rot); border-color: var(--rot-dunkel); color:#fff; font-weight:bold; }
input[type="submit"]:hover, input[type="submit"]:focus, button[type="submit"]:hover, button[type="submit"]:focus { background: var(--rot-dunkel); }
input[type="reset"]:hover, input[type="reset"]:focus, button[type="reset"]:hover, button[type="reset"]:focus { border-color: var(--rot); color: var(--rot); }
button:disabled { opacity: 0.45; cursor: not-allowed; }
label.jackbox { display:inline-flex; align-items:center; gap:0.55em; margin-left:0.5em; cursor:pointer; padding:0.15em 0; }
label.jackbox input[type="checkbox"] { width:1.2em; height:1.2em; margin:0; flex:none; accent-color: var(--rot); cursor:pointer; }
label.jackbox:hover { color: var(--rot); }
.wr-erg { font-size: 1.4em; font-weight: bold; color: var(--rot-dunkel); }
.wr-zeile { display:flex; gap:0.5em; align-items:center; flex-wrap:wrap; margin: 0.5em 0; }
.wr-zeile input, .wr-zeile select { margin-left: 0; }
tr.rabatt-zeile td { font-size: 0.85em; padding-top: 0.15em; padding-bottom: 0.15em; }
tr.rabatt-zeile input { height: 2em; }
</style>
</head>
<body>
<a class="skip-link" href="#main" data-i18n="skipLink">Zum Inhalt springen</a>

<navi navi>
<nav class="navi-bar" aria-label="Hauptnavigation">
  <div class="navi-inner">
    <a class="navi-brand aktiv" aria-current="page" href="index.html"><img src="img/motorsaege.svg" alt="" width="26" height="26"><span data-navi="naviMarke">Notfallblatt &amp; Werkzeuge</span></a>
    <ul class="navi-links">
      <li class="navi-gruppe"><details><summary data-navi="hubGrpEinsatz">Einsatz &amp; Rettung</summary>
        <ul class="navi-untermenu">
          <li><a href="notfallblatt.html"><span class="navi-ic"><img src="img/motorsaege.svg" alt=""></span><span class="navi-tx"><span class="navi-t" data-navi="naviNotfallblatt">Notfallblatt</span><span class="navi-d" data-navi="naviNotfallblattD">Arbeitsauftrag &amp; Notfallkarte – drucken / PDF</span></span></a></li>
          <li><a href="koordinaten/"><span class="navi-ic">📍</span><span class="navi-tx"><span class="navi-t" data-navi="naviKoordinaten">Koordinaten</span><span class="navi-d" data-navi="hubC2d">Umrechnen (LV95, GPS, UTM, MGRS …) + Foto-Stapel → GPX-Route</span></span></a></li>
          <li><a href="gpx-reduce.html"><span class="navi-ic">🗺️</span><span class="navi-tx"><span class="navi-t" data-navi="naviGpx">GPX reduzieren</span><span class="navi-d" data-navi="hubC3d">Zu viele Punkte fürs Garmin? Douglas-Peucker, GPX-Type wählbar, mit Karte</span></span></a></li>
          <li><a href="koordinaten-lernen.html"><span class="navi-ic"><img src="img/koordinaten-lernen.svg" alt=""></span><span class="navi-tx"><span class="navi-t" data-navi="naviKoLernen">Koordinaten lernen</span><span class="navi-d" data-navi="naviKoLernenD">Genauigkeit, Trainer, Plausi-Check, Deklination &amp; Vorlesen</span></span></a></li>
          <li><a href="gefahrenermittlung.html"><span class="navi-ic">⚠️</span><span class="navi-tx"><span class="navi-t" data-navi="naviGefahr">Gefahrenermittlung</span><span class="navi-d" data-navi="naviGefahrD">Check vor Arbeitsbeginn – kritische Punkte müssen erfüllt sein</span></span></a></li>
        </ul>
      </details></li>
      <li class="navi-gruppe"><details><summary data-navi="hubGrpFoto">Planung &amp; Fotografie</summary>
        <ul class="navi-untermenu">
          <li><a href="sonne-mond.html"><span class="navi-ic"><img src="img/sonne-mond.svg" alt=""></span><span class="navi-tx"><span class="navi-t" data-navi="naviSonneMond">Sonne &amp; Mond</span><span class="navi-d" data-navi="hubC4d">Auf-/Untergang, Goldene &amp; Blaue Stunde, Mondphase – lokal gerechnet</span></span></a></li>
          <li><a href="foto-konv.html"><span class="navi-ic">📷</span><span class="navi-tx"><span class="navi-t" data-navi="naviFotoKonv">Foto konvertieren</span><span class="navi-d" data-navi="naviFotoKonvD">Format &amp; Grösse ändern (JPEG/PNG/WebP), RAW via Vorschau-JPEG – lokal</span></span></a></li>
          <li><a href="bokeh.html"><span class="navi-ic">🎯</span><span class="navi-tx"><span class="navi-t" data-navi="naviBokeh">Bokeh</span><span class="navi-d" data-navi="hubC5d">Blende &amp; Abstand → Schärfezone, Unschärfe, Bokeh – 45+ Objektive</span></span></a></li>
          <li><a href="reitplatz.html"><span class="navi-ic"><img src="img/reithelm-icon.webp" alt=""></span><span class="navi-tx"><span class="navi-t" data-navi="naviReitplatz">Reitplatz</span><span class="navi-d" data-navi="naviReitplatzD">Dressurplatz-Foto mit interaktivem Blenden-Regler f/1.4–f/16</span></span></a></li>
          <li><a href="foto-theorie.html"><span class="navi-ic">📖</span><span class="navi-tx"><span class="navi-t" data-navi="naviFotoTheorie">Foto-Theorie</span><span class="navi-d" data-navi="naviFotoTheorieD">Belichtungsdreieck: Blende, Verschlusszeit &amp; ISO</span></span></a></li>
          <li><a href="t-stop.html"><span class="navi-ic">🎬</span><span class="navi-tx"><span class="navi-t" data-navi="naviTStop">T-Stop</span><span class="navi-d" data-navi="naviTStopD">f-Nummer vs T-Stop (Film): Transmission &amp; Lichtverlust</span></span></a></li>
          <li><a href="weissabgleich.html"><span class="navi-ic">🎨</span><span class="navi-tx"><span class="navi-t" data-navi="naviWeissabgleich">Weissabgleich</span><span class="navi-d" data-navi="naviWeissabgleichD">Farbtemperatur in Kelvin, WB-Modi &amp; Presets</span></span></a></li>
          <li><a href="belichtungsmessung.html"><span class="navi-ic">⚖️</span><span class="navi-tx"><span class="navi-t" data-navi="naviBelMess">Belichtung messen</span><span class="navi-d" data-navi="naviBelMessD">Messmodi (Matrix/Spot) &amp; Belichtungskorrektur ±EV</span></span></a></li>
          <li><a href="fokus.html"><span class="navi-ic">🔍</span><span class="navi-tx"><span class="navi-t" data-navi="naviFokus">Fokus</span><span class="navi-d" data-navi="naviFokusD">AF-S / AF-C / MF, Fokusfeld, Hyperfokus</span></span></a></li>
          <li><a href="blitz-verschluss.html"><span class="navi-ic">⚡</span><span class="navi-tx"><span class="navi-t" data-navi="naviBlitz">Blitz &amp; Verschluss</span><span class="navi-d" data-navi="naviBlitzD">Leitzahl-Rechner, TTL, X-Sync, Stabilisierung 1/f</span></span></a></li>
          <li><a href="komposition.html"><span class="navi-ic">🖼️</span><span class="navi-tx"><span class="navi-t" data-navi="naviKomp">Komposition</span><span class="navi-d" data-navi="naviKompD">Drittel-Regel, Führungslinien, Negativraum</span></span></a></li>
          <li><a href="raw-jpeg.html"><span class="navi-ic">💾</span><span class="navi-tx"><span class="navi-t" data-navi="naviRaw">RAW vs JPEG</span><span class="navi-d" data-navi="naviRawD">Dynamikumfang, 8/16-bit, WB nachträglich</span></span></a></li>
        </ul>
      </details></li>
      <li class="navi-gruppe"><details><summary data-navi="hubGrpSonst">Werkzeuge &amp; Info</summary>
        <ul class="navi-untermenu">
          <li><a href="ort-db-editor.html"><span class="navi-ic">🗄️</span><span class="navi-tx"><span class="navi-t" data-navi="naviOrtDb">Ort-DB</span><span class="navi-d" data-navi="hubC6d">Offline-Ortsnamen (GeoNames) suchen, bearbeiten, exportieren</span></span></a></li>
          <li><a href="koordinaten/datenschutz.html"><span class="navi-ic">🔒</span><span class="navi-tx"><span class="navi-t" data-navi="naviDatenschutz">Datenschutz</span><span class="navi-d" data-navi="hubC7d">Was lokal gespeichert wird – und was nicht</span></span></a></li>
        </ul>
      </details></li>
    </ul>
    <div class="navi-sprache">
      <label for="spracheSelect">🌐</label>
      <select id="spracheSelect">
        <option value="de">Deutsch</option>
        <option value="fr">Français</option>
        <option value="it">Italiano</option>
        <option value="es">Español</option>
        <option value="pt">Português</option>
      </select>
    </div>
    <div class="navi-schrift" role="group" aria-label="Schriftgrösse">
      <button type="button" data-font="-1" aria-label="Schrift verkleinern" title="Schrift verkleinern">A−</button>
      <button type="button" data-font="0" class="aktiv" aria-label="Schrift zurücksetzen" title="Schrift zurücksetzen">A</button>
      <button type="button" data-font="1" aria-label="Schrift vergrössern" title="Schrift vergrössern">A+</button>
    </div>
    <button type="button" class="navi-thema" data-theme-schalter hidden aria-pressed="true" aria-label="Dark Mode ausschalten" title="Dark Mode ausschalten">&#127769;</button>
  </div>
</nav>
</navi>

<main class="wrap" id="main">
<section class="card">
<h1 data-i18n="prTitel">Einstandspreis</h1>
<form method="post" class="preis" id="preisform">
<input type="hidden" name="csrf_token" value="<?php echo e($_SESSION['csrf_token']); ?>">
<table cellpadding="0.5em">
  <tr>
  <td>&nbsp;</td>
    <td style="text-align:left;" data-i18n="prTitelFeld">Titel (optional)</td>
    <td>&nbsp;</td>
    <td><input type="text" name="titel" id="titel" placeholder="z. B. Motorsäge Stihl MS 261" value="<?php echo e($titel); ?>" maxlength="80" style="width:100%;"></td>
  </tr>
  <tr>
  <td width="20" align="center">&nbsp;</td>
    <td width="260" style="text-align:left;" data-i18n="prQuellland">Quellland</td>
    <td width="92">&nbsp;</td>
    <td width="468"><select name="land" id="land" title="Quellland wählen">
      <noscript><?php foreach ($laender as $l): ?><option value="<?php echo e($l); ?>" <?php if ($l === $land) echo 'selected'; ?>><?php echo e(LAENDER[$l][0]); ?></option><?php endforeach; ?></noscript>
    </select>
    </td>
  </tr>
  <tr>
  <td></td>
    <td><span data-i18n="prPreisIn">Preis in</span> <span class="sym-q"><?php echo e($symbol_q); ?></span></td>
    <td><?php echo '<span class="betrag">' . e((string) $preis) . '</span> <span class="sym-q">' . e($symbol_q) . '</span>'; ?></td>
    <td><input  type="text" name="preis" placeholder="Preis" value="<?php echo e((string) $preis); ?>" maxlength="12"></td>
  </tr>
  <tr class="rabatt-zeile">
 <td></td>
    <td data-i18n="prRabatt">Rabatt fix</td>
    <td>&nbsp;</td>
    <td><input  type="text" name="rabatt1" placeholder="Rabatt %" value="<?php echo e((string) $rabatt1); ?>" maxlength="7">
  <input  type="text" name="rabatt2" placeholder="Rabatt %" value="<?php echo e((string) $rabatt2); ?>" maxlength="7"> %
  <input  type="text" name="rabatt_fix" placeholder="Rabatt fix" value="<?php echo e((string) $rabatt_fix); ?>" maxlength="10"> <span class="sym-q"><?php echo e($symbol_q); ?></span></td>
  </tr>
   <tr>
    <td>-</td>
    <td data-i18n="prTotalrabatt">Totalrabatt</td>
    <td><?php if ($totalrabatt_prozent > 100) echo '<p class="error">' . e($fehler) . '</p>'; ?></td>
    <td><?php if ($totalrabatt_prozent > 100)
	{ echo '<span data-i18n="prRabattZuGross">Der Rabatt ist gr&ouml;sser als 100%</span>'; }
	else
	{ echo '<span class="betrag">' . e((string) round($totalrabatt, 2)) . '</span> <span class="sym-q">' . e($symbol_q) . '</span>'; } ?></td>
    </tr>
  <tr>
  <td>=</td>
    <td><p><span data-i18n="prBruttopreis">Bruttopreis (inkl. ausl. MwSt) </span></p></td>
    <td>&nbsp;</td>
    <td><?php if ($totalrabatt_prozent > 100) { echo '0'; } else { echo '  <span class="betrag">' . e((string) round($bruttopreis, 2)) . '</span> <span class="sym-q">' . e($symbol_q) . '</span>'; } ?> </td>
 </tr>
  <tr>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    </tr>
  <tr>
  <td>-</td>
    <td><p>MwSt <span class="mwst-q"><?php echo e((string) $mwst_quelle); ?></span>% (<span class="land-q"><?php echo e($land); ?></span>) </p></td>
    <td>&nbsp;</td>
    <td><?php echo '  <span class="betrag">' . e((string) round($d_mwst, 2)) . '</span> <span class="sym-q">' . e($symbol_q) . '</span>'; ?></td>
 </tr>
  <tr>
  <td>+</td>
    <td><span data-i18n="prTransport">Transport in</span> <span class="sym-q"><?php echo e($symbol_q); ?></span></td>
    <td>&nbsp;</td>
    <td><input type="text" name="transport" placeholder="0" value="<?php echo e((string) $transport); ?>" maxlength="12"></td>
 </tr>
  <tr>
  <td>=</td>
    <td><b><p data-i18n="prEinstand">Einstandspreis </p></b></td>
    <td>&nbsp;</td>
    <td><?php echo '  <span class="betrag">' . e((string) round($einstandspreis, 2)) . '</span> <span class="sym-q">' . e($symbol_q) . '</span>'; ?></td>
  </tr>
  <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
   <tr>
   <td>*</td>
    <td><p><span data-i18n="prWechselkurs">Wechselkurs</span> <span class="sym-q"><?php echo e($symbol_q); ?></span> → CHF </p></td>
    <td>&nbsp;</td>
    <td><?php echo '  <span class="kurs-q">' . e((string) round($notenkurs, 4)) . '</span> CHF';
      if ($bank_an && $q_w !== 'CHF') { echo ' + <span class="kurs-aufschlag">' . e((string) round($bank_aufschlag, 2)) . '</span> = <b class="kurs-eff">' . e((string) round($kurs_effektiv, 4)) . '</b> CHF'; }
    ?><br><small class="kurs-stand"><?php echo e($kurs_text); ?></small></td>
  </tr>
   <tr>
   <td>&nbsp;</td>
    <td colspan="3"><label class="jackbox"><input type="checkbox" name="bankaufschlag_an" value="1" <?php if ($bank_an) echo 'checked'; ?>><span data-i18n="prBankAufschlag">Bank-Aufschlag addieren</span></label>
      <input type="text" name="bankaufschlag" value="<?php echo e((string) $bank_aufschlag); ?>" maxlength="6" inputmode="decimal" style="width:5em;"> CHF
      <small class="hint" data-i18n="prBankAufschlagHint">Aufschlag auf den EZB-Kurs (0.05 = 5 Rappen)</small></td>
   </tr>
   <tr>
   <td>=</td>
    <td><p data-i18n="prBruttoChf">Bruttopreis CHF </p></td>
    <td>&nbsp;</td>
    <td><?php echo '<span class="betrag">' . e((string) round($brutto_chf, 2)) . '</span> CHF'; ?></td>
 </tr>
 <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
   <tr>
   <td>+</td>
    <td><?php echo e($steuer_label); ?> </td>
    <td>&nbsp;</td>
    <td>
	<?php
	if ($grenze !== null && $brutto_chf <= $grenze)
	{
		echo ' Es sind keine Steuern f&auml;llig (Zollfreigrenze ' . e((string) $grenze) . ' CHF)';
	}
	else
	{
		echo '<span class="betrag">' . e((string) round($chf_mwst, 2)) . '</span> CHF';
	}
	?></td>
    </tr>
   <tr>
   <td>&nbsp;</td>
    <td colspan="3"><small class="hint"><span data-i18n="prVerzHint">Verzollungsgebühr:</span> <span class="vz-grund"><?php echo e((string) $verzollung_grund); ?></span> CHF + <span class="vz-anteil"><?php echo e((string) round($brutto_chf * verzollung_zuschlag_prozent / 100, 2)); ?></span> CHF (<?php echo e((string) verzollung_zuschlag_prozent); ?>%)</small></td>
   </tr>
   <tr>
   <td>+</td>
    <td><p data-i18n="prVerzPost">Verzollungsgebühr Post</p></td>
    <td>&nbsp;</td>
    <td><?php echo '<span class="betrag">' . e((string) round($verzollung, 2)) . '</span> CHF'; ?></td>
   </tr>
   <tr>
   <td>&nbsp;</td>
    <td colspan="3"><label class="jackbox"><input type="checkbox" name="verzollung" value="1" <?php if ($verzollung_anwenden) echo 'checked'; ?>><span data-i18n="prVerzollen">Paket per Post verzollen</span></label></td>
   </tr>
   <tr>
   <td>=</td>
    <td><p><b data-i18n="prNetto"> Nettopreis CHF</b> </p></td>
    <td><?php if ($totalrabatt_prozent > 100) { echo '<p class="error">' . e($fehler) . '</p>'; } ?></td>
    <td>
	<?php
if ($totalrabatt_prozent > 100)
{ echo '<p class="error">0</p>'; }
else if ($grenze !== null && $brutto_chf <= $grenze)
{ echo '<b><span class="betrag">' . e((string) round($brutto_chf, 2)) . '</span></b> CHF'; }
else
{ echo '<b><span class="betrag">' . e((string) round($nettopreis_chf, 2)) . '</span></b> CHF'; }
 ?></td>
 </tr>
  <tr>
  <td>&nbsp;</td>
    <td colspan="3"><label class="jackbox"><input type="checkbox" name="zollfrei" value="1" <?php if ($zollfrei_anwenden) echo 'checked'; ?>><span data-i18n="prZollfrei">Zollfreigrenze</span> <?php echo e((string) zollfrei_grenze); ?> CHF <span data-i18n="prZollfrei2">anwenden</span></label></td>
   </tr>
  <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
</table>
<button type="submit" id="btn-senden" data-i18n="prSenden">senden</button><button type="reset" id="resetBtn" data-i18n="prReset">zuruecksetzen</button><button type="button" id="btn-export" data-i18n="prExport"<?php if (!$post_ok) echo ' disabled title="Erst nach einer Berechnung verfügbar"'; ?>>⬇ Export (CSV)</button><button type="button" id="btn-copy" data-i18n="prCopy"<?php if (!$post_ok) echo ' disabled title="Erst nach einer Berechnung verfügbar"'; ?>>📋 Kopieren</button>
</form>
</section>

<section class="card" style="margin-top:1.5em;">
<h1 data-i18n="prWrTitel">Währungsrechner</h1>
<p class="hint"><span data-i18n="prWrHint">Standard ist immer Schweizer Franken (CHF).</span> Betrag und beide Währungen frei wählbar – Umrechnung live, Kurse wie oben.</p>
<div class="wr-zeile">
  <input type="text" id="wr-betrag" inputmode="decimal" placeholder="Betrag" style="width:10em;">
  <select id="wr-von" title="Von"></select>
  <span aria-hidden="true">→</span>
  <select id="wr-nach" title="Nach"></select>
  <span class="wr-erg" id="wr-erg">–</span>
</div>
<p class="hint" id="wr-info"></p>
</section>
</main>

<fuss fuss>
<footer class="seiten-fuss">
  <p class="fuss-haftung" data-i18n="hubFooter">Alle Angaben ohne Gewähr – Verwendung auf eigene Gefahr. Alle Tools laufen lokal im Browser und sind offline nutzbar.</p>
  <p class="fuss-links"><a href="index.html" data-i18n="btnUebersicht">⌂ Übersicht</a><a href="koordinaten/datenschutz.html" data-i18n="datenschutzLink">Datenschutz</a><a href="impressum.html">Impressum</a><a href="https://github.com/Salzundpfeffer34/notfallblatt-motorsaege" target="_blank" rel="noopener">GitHub</a><!-- ZIP-Download ausgeblendet: <a href="https://github.com/Salzundpfeffer34/notfallblatt-motorsaege/archive/refs/heads/main.zip" target="_blank" rel="noopener">ZIP</a> --></p>
</footer>
</fuss>
<?php
// Ein zentrales Array: alle Länder mit Währung, Zeichen, MwSt-Satz und CHF-Kurs.
// Wird per JSON ins JS geladen und befüllt die Auswahl dynamisch.
$laenderDaten = [];
foreach ($laender as $l) {
    $w = LAENDER[$l][1];
    $laenderDaten[] = [
        'code' => $l,
        'name' => LAENDER[$l][0],
        'w'    => $w,
        'sym'  => SYMBOLE[$w] ?? $w,
        'mwst' => LAENDER[$l][2],
        'kurs' => round(($kurse['rates']['CHF'] ?? 0.93) / ($kurse['rates'][$w] ?? 1.0), 4),
        'eu'   => in_array($l, ['DE', 'AT', 'FR'], true),
    ];
}
?>
<script nonce="<?php echo $csp_nonce; ?>">
(function () {
  // Ein Array mit allen Ländern, Währungen, Zeichen, MwSt-Sätzen und Kursen
  var LAENDER = <?php echo json_encode($laenderDaten, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>;
  var KURS_STAND = <?php echo json_encode($kurs_text, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>;
  var EXPORT_ROWS = <?php echo json_encode($export_rows, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>;
  var EXPORT_NAME = <?php echo json_encode($export_name, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>;
  var AKTUELL = <?php echo json_encode($land, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>;
  var sel = document.getElementById('land');
  // Auswahl aus dem Array befüllen
  LAENDER.forEach(function (l) {
    var o = document.createElement('option');
    o.value = l.code;
    o.textContent = l.name; // nur der Ländername
    if (l.code === AKTUELL) { o.selected = true; }
    sel.appendChild(o);
  });
  function update() {
    var l = LAENDER[sel.selectedIndex];
    if (!l) return;
    // Währungszeichen in allen Betrags-Zeilen live aus dem Array holen
    var syms = document.querySelectorAll('.sym-q');
    for (var i = 0; i < syms.length; i++) { syms[i].textContent = l.sym; }
    // MwSt-Satz und Ländercode in der MwSt-Zeile live aus dem Array
    var mw = document.querySelectorAll('.mwst-q');
    for (var j = 0; j < mw.length; j++) { mw[j].textContent = l.mwst; }
    var lc = document.querySelectorAll('.land-q');
    for (var k = 0; k < lc.length; k++) { lc[k].textContent = l.code; }
    // Wechselkurs-Wert live aus dem Array
    var kz = document.querySelectorAll('.kurs-q');
    for (var m = 0; m < kz.length; m++) { kz[m].textContent = l.kurs; }
    // EZB-Aktualisierungstext in der Wechselkurs-Zeile
    var ks = document.querySelectorAll('.kurs-stand');
    for (var n = 0; n < ks.length; n++) { ks[n].textContent = KURS_STAND; }
    // Verzollungs-Grundgebühr live (EU 13 / Nicht-EU 16)
    var vz = document.querySelectorAll('.vz-grund');
    var grund = l.eu ? 13 : 16;
    for (var q = 0; q < vz.length; q++) { vz[q].textContent = grund; }
  }
  sel.addEventListener('change', function () {
    update();
    // Länderwechsel: Beträge sind in der alten Währung -> alles auf 0 zurücksetzen
    var form = document.getElementById('preisform');
    var inputs = form.querySelectorAll('input[type="text"]');
    for (var i = 0; i < inputs.length; i++) { inputs[i].value = ''; }
    var betraege = form.querySelectorAll('.betrag, .vz-anteil');
    for (var b = 0; b < betraege.length; b++) { betraege[b].textContent = '0'; }
  });
  update();
  // Reset-Button: Felder wirklich leeren (statt auf value-Attribut zurückzusetzen) + Land auf DE
  var form = document.getElementById('preisform');
  // Kopplung: "Paket per Post verzollen" an -> Zollfreigrenze an und gesperrt
  var vzBox = form.querySelector('input[name="verzollung"]');
  var zollBox = form.querySelector('input[name="zollfrei"]');
  function syncJackboxen() {
    if (vzBox && zollBox) {
      if (vzBox.checked) { zollBox.checked = true; zollBox.disabled = true; }
      else { zollBox.disabled = false; }
    }
  }
  if (vzBox) { vzBox.addEventListener('change', syncJackboxen); }
  syncJackboxen();
  // Fokus: stehende "0" beim Klick ins Feld entfernen
  var textInputs = form.querySelectorAll('input[type="text"]');
  for (var t = 0; t < textInputs.length; t++) {
    textInputs[t].addEventListener('focus', function () {
      if (this.value === '0' || this.value === '0.0') { this.value = ''; }
    });
  }
  // Export: CSV mit Kopfzeile + BOM (Excel) als Download; Zwischenablage als TSV
  function exportLines(sep, quote) {
    var lines = [quote + 'Feld' + quote + sep + quote + 'Wert' + quote];
    for (var i = 0; i < EXPORT_ROWS.length; i++) {
      lines.push(quote + String(EXPORT_ROWS[i][0]).replace(/"/g, '""') + quote + sep + quote + String(EXPORT_ROWS[i][1]).replace(/"/g, '""') + quote);
    }
    return lines;
  }
  var exportBtn = document.getElementById('btn-export');
  if (exportBtn) exportBtn.addEventListener('click', function () {
    var csv = '\ufeff' + exportLines(';', '"').join('\r\n'); // BOM, damit Excel UTF-8 erkennt
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = EXPORT_NAME; // Titel als Dateiname, wenn gesetzt
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  var copyBtn = document.getElementById('btn-copy');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var text = exportLines('\t', '').join('\n');
    function ok() { copyBtn.textContent = '\u2713'; setTimeout(function () { copyBtn.textContent = '\ud83d\udccb'; }, 1200); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); ok(); } catch (e) {}
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else { fallback(); }
  });
  form.addEventListener('reset', function (ev) {
    ev.preventDefault();
    // Reset inkl. gespeicherter Werte (Titel, Zahlen, Jackboxen): Cookie serverseitig leeren
    window.location.href = 'preisrechner.php?reset=1';
  });
})();
</script>
<?php
// Währungsrechner: alle Währungen aus den Kursen + Symbolen, CHF als Standard
$wrDaten = [];
foreach ($kurse['rates'] as $code => $kurs) {
    $wrDaten[] = ['code' => $code, 'sym' => SYMBOLE[$code] ?? $code, 'rate' => $kurs];
}
?>
<script nonce="<?php echo $csp_nonce; ?>">
(function () {
  // Array aller Währungen: Code, Zeichen, Kurs (1 EUR = rate)
  var WR = <?php echo json_encode($wrDaten, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>;
  var von = document.getElementById('wr-von');
  var nach = document.getElementById('wr-nach');
  var betrag = document.getElementById('wr-betrag');
  var erg = document.getElementById('wr-erg');
  var info = document.getElementById('wr-info');
  function fill(sel, defaultCode) {
    WR.forEach(function (w) {
      var o = document.createElement('option');
      o.value = w.code;
      o.textContent = w.code + ' (' + w.sym + ')';
      if (w.code === defaultCode) { o.selected = true; }
      sel.appendChild(o);
    });
  }
  fill(von, 'CHF');   // Standard: Schweizer Franken
  fill(nach, 'EUR');
  function rate(code) {
    for (var i = 0; i < WR.length; i++) { if (WR[i].code === code) { return WR[i].rate; } }
    return 1;
  }
  function sym(code) {
    for (var i = 0; i < WR.length; i++) { if (WR[i].code === code) { return WR[i].sym; } }
    return code;
  }
  function rechne() {
    var b = parseFloat(String(betrag.value).replace(',', '.'));
    if (isNaN(b) || b < 0) { erg.textContent = '–'; info.textContent = ''; return; }
    var ergebnis = b * rate(nach.value) / rate(von.value);
    erg.textContent = ergebnis.toFixed(2) + ' ' + sym(nach.value);
    info.textContent = '1 ' + von.value + ' = ' + (rate(nach.value) / rate(von.value)).toFixed(4) + ' ' + nach.value;
  }
  betrag.addEventListener('input', rechne);
  von.addEventListener('change', rechne);
  nach.addEventListener('change', rechne);
  rechne();
})();
</script>
<script src="js/sw-register.js" defer></script>
<br>
</body>
</html>
