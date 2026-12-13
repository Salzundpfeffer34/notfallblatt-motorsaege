<?php
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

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
    if ($val === false || $val === null || $val < 0) {
        return $default; // ungültig oder negativ -> Standardwert (nie negativ rechnen)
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

// Unterstützte Währungen (alle Kurse: 1 EUR = X Währung)
const WAehrungen = ['EUR', 'CHF', 'USD', 'GBP', 'PLN', 'CZK', 'DKK', 'SEK', 'NOK', 'JPY'];

// MwSt-Sätze pro Land (an Währung gekoppelt), in %
const MWST_SAETZE = [
    'EUR' => 19.0,  // DE (Standardfall)
    'CHF' => 8.1,   // CH
    'USD' => 0.0,   // US: keine bundesweite MwSt (Sales Tax variiert) -> 0
    'GBP' => 20.0,  // UK
    'PLN' => 23.0,  // PL
    'CZK' => 21.0,  // CZ
    'DKK' => 25.0,  // DK
    'SEK' => 25.0,  // SE
    'NOK' => 25.0,  // NO
    'JPY' => 10.0,  // JP (Konsumsteuer)
];

// Wechselkurse: 1 EUR = X Währung. Quelle: kurse.json im Root (Cron-Job tools/update-kurse.php),
// Fallback: feste Standardwerte.
function lade_kurse(): array
{
    $default = ['stand' => 'Standardwerte', 'abgerufen' => '', 'rates' => ['EUR' => 1.0, 'CHF' => 0.93, 'USD' => 1.08, 'GBP' => 0.86, 'PLN' => 4.30, 'CZK' => 25.20, 'DKK' => 7.46, 'SEK' => 11.40, 'NOK' => 11.80, 'JPY' => 160.0]];
    $pfad = __DIR__ . '/kurse.json';
    if (!is_readable($pfad)) {
        return $default;
    }
    $json = json_decode((string) file_get_contents($pfad), true);
    if (!is_array($json) || empty($json['rates']) || !is_array($json['rates'])) {
        return $default;
    }
    $rates = [];
    foreach (WAehrungen as $code) {
        $v = filter_var($json['rates'][$code] ?? null, FILTER_VALIDATE_FLOAT);
        if ($v !== false && $v !== null && $v > 0) {
            $rates[$code] = $v;
        } else {
            $rates[$code] = $default['rates'][$code];
        }
    }
    $rates['EUR'] = 1.0; // EUR ist Basis
    return ['stand' => (string) ($json['stand'] ?? $default['stand']), 'abgerufen' => (string) ($json['abgerufen'] ?? ''), 'rates' => $rates];
}

$kurse = lade_kurse();
$waehrungen = array_keys($kurse['rates']);

$post_ok = false;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!hash_equals($_SESSION['csrf_token'], (string) ($_POST['csrf_token'] ?? ''))) {
        http_response_code(403);
        exit('Ungültige Anfrage.');
    }
    $post_ok = true;
}

$letzter = ['preis' => '', 'rabatt1' => '', 'rabatt2' => '', 'quelle' => '', 'waehrung' => '', 'zollfrei' => '1'];
if (!empty($_COOKIE['handel_cookie'])) {
    $teile = explode('|', (string) $_COOKIE['handel_cookie']);
    if (count($teile) === 6) {
        $letzter = [
            'preis'     => e($teile[0]),
            'rabatt1'   => e($teile[1]),
            'rabatt2'   => e($teile[2]),
            'quelle'    => e($teile[3]),
            'waehrung'  => e($teile[4]),
            'zollfrei'  => e($teile[5]),
        ];
    }
}

// Jackbox: Zollfreigrenze anwenden? Abgewählt = null (keine Freigrenze, immer MwSt)
$zollfrei_anwenden = true;

