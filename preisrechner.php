<?php
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

function post_float(string $feld, float $default): float
{
    $roh = filter_input(INPUT_POST, $feld, FILTER_VALIDATE_FLOAT);
    if ($roh === null || $roh === false) {
        return $default;
    }
    return $roh;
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

$csfr_ok = false;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!hash_equals($_SESSION['csrf_token'], (string) ($_POST['csrf_token'] ?? ''))) {
        http_response_code(403);
        exit('Ungültige Anfrage.');
    }
    $csfr_ok = true;
}

$letzter = ['notenkurs' => '', 'preis' => '', 'rabatt1' => '', 'rabatt2' => ''];
if (!empty($_COOKIE['handel_cookie'])) {
    $teile = explode('|', (string) $_COOKIE['handel_cookie']);
    if (count($teile) === 4) {
        $letzter = [
            'notenkurs' => e($teile[0]),
            'preis'     => e($teile[1]),
            'rabatt1'   => e($teile[2]),
            'rabatt2'   => e($teile[3]),
        ];
    }
}

if ($csfr_ok) {
    $notenkurs = post_float('notenkurs', 0.93);
    $preis     = post_float('preis', 0.0);
    $rabatt1   = post_float('rabatt1', 0.0);
    $rabatt2   = post_float('rabatt2', 0.0);
    $transport = post_float('transport', 0.0);

    $cookie_wert = implode('|', [$notenkurs, $preis, $rabatt1, $rabatt2]);
    setcookie('handel_cookie', $cookie_wert, [
        'expires'  => time() + 60,
        'path'     => '/',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
} else {
    $notenkurs = cookie_float($letzter['notenkurs'] ?? '', 0.93);
    $preis     = cookie_float($letzter['preis'] ?? '', 0.0);
    $rabatt1   = cookie_float($letzter['rabatt1'] ?? '', 0.0);
    $rabatt2   = cookie_float($letzter['rabatt2'] ?? '', 0.0);
    $transport = 0.0;
}

define('d_satz1_mwst', 19);
define('ch_mwst', 8.1);
define('wechselkurs', 0.93);

$bruttoprabatt1 = $preis * $rabatt1 / 100;
$bruttoprabatt2 = ($preis - $bruttoprabatt1) * $rabatt2 / 100;
$totalrabatt_prozent = $rabatt1 + $rabatt2;
$totalrabatt = $bruttoprabatt2 + $bruttoprabatt1;
$bruttopreis = $preis - ($bruttoprabatt1 + $bruttoprabatt2);
$d_mwst = ($bruttopreis * d_satz1_mwst) / (100 + d_satz1_mwst);
$einstandspreis = ($bruttopreis + $transport) - $d_mwst;
$brutto_chf = $einstandspreis * $notenkurs;
$chf_mwst = $brutto_chf * ch_mwst / 100;
$nettopreis_chf = $brutto_chf + $chf_mwst;
$fehler = 'Fehler: ';
$euro = ' &euro;';
$chf = ' CHF';
?>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<style type="text/css">
.jahreszeit
{
	width:280px;
	 height:210px;
	 border: groove;
	 display:block;
	margin: 1px auto;
}
table{
	width:450px;
	 height:495px;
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
#1{ margin: 0 1em;}
#2{ margin: 0 1em;}

@-webkit-keyframes error {
   0% { -webkit-box-shadow: 0px 0px 2.5px rgba(255,0,0,0.1);  }
   50% { -webkit-box-shadow: 0px 0px 5px rgba(255,0,0,1);  }
   100% { -webkit-box-shadow: 0px 0px 10px rgba(255,0,0,0.1);  }
}
.error { color: red; 
-webkit-animation-duration: 2s;
		-webkit-animation: error ;
		 }
form{ 
	border:3px outset #000000;
	padding:1em;
	width: 40em;
	border-radius: 10px;
	background-color: #F2F2F2;
	font-family: Verdana, Geneva, sans-serif;
	margin: 1em auto 0 auto;
}
legend{ display: inline;
	padding: 0.3em;
	margin: 0.5 0.5 0 0.5em;
 }
input{
	border:solid 1px #000000;
	width: 6em;
	height:2.4em;
	padding:0.3em;
	margin: 0 0 0 0.5em;
	border: 1px solid lightgray;
	-webkit-box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1);  
    -moz-box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1); 
    box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1); 
	-webkit-border-radius: 3px;
	-moz-border-radius: 3px;
	border-radius: 3px;
}
input:hover,select:hover{
	background: #ffc;
	border: 1px solid #555;
	-webkit-box-shadow: 0 1px 10px rgba(0,0,0,0.2);  
    -moz-box-shadow: 0 1px 10px rgba(0,0,0,0.2); 
    -box-shadow: 0 1px 10px rgba(0,0,0,0.2); 
}
input:focus,select:focus,textarea:focus {
	border: 1px solid lightgray;
	-webkit-box-shadow: 0 0 10px rgba(32,204,255,0.7);  
    -moz-box-shadow: 0 0 10px rgba(32,204,255,0.7); 
    box-shadow: 0 0 10px rgba(32,204,255,0.7); 
	outline: none;
}
label[for^="anruf"] { display: inline; }

