<?php
declare(strict_types=1);

/*
 * Server-seitiger Foto-Konverter (nur self-hosted mit PHP; auf GitHub Pages/statisch
 * nicht verfuegbar – dort arbeitet foto-konv.html komplett lokal im Browser).
 *
 * Aufruf:
 *   POST multipart/form-data an foto-konv.php
 *     file   = Bilddatei (jpg, png, webp, gif, bmp, avif, tif/tiff, heic/heif,
 *              RAW: dng cr2 cr3 nef nrw arw srf sr2 orf rw2 rwl raf pef srw)
 *     format = jpeg | png | webp            (Default: jpeg)
 *     w, h   = Zielgroesse in px, 1..30000  (nur w => proportional; beide => exakt)
 *     q      = Qualitaet 1..100 fuer jpeg/webp (Default: 90)
 *   GET ohne Parameter liefert JSON mit dieser Beschreibung.
 *
 * Antwort bei Erfolg: Bilddatei als Download (Content-Disposition: attachment).
 * Fehler: JSON {"error": "..."} mit 4xx/5xx, ohne interne Details.
 *
 * Decoder-Kette (erste verfuegbare gewinnt):
 *   1. Imagick (PHP-Extension) – dekodiert auch HEIC/RAW/TIFF, soweit die libheif/ufraw-
 *      Delegates auf dem Server installiert sind.
 *   2. ImageMagick-CLI "convert" – gleiches Delegate-Thema.
 *   3. GD – jpeg/png/gif/webp/bmp/avif (kein TIFF/HEIC/RAW).
 *
 * Datenschutz / Härtung:
 *   - Das hochgeladene Bild wird NUR als temporaere Datei in sys_get_temp_dir() abgelegt
 *     und nach der Konvertierung sofort geloescht (auch bei Fehlern). Nichts wird
 *     persistiert, nichts ins Log geschrieben (nur generische Fehlermeldungen).
 *   - Upload-Limit (KONV_MAX_BYTES), Endungs-Allowlist + MIME-Check per finfo.
 *   - Alle Antworten: nosniff, noindex, no-referrer, CSP default-src 'none'.
 *   - Gegenueber foto-konv.html im Browser: DAS BILD VERLAESST HIER DAS GERAET UND WIRD
 *     (kurzzeitig) AUF DEM SERVER VERARBEITET – nur auf eigenem, vertrauenswuerdigem
 *     Hosting einsetzen.
 */

const KONV_MAX_BYTES = 31457280; // 30 MB
// Zielmasse: 8000 px reichen fuer jeden Druck bis A2. Frueher 30000 - damit liess
// sich ein 30-MB-Upload als 30000x30000-Bild (900 Megapixel) ausgeben, das GD/Imagick
// vollstaendig in den Speicher laedt. Zusammen mit KONV_MAX_PIXEL ist das dicht.
const KONV_MAX_DIM = 8000;
// Obergrenze fuer das Quellbild: 40 Megapixel (z. B. 7300x5500). Wird per
// getimagesize() geprueft, BEVOR der Decoder das Bild in den Speicher holt.
const KONV_MAX_PIXEL = 40000000;
// Ratenbegrenzung pro IP: ein Auftrag alle KONV_MIN_ABSTAND Sekunden. Die IP wird
// nicht gespeichert, nur sha256(IP|KONV_SALT) als Dateiname in sys_get_temp_dir().
const KONV_MIN_ABSTAND = 5;
const KONV_SALT = 'foto-konv';
const KONV_INPUT_EXT = [
    'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'tif', 'tiff', 'heic', 'heif',
    'dng', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'orf', 'rw2', 'rwl', 'raf', 'pef', 'srw',
];
const KONV_OUT = ['jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];

function konvHeaders(): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow');
    header('Referrer-Policy: no-referrer');
    header("Content-Security-Policy: default-src 'none'");
}

/**
 * Ratenbegrenzung pro IP. Gibt true zurueck, wenn zu schnell (dann 429).
 * Es wird nichts Persistierendes geschrieben: eine Datei je IP-Hash in
 * sys_get_temp_dir(), die beim naechsten Treffer neu gesetzt wird. IP-Adressen
 * selbst werden nicht gespeichert.
 */