if ($post_ok) {
    $preis     = post_float('preis', 0.0);
    $rabatt1   = post_float('rabatt1', 0.0);
    $rabatt2   = post_float('rabatt2', 0.0);
    $transport = post_float('transport', 0.0);
    $quelle    = post_str('quelle', $waehrungen, 'EUR');
    $waehrung  = post_str('waehrung', $waehrungen, 'CHF');
    $zollfrei_anwenden = isset($_POST['zollfrei']) && $_POST['zollfrei'] === '1';

    setcookie('handel_cookie', implode('|', [$preis, $rabatt1, $rabatt2, $quelle, $waehrung, $zollfrei_anwenden ? '1' : '0']), [
        'expires'  => time() + 60,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
} else {
    $preis     = cookie_float($letzter['preis'] ?? '', 0.0);
    $rabatt1   = cookie_float($letzter['rabatt1'] ?? '', 0.0);
    $rabatt2   = cookie_float($letzter['rabatt2'] ?? '', 0.0);
    $transport = 0.0;
    $quelle    = in_array($letzter['quelle'] ?? '', $waehrungen, true) ? $letzter['quelle'] : 'EUR';
    $waehrung  = in_array($letzter['waehrung'] ?? '', $waehrungen, true) ? $letzter['waehrung'] : 'CHF';
    $zollfrei_anwenden = ($letzter['zollfrei'] ?? '1') === '1';
}

// Kreuzkurs: 1 Quelle = X Ziel
$notenkurs = $kurse['rates'][$waehrung] / $kurse['rates'][$quelle];
// Währungszeichen pro Währung
const SYMBOLE = [
    'EUR' => '€', 'CHF' => 'CHF', 'USD' => '$', 'GBP' => '£',
    'PLN' => 'zł', 'CZK' => 'Kč', 'DKK' => 'kr', 'SEK' => 'kr',
    'NOK' => 'kr', 'JPY' => '¥',
];
$symbol_q = SYMBOLE[$quelle] ?? $quelle;     // Quellwährung (Einkauf)
$symbol_z = SYMBOLE[$waehrung] ?? $waehrung; // Zielwährung (Verkauf)

define('zollfrei_grenze', 150); // CHF: darunter fällt keine Schweizer MwSt an (null = deaktiviert)

$mwst_quelle = MWST_SAETZE[$quelle] ?? 0.0;
$mwst_ziel   = MWST_SAETZE[$waehrung] ?? 0.0;

// Jackbox abgewählt -> Freigrenze null (ausgeschaltet)
$grenze = $zollfrei_anwenden ? zollfrei_grenze : null;

$bruttoprabatt1 = $preis * $rabatt1 / 100;
$bruttoprabatt2 = ($preis - $bruttoprabatt1) * $rabatt2 / 100;
$totalrabatt_prozent = $rabatt1 + $rabatt2;
$totalrabatt = $bruttoprabatt2 + $bruttoprabatt1;
$bruttopreis = $preis - ($bruttoprabatt1 + $bruttoprabatt2);
$d_mwst = ($bruttopreis * $mwst_quelle) / (100 + $mwst_quelle);
$einstandspreis = ($bruttopreis + $transport) - $d_mwst;
$brutto_ziel = $einstandspreis * $notenkurs;
// Zielland-MwSt nach Landessatz; bei CHF zusätzlich Zollfreigrenze (nur wenn Jackbox aktiv)
$z_mwst = ($waehrung === 'CHF' && $grenze !== null && $brutto_ziel <= $grenze) ? 0.0 : $brutto_ziel * $mwst_ziel / 100;
$nettopreis_ziel = $brutto_ziel + $z_mwst;
$steuer_label = 'MwSt ' . e((string) $mwst_ziel) . '% (' . e($symbol_z) . ')';
$fehler = 'Fehler: ';
?>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<style type="text/css">
table{
	width:450px;
	border: hidden;
	margin:  0 auto;
}
.dt1{
	text-align:right;
	width:300px;
}
th, dt {
	border: hidden;
}
.error { color: red; }
form{ 
	border:3px outset #000000;
	padding:1em;
	width: 40em;
	border-radius: 10px;
	background-color: #F2F2F2;
	font-family: Verdana, Geneva, sans-serif;
	margin: 1em auto 0 auto;
}
input, select{
	border: 1px solid lightgray;
	height:2.4em;
	padding:0.3em;
	margin: 0 0 0 0.5em;
	border-radius: 3px;
	box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1);
}
input:hover,select:hover{
	background: #ffc;
	border: 1px solid #555;
}
input:focus,select:focus {
	border: 1px solid lightgray;
	box-shadow: 0 0 10px rgba(32,204,255,0.7); 
	outline: none;
}
input[type="submit"], input[type="reset"] {
	width: 11.2em;
	padding: 0.6em;
	background: #fafafa;
	box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4);
	border-radius: 15px;
	display: inline-block;
	margin: 1px auto;
}
input[type="submit"] {
	margin-left: 10em;
	margin-right: 0.2em;
	font-weight:bold;
}
input[type="submit"]:hover, input[type="submit"]:focus {
	background: #afa;
	border-color: #3d3;
}
input[type="reset"]:hover, input[type="reset"]:focus {
	border-color: #f55;
	color: red;
}
label.jackbox { display:inline-block; margin-left:0.5em; cursor:pointer; }
input[type="checkbox"] { width:auto; height:auto; }
</style>

