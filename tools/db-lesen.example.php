<?php
/*
 * db-lesen.local.php - Vorlage fuer die Zugangsdaten mit LESErechten.
 *
 * ROLLE: Lesen. Wird von ort-db.php gelesen (Umkreissuche, Namenssuche, PLZ,
 * count). Der Benutzer braucht ausschliesslich SELECT auf `orte` und `plz`;
 * INSERT/UPDATE/DELETE/CREATE/ALTER gehoeren hier NICHT hinein, auch nicht
 * spaeter "nur schnell". Genau darum heisst die Datei anders als die
 * Schreib-Datei: eine Verwechslung soll beim Namen auffallen und nicht erst
 * beim naechsten Fehler.
 *
 * Auf dem Server anlegen, am besten eine Ebene ueber httpdocs:
 *   /var/www/vhosts/<domain>/private/db-lesen.local.php
 *   cp tools/db-lesen.example.php /var/www/vhosts/<domain>/private/db-lesen.local.php
 *   chmod 640 /var/www/vhosts/<domain>/private/db-lesen.local.php
 *
 * Gesucht wird an drei Stellen, die erste vorhandene Datei gewinnt:
 *   <docroot>/db-lesen.local.php
 *   <docroot>/private/db-lesen.local.php
 *   <docroot>/../private/db-lesen.local.php   (empfohlen: ausserhalb von httpdocs)
 *
 * Die alten Namen import.local.php und ort-db.local.php werden NICHT mehr
 * gelesen. Wer sie noch hat, benennt sie um.
 *
 * Passwort ohne Hochkomma und ohne Backslash waehlen, dann braucht es keine
 * Maskierung. Bei Sonderzeichen den Wert als Nowdoc einsetzen:
 *   define('DB_PASS', <<<'PASS'
 *   passwort mit Hochkomma und Ausrufezeichen
 *   PASS
 *   );
 */
define('DB_HOST', 'localhost');
define('DB_NAME', 'DATENBANKNAME');
define('DB_USER', 'LESEUSER');
define('DB_PASS', 'PASSWORT');
