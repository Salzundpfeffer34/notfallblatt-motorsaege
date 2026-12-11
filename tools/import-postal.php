#!/usr/bin/env php
<?php
/*
 * import-postal.php – GeoNames Postal Codes (allCountries.zip -> allCountries.txt) in Tabelle `plz`.
 * Quelle: https://download.geonames.org/export/zip/allCountries.zip  (CC BY 4.0)
 * Aufruf (Cron/SSH):
 *   curl -L -o private/postal.zip https://download.geonames.org/export/zip/allCountries.zip
 *   cd private && unzip -o postal.zip && rm postal.zip
 *   php httpdocs/tools/import-postal.php --file /var/www/vhosts/fotoweb.li/private/allCountries.txt
 * DB-Zugang: aus ort-db.local.php.
 */
$opts = getopt('', ['file:', 'help']);
if (isset($opts['help']) || empty($opts['file'])) { echo "Aufruf: php import-postal.php --file allCountries.txt\n"; exit(empty($opts['file']) ? 2 : 0); }
$file = $opts['file'];

// Import-/Admin-Credentials bevorzugt aus import.local.php (Admin-User, in .gitignore), sonst ort-db.local.php
if (is_file(__DIR__ . '/../import.local.php')) { require __DIR__ . '/../import.local.php'; }
if (is_file(__DIR__ . '/../ort-db.local.php')) { require __DIR__ . '/../ort-db.local.php'; }
if (!defined('DB_HOST')) { define('DB_HOST', 'localhost'); }
if (!defined('DB_NAME')) { define('DB_NAME', 'notfallblatt'); }
if (!defined('DB_USER')) { define('DB_USER', 'CHANGEME'); }
if (!defined('DB_PASS')) { define('DB_PASS', 'CHANGEME'); }

$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$pdo->exec("CREATE TABLE IF NOT EXISTS plz (
  plz VARCHAR(12) NOT NULL,
  cc CHAR(2) NOT NULL,
  name VARCHAR(200) NOT NULL,
  admin1 VARCHAR(20) NULL,
  lat DECIMAL(9,6) NULL,
  lon DECIMAL(10,6) NULL,
  PRIMARY KEY (plz, cc)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
$pdo->exec('TRUNCATE TABLE plz');
$stmt = $pdo->prepare('INSERT IGNORE INTO plz (plz, cc, name, admin1, lat, lon) VALUES (?,?,?,?,?,?)');
$fh = fopen($file, 'r');
if (!$fh) { fwrite(STDERR, "nicht lesbar: $file\n"); exit(1); }
$pdo->beginTransaction();
$n = 0;
while (($line = fgets($fh)) !== false) {
    $p = explode("\t", rtrim($line, "\n"));
    if (count($p) < 10) { continue; }
    $stmt->execute([$p[0], strtoupper($p[1]), $p[2], $p[5] ?: null, (float) $p[9], (float) $p[10]]);
    if (++$n % 10000 === 0) { $pdo->commit(); $pdo->beginTransaction(); echo "$n…\n"; }
}
$pdo->commit();
fclose($fh);
echo "FERTIG: $n PLZ importiert\n";