<form method="post">
<input type="hidden" name="csrf_token" value="<?php echo e($_SESSION['csrf_token']); ?>">
<table cellpadding="0.5em">
  <tr>
  <td width="20" align="center">&nbsp;</td>
    <td width="189" class="dt1">Quellwährung</td>
    <td width="92">&nbsp;</td>
    <td width="468"><select name="quelle" title="Quellwährung wählen (Einkauf)">
      <?php foreach ($waehrungen as $w): ?>
      <option value="<?php echo e($w); ?>" <?php if ($w === $quelle) echo 'selected'; ?>><?php echo e($w); ?></option>
      <?php endforeach; ?>
    </select></td>
  </tr>
  <tr>
  <td></td>
    <td class="dt1">Zielwährung</td>
    <td>&nbsp;</td>
    <td><select name="waehrung" title="Zielwährung wählen (Verkauf)">
      <?php foreach ($waehrungen as $w): ?>
      <option value="<?php echo e($w); ?>" <?php if ($w === $waehrung) echo 'selected'; ?>><?php echo e($w); ?> (1 <?php echo e($quelle); ?> = <?php echo e((string) round($kurse['rates'][$w] / $kurse['rates'][$quelle], 4)); ?>)</option>
      <?php endforeach; ?>
    </select>
    <small>Kurse Stand: <?php echo e($kurse['stand']); ?><?php if (!empty($kurse['abgerufen'])) echo ', abgerufen am ' . e($kurse['abgerufen']) . ' Uhr'; ?></small></td>
  </tr>
  <tr>
  <td></td>
    <td>Preis in <?php echo e($symbol_q); ?></td>
    <td><?php echo e((string) $preis) . ' ' . e($symbol_q); ?></td>
    <td><input  type="text" name="preis" onFocus="this.value=''" value="Preis" maxlength="10"><?php echo 'Letzter Wert ' . $letzter['preis'] . ' ' . e($symbol_q); ?></td>
  </tr>
  <tr>
 <td></td>
    <td>Rabatt</td>
    <td>&nbsp;</td>
    <td><input  type="text" name="rabatt1" onFocus="this.value=''" value="Rabatt" maxlength="7">
  <input  type="text" name="rabatt2" onFocus="this.value=''" value="Rabatt"> %</td>
  </tr>
   <tr>
    <td>-</td>
    <td>Totalrabatt</td>
    <td><?php if ($totalrabatt_prozent > 100) echo '<p class="error">' . e($fehler) . '</p>'; ?></td>
    <td><?php if ($totalrabatt_prozent > 100)
	{ echo 'Der Rabatt ist gr&ouml;sser als 100%'; }
	else
	{ echo e((string) round($totalrabatt, 2)) . ' ' . e($symbol_q); } ?></td>
    </tr>
  <tr>
  <td>=</td>
    <td><p> Bruttopreis </p></td>
    <td>&nbsp;</td>
    <td><?php if ($totalrabatt_prozent > 100) { echo '0'; } else { echo '  ' . e((string) round($bruttopreis, 2)) . ' ' . e($symbol_q); } ?> </td>
 </tr>
  <tr>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    </tr>
  <tr>
  <td>-</td>
    <td><p>MwSt <?php echo e((string) $mwst_quelle); ?>% (<?php echo e($symbol_q); ?>) </p></td>
    <td>&nbsp;</td>
    <td><?php echo '  ' . e((string) round($d_mwst, 2)) . ' ' . e($symbol_q); ?></td>
 </tr>
  <tr>
  <td>+</td>
    <td>Transport in <?php echo e($symbol_q); ?></td>
    <td>&nbsp;</td>
    <td><input type="text" name="transport" onFocus="this.value=''" value="0" maxlength="10"></td>
 </tr>
  <tr>
  <td>=</td>
    <td><b><p>Einstandspreis </p></b></td>
    <td>&nbsp;</td>
    <td><?php echo '  ' . e((string) round($einstandspreis, 2)) . ' ' . e($symbol_q); ?></td>
  </tr>
  <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
   <tr>
   <td>*</td>
    <td><p>Wechselkurs <?php echo e($symbol_q); ?> → <?php echo e($symbol_z); ?> </p></td>
    <td>&nbsp;</td>
    <td><?php echo '  ' . e((string) round($notenkurs, 4)) . ' ' . e($symbol_z); ?> </td>
  </tr>
   <tr>
   <td>=</td>
    <td><p>Bruttopreis <?php echo e($symbol_z); ?> </p></td>
    <td>&nbsp;</td>
    <td><?php echo e((string) round($brutto_ziel, 2)) . ' ' . e($symbol_z); ?></td>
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
	if ($waehrung === 'CHF' && $grenze !== null && $brutto_ziel <= $grenze)
	{
		echo ' Es sind keine Steuern f&auml;llig (Zollfreigrenze ' . e((string) $grenze) . ' CHF)';
	}
	else
	{
		echo '' . e((string) round($z_mwst, 2)) . ' ' . e($symbol_z);
	}
	?></td>
    </tr>
   <tr>
   <td>=</td>
    <td><p><b> Nettopreis <?php echo e($symbol_z); ?></b> </p></td>
    <td><?php if ($totalrabatt_prozent > 100) { echo '<p class="error">' . e($fehler) . '</p>'; } ?></td>
    <td>
	<?php
if ($totalrabatt_prozent > 100)
{ echo '<p class="error">0</p>'; }
else if ($waehrung === 'CHF' && $grenze !== null && $brutto_ziel <= $grenze)
{ echo e((string) round($brutto_ziel, 2)) . ' ' . e($symbol_z); }
else
{ echo '' . e((string) round($nettopreis_ziel, 2)) . ' ' . e($symbol_z); }
 ?></td>
 </tr>
  <tr>
  <td>&nbsp;</td>
    <td colspan="3"><label class="jackbox"><input type="checkbox" name="zollfrei" value="1" <?php if ($zollfrei_anwenden) echo 'checked'; ?>> Zollfreigrenze <?php echo e((string) zollfrei_grenze); ?> CHF anwenden (abwählen = Freigrenze null / MwSt immer fällig)</label></td>
   </tr>
  <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
</table>
<input type="submit" value="senden"><input type="reset" value="zuruecksetzen">
</form>
<br>