function konvZuSchnell(): bool
{
    $ip = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '';
    if ($ip === '') {
        return false;
    }
    $datei = sys_get_temp_dir() . '/konv-rl-' . hash('sha256', KONV_SALT . '|' . $ip);
    $jetzt = time();
    clearstatcache(true, $datei);
    if (is_file($datei)) {
        $letzte = (int) @filemtime($datei);
        if ($letzte > 0 && ($jetzt - $letzte) < KONV_MIN_ABSTAND) {
            return true;
        }
    }
    @touch($datei);
    return false;
}

function konvFail(int $code, string $msg): void
{
    konvHeaders();
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => $msg], JSON_UNESCAPED_UNICODE);
    exit;
}

function konvUsage(): void
{
    konvHeaders();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode([
        'usage' => 'POST multipart/form-data: file=<image>, format=jpeg|png|webp, w, h (px, nur w = proportional), q (1-100)',
        'input' => KONV_INPUT_EXT,
        'output' => array_keys(KONV_OUT),
        'maxBytes' => KONV_MAX_BYTES,
        'note' => 'Bild wird nur temporaer verarbeitet und sofort geloescht; nichts wird gespeichert.',
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    konvUsage();
}

konvHeaders();
@set_time_limit(30);

if (konvZuSchnell()) {
    header('Retry-After: ' . KONV_MIN_ABSTAND);
    konvFail(429, 'Zu viele Anfragen - bitte einen Moment warten.');
}

if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
    konvFail(400, 'Kein Datei-Upload (Feld "file") erhalten.');
}
$up = $_FILES['file'];
if ($up['error'] !== UPLOAD_ERR_OK) {
    konvFail(400, 'Upload fehlgeschlagen (PHP-Fehlercode ' . (int)$up['error'] . '). Datei evtl. groesser als upload_max_filesize.');
}
if ($up['size'] <= 0 || $up['size'] > KONV_MAX_BYTES) {
    konvFail(413, 'Datei zu gross (max. ' . (int)(KONV_MAX_BYTES / 1048576) . ' MB).');
}
$name = (string)$up['name'];
$ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
if (!in_array($ext, KONV_INPUT_EXT, true)) {
    // Bewusst ohne die hochgeladene Endung: die Antwort soll nichts ueber den
    // Aufbau der Datei verraten.
    konvFail(415, 'Dateityp nicht unterstuetzt.');
}
$finfo = new finfo(FILEINFO_MIME_TYPE);
$mime = (string)$finfo->file($up['tmp_name']);
if (strpos($mime, 'image/') !== 0 && $mime !== 'application/octet-stream') {
    konvFail(415, 'Inhalt ist kein Bild.');
}

// Pixelmenge begrenzen, BEVOR der Decoder das Bild laedt. getimagesize() liest nur
// den Kopf; bei RAW/TIFF/HEIC kann es scheitern - dann greift die Pruefung nicht,
// aber KONV_MAX_BYTES und das Zeitlimit bleiben.
$kopf = @getimagesize($up['tmp_name']);
if (is_array($kopf) && (int) $kopf[0] > 0 && (int) $kopf[1] > 0) {
    if ((int) $kopf[0] * (int) $kopf[1] > KONV_MAX_PIXEL) {
        konvFail(413, 'Bild hat zu viele Bildpunkte (max. ' . (int) (KONV_MAX_PIXEL / 1000000) . ' Megapixel).');
    }
}

$format = isset($_POST['format']) ? strtolower((string)$_POST['format']) : 'jpeg';
if (!isset(KONV_OUT[$format])) {
    konvFail(400, 'Unbekanntes Zielformat: ' . $format);
}
$q = isset($_POST['q']) ? (int)$_POST['q'] : 90;
if ($q < 1 || $q > 100) { $q = 90; }
$w = isset($_POST['w']) ? (int)$_POST['w'] : 0;
$h = isset($_POST['h']) ? (int)$_POST['h'] : 0;
if ($w < 0 || $h < 0 || $w > KONV_MAX_DIM || $h > KONV_MAX_DIM) {
    konvFail(400, 'Ungueltige Zielgroesse (0..' . KONV_MAX_DIM . ' px).');
}

$tmpIn = sys_get_temp_dir() . '/konv_' . bin2hex(random_bytes(8)) . '.' . $ext;
$tmpOut = sys_get_temp_dir() . '/konv_' . bin2hex(random_bytes(8)) . '.' . $format;
if (!move_uploaded_file($up['tmp_name'], $tmpIn)) {
    konvFail(500, 'Temporäre Datei konnte nicht angelegt werden.');
}

function konvCleanup(string $a, string $b): void
{
    if (is_file($a)) { @unlink($a); }
    if (is_file($b)) { @unlink($b); }
}

$ok = false;
$err = 'Konvertierung fehlgeschlagen.';

// 1) Imagick
if (!$ok && extension_loaded('imagick')) {
    try {
        $img = new Imagick($tmpIn);
        $img->setImageFormat($format === 'jpeg' ? 'jpg' : $format);
        if ($w > 0 || $h > 0) {
            $img->resizeImage($w > 0 ? $w : 0, $h > 0 ? $h : 0, Imagick::FILTER_LANCZOS, 1, $w > 0 && $h === 0);
        }
        if ($format !== 'png') {
            $img->setImageCompressionQuality($q);
        }
        $img->writeImage($tmpOut);
        $img->destroy();
        $ok = is_file($tmpOut) && filesize($tmpOut) > 0;
    } catch (Throwable $e) {
        $ok = false;
    }
}

// 2) ImageMagick-CLI
if (!$ok) {
    $bin = trim((string)@shell_exec('command -v convert 2>/dev/null'));
    if ($bin !== '') {
        $args = [$bin, $tmpIn];
        if ($w > 0 || $h > 0) {
            $args[] = '-resize';
            $args[] = ($w > 0 ? $w : '') . 'x' . ($h > 0 ? $h : '');
        }
        if ($format !== 'png') {
            $args[] = '-quality';
            $args[] = (string)$q;
        }
        $args[] = $format . ':' . $tmpOut;
        $cmd = implode(' ', array_map('escapeshellarg', $args));
        @shell_exec($cmd . ' 2>/dev/null');
        $ok = is_file($tmpOut) && filesize($tmpOut) > 0;
    }
}

// 3) GD
if (!$ok && extension_loaded('gd')) {
    $info = @getimagesize($tmpIn);
    $src = @imagecreatefromstring((string)file_get_contents($tmpIn));
    if ($info && $src) {
        $sw = (int)$info[0];
        $sh = (int)$info[1];
        $tw = $w > 0 ? $w : ($h > 0 ? (int)round($sw * $h / $sh) : $sw);
        $th = $h > 0 ? $h : ($w > 0 ? (int)round($sh * $w / $sw) : $sh);
        $tw = max(1, min(KONV_MAX_DIM, $tw));
        $th = max(1, min(KONV_MAX_DIM, $th));
        $dst = imagecreatetruecolor($tw, $th);
        if ($format === 'png' || $format === 'webp') {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
        }
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $tw, $th, $sw, $sh);
        $written = false;
        if ($format === 'jpeg') { $written = imagejpeg($dst, $tmpOut, $q); }
        elseif ($format === 'png') { $written = imagepng($dst, $tmpOut, 6); }
        elseif ($format === 'webp') { $written = imagewebp($dst, $tmpOut, $q); }
        imagedestroy($src);
        imagedestroy($dst);
        $ok = $written && is_file($tmpOut) && filesize($tmpOut) > 0;
        if ($ok) {
            $w = $tw;
            $h = $th;
        }
    } else {
        $err = 'Bildformat wird von GD nicht unterstuetzt (TIFF/HEIC/RAW brauchen Imagick oder ImageMagick auf dem Server).';
    }
}

if (!$ok) {
    konvCleanup($tmpIn, $tmpOut);
    konvFail(422, $err);
}

$base = preg_replace('/[^A-Za-z0-9._-]+/', '-', pathinfo($name, PATHINFO_FILENAME));
if ($base === '' || $base === null) { $base = 'foto'; }
$oinfo = @getimagesize($tmpOut);
$ow = ($oinfo && isset($oinfo[0])) ? (int)$oinfo[0] : $w;
$oh = ($oinfo && isset($oinfo[1])) ? (int)$oinfo[1] : $h;
$outName = $base . '-' . $ow . 'x' . $oh . '.' . ($format === 'jpeg' ? 'jpg' : $format);

header('Content-Type: ' . KONV_OUT[$format]);
header('Content-Disposition: attachment; filename="' . $outName . '"');
header('Content-Length: ' . (string)filesize($tmpOut));
readfile($tmpOut);
konvCleanup($tmpIn, $tmpOut);
