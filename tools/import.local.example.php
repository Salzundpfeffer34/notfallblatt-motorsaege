<?php
/*
 * import.local.example.php – Vorlage fuer die Schreib-Zugangsdaten der Ort-DB.
 *
 * Auf dem Server als private/import.local.php anlegen (empfohlen, ausserhalb des
 * Web-Roots) oder als import.local.php im Docroot – beide stehen in .gitignore:
 *
 *   cp tools/import.local.example.php private/import.local.php
 *   chmod 600 private/import.local.php
 *
 * Gelesen von tools/import-geonames.php (Voll-Import) und tools/import-delta.php
 * (Tagesdelta). DB_HOST/DB_NAME muessen dieselbe Datenbank treffen wie in
 * ort-db.local.php – dort stehen die drei Werte schon, uebernimm sie und setze
 * DB_USER/DB_PASS auf den User mit Schreibrechten (INSERT/DELETE auf orte,
 * beim ersten Voll-Import zusaetzlich ALTER/CREATE).
 *
 * ort-db.php selbst liest weiterhin ort-db.local.php (SELECT-only) – diese Vorlage
 * hier ist nur fuer die Import-Werkzeuge.
 */
define('DB_HOST', 'localhost');
define('DB_NAME', 'DATENBANKNAME');
define('DB_USER', 'SCHREIBUSER');
define('DB_PASS', 'PASSWORT');