.form_check input { margin-left: 7em; }
label {
  display: block;
  cursor: pointer;
}
input#anruf_ja, input#anruf_nein { margin-left: 7em; }
input[type="submit"], input[type="reset"] {
	width: 11.2em;
	padding: 0.6em;
	background: #fafafa;
	-webkit-box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4);  
    -moz-box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4); 
    box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4);
	border-radius: 15px;
	-moz-border-radius: 15px;
	-webkit-border-radius: 15px;
	display: inline-block;
	margin: 1px auto;
}
input[type="submit"] {
	margin-left: 10em;
	margin-right: 0.2em;
	font-weight:bold;
}
input[type="submit"]:hover, input[type="submit"]:focus {
	background: #afa url(../img/grafiken/icon_ok.png) no-repeat 10px center;
	border-color: #3d3;
	-webkit-box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4);  
    -moz-box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4); 
    box-shadow: inset 1px 1px 3px rgba(0,0,0,0.1), 2px 2px 3px rgba(0,0,0,0.4); 
}
input[type="reset"]:hover, input[type="reset"]:focus {
	border-color: #f55;
	color: red;
	background: #fff url(../img/grafiken/icon_falsch.png) no-repeat 10px center;
}

input[type="submit"]:active {
	-webkit-box-shadow: inset 1px 1px 2px rgba(0,0,0,0.4);  
    -moz-box-shadow: inset 1px 1px 2px rgba(0,0,0,0.4); 
    box-shadow: inset 1px 1px 2px rgba(0,0,0,0.4);
	border-top: 1px solid rgba(0,0,0,0.4);
	border-left: 1px solid rgba(0,0,0,0.4);
}
input[type="reset"]:active {
	-webkit-box-shadow: inset 1px 1px 2px rgba(0,0,0,0.4);  
    -moz-box-shadow: inset 1px 1px 2px rgba(0,0,0,0.4); 
    box-shadow: inset 1px 1px 2px rgba(0,0,0,0.4);
	border-top: 1px solid #900; border-left: 1px solid #900;
}
</style>

<form method="post">
<input type="hidden" name="csrf_token" value="<?php echo e($_SESSION['csrf_token']); ?>">
<table cellpadding="0.5em">
  <tr>
  <td width="20" align="center">&nbsp;</td>
    <td width="189" class="td1">Wechselkurs in CHF</td>
    <td width="92">&nbsp;</td>
    <td class="td2" width="468"><input  type="text" onFocus="this.value=''" name="notenkurs"  maxlength="6" value= "<?php echo e((string) wechselkurs); ?>" title="geben sie den Wechselkurs an !" alt="geben Sie den Wechselkurs an!"></td>
  </tr>
  <tr>
  <td></td>
    <td>Preis in &euro;</td>
    <td><?php echo e((string) $preis) . $euro; ?></td>
    <td><input  type="text" name="preis" onFocus="this.value=''" value="Preis" maxlength="7"><?php echo 'Letzter Wert &euro;' . $letzter['preis']; ?></td
  ></tr>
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
	{ echo e((string) round($totalrabatt, 2)) . $euro; } ?></td>
    </tr>
  <tr>
  <td>=</td>
    <td><p> Bruttopreis &euro; </p></td>
    <td>&nbsp;</td>
    <td><?php if ($totalrabatt_prozent > 100) { echo '0'; } else { echo '  ' . e((string) round($bruttopreis, 2)) . $euro; } ?> </td>
 </tr>
  <tr>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    </tr>
  <tr>
  <td>-</td>
    <td><p>MwSt 19% &euro;</p></td>
    <td>&nbsp;</td>
    <td><?php echo '  ' . e((string) round($d_mwst, 2)) . $euro; ?></td>
 </tr>
  <tr>
  <td>+</td>
    <td>Transport in &euro;</td>
    <td>&nbsp;</td>
    <td><input type="text" name="transport" onFocus="this.value=''" value="0 &euro;" maxlength="7"></td>
 </tr>
  <tr>
  <td>=</td>
    <td><b><p>Einstandspreis &euro;</p></b></td>
    <td>&nbsp;</td>
    <td><?php echo '  ' . e((string) round($einstandspreis, 2)) . $euro; ?></td>
  </tr>
  <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
   <tr>
   <td>*</td>
    <td><p>Wechselkurs CHF. </p></td>
    <td>&nbsp;</td>
    <td><?php echo '  ' . e((string) $notenkurs) . $chf; ?> </td>
  </tr>
   <tr>
   <td>=</td>
    <td><p>Bruttopreis CHF. </p></td>
    <td>&nbsp;</td>
    <td><?php echo e((string) round($brutto_chf, 2)) . $chf; ?></td>
 </tr>
 <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
   <tr>
   <td>+</td>
    <td>MwSt Schweiz </td>
    <td>&nbsp;</td>
    <td>
	<?php
	if ($brutto_chf <= 300)
	{
	echo ' Es sind keine Steuern f&auml;llig';
	}
	else
	{
	echo '' . e((string) round($chf_mwst, 2)) . $chf;
	}
	?></td>
    </tr>
   <tr>
   <td>=</td>
    <td><p><b> Nettopreis CHF.</b> </p></td>
    <td><?php if ($totalrabatt_prozent > 100) { echo '<p class="error">' . e($fehler) . '</p>'; } ?></td>
    <td>
	<?php
if ($totalrabatt_prozent > 100)
{ echo '<p class="error">0</p>'; }
else if ($brutto_chf <= 300)
{ echo e((string) round($brutto_chf, 2)) . $chf; }
else
{ echo '' . e((string) round($nettopreis_chf, 2)) . $chf; }
 ?></td>
 </tr>
  <tr>
  <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
    <td>&nbsp;</td>
   </tr>
</table>
<input type="submit" value="senden"><input type="reset" value="zuruecksetzen">
<div>

</form>
<br>
