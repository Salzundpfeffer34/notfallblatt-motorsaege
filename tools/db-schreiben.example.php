<?php
/*
 * db-schreiben.local.php - Vorlage fuer die Zugangsdaten MIT Schreibrechten.
 *
 * ROLLE: Schreiben. Nur fuer die Werkzeuge in tools/ (Import, Delta,
 * sprachnamen-v2.php, alt-v2-nachziehen.php, import-postal.php, fill-*.php).
 * Diese Datei niemals von ort-db.php lesen lassen: der Web-Endpunkt ist
 * oeffentlich erreichbar und darf keine Schreibrechte haben.
 *
 * Auf dem Server anlegen, am besten ausserhalb von httpdocs:
 *   /var/www/vhosts/<domain>/private/db-schreiben.local.php
 *   cp tools/db-schreiben.example.php /var/www/vhosts/<domain>/private/db-schreiben.local.php
 *   chmod 600 /var/www/vhosts/<domain>/private/db-schreiben.local.php
 *
 * Die alten Namen import.local.php und ort-db.local.php werden NICHT mehr
 * gelesen. Wer sie noch hat, benennt sie um: import.local.php ->
 * db-schreiben.local.php, ort-db.local.php -> db-lesen.local.php.
 *
 * DB_HOST und DB_NAME muessen dieselbe Datenbank treffen wie in
 * db-lesen.local.php, sonst schreiben die Werkzeuge woandershin.
 * DB_USER/DB_PASS gehoeren dem Benutzer mit INSERT/UPDATE/DELETE auf `orte`
 * (beim Voll-Import zusaetzlich ALTER/CREATE) und auf `plz`.
 */
define('DB_HOST', 'localhost');
define('DB_NAME', 'DATENBANKNAME');
define('DB_USER', 'SCHREIBUSER');
define('DB_PASS', 'PASSWORT');
