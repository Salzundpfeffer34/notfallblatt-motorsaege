# Sicherheitsprüfung fotoweb.li — 15. Dezember 2026

**Umfang:** Anwendungscode (PHP/JS), Webserver-Konfiguration (`.htaccess`), Git-Historie,
GitHub-Konfiguration, Datenbankzugriff und -rollen.
**Nicht prüfbar von hier:** Plesk-/MySQL-Konfiguration des Hosters, echte Dateirechte auf dem
Server, `SHOW GRANTS`, Server-Logs. Diese Punkte stehen als **manuelle Prüfaufträge** in
Abschnitt 8, damit der Bericht nicht mehr behauptet, als geprüft wurde.

---

## 1. Ergebnis auf einer Seite

**Gesamtbild: solide gebaut, aber eine echte Bombe liegt im Docroot.**

| | Anzahl | Kurz |
|---|---|---|
| 🔴 **HOCH** | 1 | `run-import.php` — öffentlich erreichbarer Endpunkt, der den Vollimport auslöst und mit `?fresh=1` die Tabelle `orte` leert |
| 🟠 **MITTEL** | 6 | Werkzeuge nur durch Root-`.htaccess` geschützt · Bildkonverter ohne Bremse · Pfad-Leak über `?debug` · offene DB-Abfrage ohne Ratenbegrenzung · 33-MB-Dump im öffentlichen Repo · GitHub-Härtung (Branch-Schutz, Dependabot, Pages) |
| 🟡 **NIEDRIG** | 7 | `innerHTML` mit ungesicherten Feldern (heute statisch) · `.import-state` · `expose_php` · Cookie-`secure` hinter Proxy · CSP nur als `<meta>` · Fehlermeldungen im Konverter · `examples/`-ZIP |

**Positiv und ungewöhnlich gut gemacht:** keine Zugangsdatei war **je** in der Git-Historie,
der Web-Endpunkt läuft ausschliesslich mit dem **Lese**-Benutzer, alle Datenbankabfragen sind
vorbereitete Statements, der Zähler speichert **keine** IP-Adressen, und die Schutzregeln der
`.htaccess` sind live wirksam (nachgeprüft, siehe 7).

### Die drei Dinge, die ich heute machen würde

1. **`run-import.php` vom Server löschen** (Befund H1).
2. **`tools/.htaccess` mit `Require all denied`** anlegen (Befund M1) — eine Zeile, wirkt sofort.
3. **Beide DB-Passwörter rotieren** (Befund M7 im Massnahmenplan): sie sind in dieser Sitzung
   mehrfach im Klartext durch den Chat gegangen.

---

## 2. Befundtabelle

| ID | Schwere | Ort | Befund |
|---|---|---|---|
| H1 | 🔴 HOCH | `run-import.php` (Docroot) | Öffentlicher Endpunkt ohne Authentifizierung; `?fresh=1` leert `orte` |
| M1 | 🟠 MITTEL | `tools/` (12 von 17 Werkzeugen) | Kein CLI-Guard; Schutz hängt allein an der Root-`.htaccess` |
| M2 | 🟠 MITTEL | `foto-konv.php` | Unauthentifizierter Konverter, 30 MB, 30000 px, ImageMagick-CLI, kein Rate-Limit |
| M3 | 🟠 MITTEL | `ort-db.php:162` | `?debug=1` nennt den Serverpfad der Zugangsdatei |
| M4 | 🟠 MITTEL | `ort-db.php` | Keine Ratenbegrenzung; `?q=` mit OR-Ketten auf 5,75 Mio. Zeilen |
| M5 | 🟠 MITTEL | `ort-db.sql` (33 MB), `dem-etopo1.patch.sql` (3 MB) | Veralteter Volldump im **öffentlichen** Repo |
| M6 | 🟠 MITTEL | GitHub | Repo public, Pages aktiv, Branch-Schutz/Dependabot/Secret-Scanning nicht gesetzt |
| N1 | 🟡 NIEDRIG | `js/schweizer-orte-usa.js:59` | `innerHTML` mit ungesicherten Feldern (Daten heute statisch) |
| N2 | 🟡 NIEDRIG | `.import-state` (Docroot) | Fortschrittsdatei mit Leserechten im Web |
| N3 | 🟡 NIEDRIG | Hoster | `expose_php` / `X-Powered-By` verrät die PHP-Version |
| N4 | 🟡 NIEDRIG | `preisrechner.php:3` | `secure`-Cookie-Flag hängt an `$_SERVER['HTTPS']` (hinter Proxy ggf. leer) |
| N5 | 🟡 NIEDRIG | alle HTML-Seiten | CSP nur als `<meta>`, nicht als Header (bewusst, dokumentiert) |
| N6 | 🟡 NIEDRIG | `foto-konv.php` | Fehlermeldungen nennen erkannten MIME-Typ und Endung |
| N7 | 🟡 NIEDRIG | `examples/` | `testroute-1000-punkte.zip` öffentlich abrufbar (harmlos) |

**Nachtrag:** Die Befunde H1, M1–M6 und N1, N2, N4, N6 sind am selben Tag im Code behoben worden –
siehe Abschnitt 12 («Umgesetzt») am Ende. Dort steht auch, was nur noch auf dem Server bzw. in
GitHub zu tun ist.

---

## 3. HOCH

### H1 — `run-import.php` ist ein offener Auslöser für den Vollimport

**Datei:** `run-import.php` (liegt im Docroot, also unter `https://fotoweb.li/run-import.php`).

**Was der Code tut:**

```php
define('IMPORT_WEB_TOKEN', 'HIER-LANGES-GEHEIMES-TOKEN-EINTRAGEN');   // Zeile 25
ini_set('display_errors', '1');                                       // Zeile 26
error_reporting(E_ALL);
...
'fresh'   => isset($_GET['fresh']) ? '1' : '',                        // Zeile 41
'token'   => IMPORT_WEB_TOKEN,
```

**Warum das gefährlich ist:** Der Kommentar sagt «Import läuft nur mit `IMPORT_WEB_TOKEN`».
Der Token wird aber **nicht gegen die Anfrage geprüft** — das Skript setzt ihn selbst in `$_GET`
und reicht ihn an `tools/import-geonames.php` weiter. Die Prüfung dort ist damit immer erfüllt.
Jeder Aufruf der URL startet also:

- `https://fotoweb.li/run-import.php` → Import-Paket (40 s) mit dem **Schreib**-Benutzer,
- `…?fresh=1` → **`TRUNCATE TABLE orte`** und Neuaufbau: 5'752'115 Zeilen weg, Wiederherstellung
  nur aus dem letzten Backup,
- `…?nur_alt=1` → Massen-`UPDATE` über alle Zeilen.

Dazu `display_errors=1` auf einem öffentlichen Endpunkt: bei jedem Fehler stehen Pfade,
SQL-Fragmente und Stacktrace im Browser. Ein Scanner, der `/run-import.php` findet, braucht
weder Passwort noch Token.

**Massnahme (Sofort):**
```
rm /var/www/vhosts/fotoweb.li/httpdocs/run-import.php
```
und zusätzlich in der Root-`.htaccess`:
```apache
RedirectMatch 404 ^/run-import\.php$
```
Im Repo sollte die Datei verschwinden — Importe laufen heute als Plesk-Aufgaben
(`tools/import-geonames.php`), der Web-Wrapper ist ein Überbleibsel aus der Zeit vor SSH-Zugang.
**Aufwand:** 2 Minuten. **Restrisiko danach:** keines, es geht keine Funktion verloren.

---

## 4. MITTEL

### M1 — Die Werkzeuge hängen an einer einzigen `.htaccess`-Regel

`tools/` enthält 17 Werkzeuge (plus 2 Vorlagen), darunter `import-postal.php` (TRUNCATE + 1,08 Mio. INSERTs),
`import-geonames.php` (`TRUNCATE`/`ALTER`), `sprachnamen-v2.php` (`ALTER`, ~2 Mio. UPDATEs),
`pruef-db.php` (Schreibprobe). Geschützt sind sie ausschliesslich durch:

```apache
RedirectMatch 404 ^/tools(/|$)
```

Live geprüft: `https://fotoweb.li/tools/db-lesen.example.php` → **404** (Regel greift, gut).
Aber: fällt `mod_rewrite`/`AllowOverride` aus, wird die Regel von einem Proxy nicht angewandt,
oder wird ein Pfad wie `//tools/…` anders normalisiert, dann läuft ein Aufruf im Web-Kontext —
und die Werkzeuge laden den **Schreib**-Benutzer (`db-schreiben.local.php`).

Verschärfend: **12 der 17 Werkzeuge haben keinen CLI-Guard** (die zwei `*.example.php` sind Vorlagen und werden nie ausgeführt).

```
ohne CLI-Guard (12): alt-auswahl.php, delta-parse.php, geo-util.php, fill-iata.php,
                    fill-dem-etopo1.php, import-geonames.php, import-delta.php,
                    import-postal.php, pruef-db.php, test-alt-auswahl.php,
                    test-import-delta.php, update-kurse.php
mit CLI-Guard (5):  alt-v2-nachziehen.php, pruef-dateien.php, pruef-sprachspalten.php,
                    pruef-umgebung.php, sprachnamen-v2.php     (+ counter.php im Docroot)
```

**Massnahme (Sofort, 1 Minute):** `tools/.htaccess` anlegen
```apache
<IfModule mod_authz_core.c>
    Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
</IfModule>
```
**Massnahme (nächster Schritt):** in jede Datei unter `tools/` dieselbe drei Zeilen wie in
`pruef-dateien.php`:
```php
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
```
Damit ist der Schutz doppelt: Webserver **und** Anwendung.

### M2 — `foto-konv.php`: offener Bildkonverter

Grenzen sind gesetzt (`KONV_MAX_BYTES = 31457280` = 30 MB, `KONV_MAX_DIM = 30000`,
Endungs-Allowlist, `finfo`-MIME-Prüfung, temporäre Namen mit `random_bytes`, Aufräumen).

Was fehlt:
- **Kein Rate-Limit** → ein einzelner Client kann die CPU des Pools auslasten.
- **Dekompressionsbomben:** 30 MB Upload dürfen 30000 × 30000 px sein = 900 Megapixel.
  GD/Imagick laden das vollständig in den Speicher (mehrere GB) → FPM-Prozess stirbt,
  im schlimmsten Fall mit OOM für andere Seiten.
- **ImageMagick-CLI auf Fremddateien:** `escapeshellarg` ist korrekt gesetzt (gut!), aber
  ImageMagick selbst ist eine bekannte Angriffsfläche für präparierte Bilddateien.
- `set_time_limit` fehlt.

**Massnahme:**
1. `KONV_MAX_DIM` auf realistische 8000 senken (oder Pixelprodukt prüfen: `$w * $h <= 40 Mio.`).
2. `policy.xml` von ImageMagick prüfen: `rights="none"` für `HTTPS`, `HTTP`, `URL`, `MVG`, `MSL`,
   `EPHEMERAL`, `LABEL`, `TXT`.
3. Ratenbegrenzung analog `counter.php` (Hash der IP + Zeitstempel, kein Klartext).
4. `set_time_limit(30);` am Anfang.

### M3 — `?debug=1` verrät den Pfad der Zugangsdatei

```php
if ($debugVoll || isset($_GET['debug'])) {
    $grund .= ' [Datei: ' . ($zugangDatei === '' ? '(keine)' : $zugangDatei);
```

Der Schalter hängt den **absoluten Serverpfad** an die Fehlermeldung. Ausnutzbar nur bei
Verbindungsfehler, aber es ist genau die Information, die einen Angreifer beim nächsten Schritt
interessiert (Pfad-Disclosure). Bewusster Kompromiss für die Fehlersuche — sollte aber hinter
derselben Bedingung stehen wie Benutzer/Passwortlänge: nur mit `ORT_DB_DEBUG`.

**Massnahme:** `isset($_GET['debug'])` aus der Bedingung entfernen.

### M4 — Keine Ratenbegrenzung auf der Ortssuche

`ort-db.php` hat `Cache-Control: no-store` und keinerlei Throttle. `?q=` sucht über `norm LIKE 'x%'`
(indexiert, gut) **plus** `OR alt LIKE ?` / `alt2` / `alt3` / `iata` / `name_xx` und sortiert mit
`COALESCE`-Ausdrücken. Bei 5'752'115 Zeilen ist das pro Anfrage teuer. Ein einzelner Client kann
damit (a) den DB-Server auslasten und (b) die komplette Ortstabelle seitenweise abschöpfen.

**Massnahme:** Limit pro IP (z. B. 60 Anfragen/Minute, gleiche Technik wie `counter.php`),
`?count=1` für 60 s cachen, `Retry-After` setzen. Für den Scraping-Fall genügt das nicht
vollständig — dagegen hilft nur ein CDN/Proxy mit Quote.

### M5 — 33 MB Dump im öffentlichen Repo

`ort-db.sql` (33 MB, 446'595 Datensätze, **altes** Schema ohne `geonameid`/`alt`/`name_de`) und
`dem-etopo1.patch.sql` (3 MB) liegen im **öffentlichen** Repo. Es sind GeoNames-Daten
(CC BY 4.0) — also kein Geheimnis, und `CREATE DATABASE notfallblatt` nennt nicht den echten
Datenbanknamen (gut). Aber: 36 MB in jeder Clone-Historie, ein veraltetes Schema, das Neue
verwirrt, und über GitHub Pages zusätzlich als Datei abrufbar.

**Massnahme:** aus dem Repo entfernen (`git rm ort-db.sql dem-etopo1.patch.sql`), als
Release-Asset ablegen. Die Historie bleibt belastet — wenn das stört, hilft nur ein
History-Rewrite (nicht empfohlen, kostet alle Klone).

### M6 — GitHub-Härtung

| Punkt | Zustand |
|---|---|
| Sichtbarkeit | **public** (so gewollt — es liegen keine Zugangsdaten drin, siehe Abschnitt 6) |
| GitHub Pages | **aktiv**, Quelle `main` /, HTTPS erzwungen, Build-Status `errored`, Root wird trotzdem ausgeliefert |
| Branch-Schutz `main` | nicht gesetzt (bzw. für das Token nicht lesbar) — Direkt-Push möglich |
| Dependabot / Secret-Scanning | nicht konfiguriert (bei public gratis) |

**Massnahme:** Pages **abschalten** (die Seite läuft auf hosttech; Pages ist nur eine zweite,
ungewollte Kopie inkl. `ort-db.sql` und PHP-Quelltext) — oder, wenn Pages gebraucht wird, eine
`_config.yml` mit `exclude: [tools/, vendor/, lut/, examples/, "*.sql", "*.md", "*.php"]`.
Dazu: Branch-Schutz für `main` (mindestens «Require a pull request»), Dependabot-Alerts und
Secret-Scanning einschalten.

---

## 5. NIEDRIG

| ID | Befund | Massnahme |
|---|---|---|
| N1 | `js/schweizer-orte-usa.js:59` baut Tabellenzellen mit `o.name`, `o.staat`, `o.bezug` **ohne** Escaping per `innerHTML`. Die Daten sind heute ein festes Array in derselben Datei → kein Einspeisepunkt. Latent, sobald die Liste aus JSON/DB kommt. | `escHtml()` wie in `js/bokeh.js:42` verwenden, oder `textContent` je Zelle |
| N2 | `.import-state` im Docroot: existiert nur, solange `run-import.php` läuft; enthält den Zeilen-Offset. Live **403** (geprüft). | verschwindet mit H1 |
| N3 | `X-Powered-By` / `expose_php` verrät die PHP-Version (8.5.13). | `expose_php = Off` in der PHP-Einstellung (Plesk) |
| N4 | `session_set_cookie_params(['secure' => !empty($_SERVER['HTTPS'])])` — hinter einem TLS-Proxy kann `HTTPS` leer sein, dann geht das Cookie ohne `Secure` raus. | zusätzlich `$_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https'` prüfen |
| N5 | CSP steht nur als `<meta>` in den Seiten, nicht als Header. Bewusst (jede Seite hat eigene erlaubte Quellen). | unverändert lassen, ist dokumentiert und begründet |
| N6 | `foto-konv.php` antwortet «Dateityp nicht unterstuetzt: .xyz» und nennt den erkannten MIME. | auf generische Meldung kürzen |
| N7 | `examples/testroute-1000-punkte.zip` öffentlich (Testdaten). | unkritisch, bewusst |

---

## 6. Was bereits gut ist (mit Belegen)

**Zugangsdaten**
- **Keine Zugangsdatei war je in der Historie:** `git log --all --diff-filter=A -- '*local.php'`
  ist leer. Im Baum liegen nur die Vorlagen `tools/db-lesen.example.php` und
  `tools/db-schreiben.example.php` mit den Platzhaltern `DATENBANKNAME` / `LESEUSER` / `PASSWORT`.
- **Datenbankname und Benutzer kommen im Repo nicht vor:** Suche nach `fmueller_` / `fmuller_fot`
  über alle Dateien: 0 Treffer. Damit ist Regel «nie Credentials oder DB-Namen publizieren» erfüllt.
- `.gitignore` deckt `db-lesen.local.php`, `db-schreiben.local.php`, `ort-db.local.php`,
  `import.local.php` sowie `kurse.json`/`kurse.json.tmp` ab; `geschuetzt/*` ist gesperrt bis auf
  `.htaccess`.
- **Rollentrennung funktioniert:** `ort-db.php` lädt ausschliesslich `db-lesen.local.php`
  (Zeile 54). Der öffentliche Endpunkt kann also nicht schreiben, selbst wenn ein Fehler in der
  Abfrage steckt. Nur die CLI-Werkzeuge in `tools/` kennen `db-schreiben.local.php`.

**Datenbankzugriff**
- Durchgehend `PDO::prepare()` + `execute($params)`; `PDO::ATTR_EMULATE_PREPARES => false`
  (echte Server-Prepares, keine clientseitige Quotierung).
- Spaltennamen werden **nie** aus der Eingabe gebaut: sie stammen aus
  `INFORMATION_SCHEMA.COLUMNS` (`ortDbColumns()`), `?lang=fr` wird gegen
  `/^[a-z]{2}$/` und die vorhandene Spalte geprüft.
- `LIKE`-Muster werden escaped (`!`, `%`, `_` → `!!`, `!%`, `!_`) und mit `ESCAPE '!'` benutzt.
- Längen- und Zeichenfilter: `plz` → `[^0-9A-Za-z -]`, max. 12 Zeichen; `q` → Steuerzeichen raus,
  max. 80 Zeichen; `lat`/`lon`/`maxkm` über `is_numeric` + `(float)`.
- Fehlermeldungen nennen **nie** Passwort oder Benutzernamen (nur bei `ORT_DB_DEBUG` die Länge).
- Ausgabe-Header: `nosniff`, `Content-Security-Policy: default-src 'none'`, `no-store`.

**Übrige Web-Endpunkte**
- `counter.php`: IP-Adresse wird **nicht** gespeichert, nur `sha256(COUNTER_KEY|IP)` mit
  Zeitstempel und automatischem Aufräumen (`counterThrottled()`); Dashboard-Zugang über
  `hash_equals`, und ein nicht ersetzter Platzhalter-Key wird **verweigert**
  (`COUNTER_KEY === 'BITTE-EIGENEN-KEY-EINSETZEN'`); Trefferdateien heissen `*.php` und beginnen
  mit `<?php exit; ?>` — selbst ohne `.htaccess` nicht auslesbar; `counterField()` entfernt
  Steuerzeichen und `|`, damit keine Zeilen-/Code-Injection in die Trefferdatei möglich ist.
- `preisrechner.php`: CSRF-Token mit `hash_equals`, `session_regenerate_id(true)` nach POST,
  Cookie `httponly` + `samesite=Lax` + `secure`, CSP mit Nonce, Ausgabe konsequent über
  `e()` = `htmlspecialchars(ENT_QUOTES, UTF-8)`.
- `koordinaten/index.php`: `?q` wird escaped ausgegeben (`$qHtml = htmlspecialchars(...)`),
  `?f` gegen eine Allowlist geprüft.
- `foto-konv.php`: `escapeshellarg` auf jedem Argument, Endungs-Allowlist, `finfo`-Prüfung,
  temporäre Dateien mit `random_bytes`, Aufräumen per `konvCleanup()`.
- Alle PHP-Endpunkte setzen Sicherheits-Header; `counter.php` und die CLI-Werkzeuge haben einen
  CLI-Guard.

**Frontend / Abhängigkeiten**
- Leaflet **1.9.4** lokal unter `vendor/leaflet/` (aktuell); keine externen CDNs, keine fremden
  Schrift- oder Skript-Quellen zur Laufzeit.
- `innerHTML` wird fast überall mit `escHtml()`/`esc()` gefüttert (`js/bokeh.js`, `js/gpx-reduce.js`,
  `js/ort-suche-page.js`, `js/sonne-mond.js`).
- CI ohne `secrets`, nur `actions/checkout` + `actions/setup-node` — kein `pull_request_target`,
  damit kein Fork-Zugriff auf Geheimnisse.
- `robots.txt` hält `counter.php` und `counter-data/` aus den Suchmaschinen.

**Server-Schutz, live nachgeprüft** (Details in Abschnitt 7)

---

## 7. Webserver: was die `.htaccess` wirklich tut (Live-Proben)

| Aufruf | Erwartet | Ergebnis |
|---|---|---|
| `/tools/db-lesen.example.php` | 404 | **404** ✅ |
| `/ort-db.sql` | 403 | **403** ✅ |
| `/counter-data/hits-notfallblatt.php` | 403 / leer | **403** ✅ |
| `/.import-state` | 403 | **403** ✅ |
| `/geschuetzt/kurse.log`, `/geschuetzt/.htaccess` | 404 | **404** ✅ |
| `/kurse.json` | 200 (gewollt, der Rechner braucht sie) | **200** ✅ |
| `/preisrechner.php` | 200, Tageskurs | **200, 0.9321 CHF, 19:19 Uhr** ✅ |
| `https://salzundpfeffer34.github.io/notfallblatt-motorsaege/` | — | **200** — Pages ist aktiv (Befund M6) |

Die Sperren greifen also doppelt: `RedirectMatch 404` in der Root-`.htaccess` **und**
`Require all denied` in `geschuetzt/.htaccess`. Zugangsdaten liegen ausserdem eine Ebene über
`httpdocs` — dort kommt der Webserver nicht heran, auch wenn `.htaccess` einmal nicht gelesen wird.

---

## 8. Datenbank — Rollen, Rechte, Blast Radius

### Aufbau

| Rolle | Datei | Benutzer | darf |
|---|---|---|---|
| Lesen (Web) | `db-lesen.local.php` | `fmuller_fotoweb_ro` | `SELECT` auf `orte`, `plz` |
| Schreiben (CLI) | `db-schreiben.local.php` | `fmuller_fotoli` | `SELECT`, `INSERT`, `UPDATE`, `DELETE`, beim Vollimport zusätzlich `ALTER`/`CREATE` |
| Datenbank | — | — | `fmueller_`, **nur** `localhost` (Hoster bestätigt) |

### Manuell zu prüfen (kann ich von hier nicht)

```sql
SHOW GRANTS FOR 'fmuller_fotoweb_ro'@'localhost';
SHOW GRANTS FOR 'fmuller_fotoli'@'localhost';
SHOW VARIABLES LIKE 'local_infile';
SHOW VARIABLES LIKE 'secure_file_priv';
```

**Soll-Zustand**

- Lese-Benutzer: **nur** `GRANT SELECT ON \`fmueller_\`.* TO 'fmuller_fotoweb_ro'@'localhost'`.
  Nicht vorhanden sein dürfen: `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `ALTER`, `DROP`, `FILE`,
  `PROCESS`, `SUPER`, `GRANT OPTION`.
- Schreib-Benutzer: `SELECT, INSERT, UPDATE, DELETE` (plus `CREATE, ALTER, INDEX, DROP` nur
  solange Vollimporte laufen). Kein `FILE`, kein `SUPER`, kein `GRANT OPTION`.
  Dass `REVOKE` an `CREATE USER` scheitert (frühere Meldung `#1227`), ist **richtig** — der
  Benutzer darf keine Rechte verwalten. Nicht «reparieren», sondern so lassen.
- `local_infile` = `OFF`, `secure_file_priv` gesetzt.

### Blast Radius

- **Lese-Benutzer kompromittiert** → fremde Person kann 5,75 Mio. Ortsnamen lesen. Schaden: gering
  (öffentliche GeoNames-Daten).
- **Schreib-Benutzer kompromittiert** → `DROP`/`TRUNCATE`/Massen-`UPDATE` möglich: die Tabelle ist
  weg. Deshalb ist H1 (Web-Auslöser für den Schreib-Import) der einzige Befund mit 🔴.
- **Server-Account kompromittiert** (Plesk/FTP/SSH) → alles, inklusive beider Dateien. Dagegen
  helfen nur 2FA auf Plesk und GitHub, starke getrennte Passwörter und aktuelle Backups.

### Passwörter

Beide DB-Passwörter sind in dieser Arbeitssitzung **mehrfach im Klartext** durch den Chat
gegangen (Plesk-Ausgaben, Kopien in Nachrichten). Sie müssen als **bekannt** gelten.

**Ablauf (in dieser Reihenfolge, ~5 Minuten, ohne Ausfall):**
1. Plesk → Datenbanken → Benutzer → neues Passwort setzen (Lese-Benutzer).
2. Sofort in `/var/www/vhosts/fotoweb.li/private/db-lesen.local.php` eintragen.
3. `https://fotoweb.li/ort-db.php?version=1` aufrufen — muss `{"version":"…"}` liefern, nicht
   «Access denied 1045».
4. Dasselbe für den Schreib-Benutzer und `db-schreiben.local.php`.
5. `/opt/plesk/php/8.5/bin/php …/tools/pruef-dateien.php` — die Verbindungsprobe bestätigt beides.

### Backups

- Tägliches DB-Backup über Plesk, **ausserhalb** von `httpdocs` ablegen.
- Einmal einen **Restore** in eine Testdatenbank üben — ein ungeprüftes Backup ist kein Backup.
- Vor jedem `--fresh`-Import (H1, `rebuild-orte.sh`) ein Backup ziehen.

---

## 9. Massnahmenplan

### Sofort (heute, ~10 Minuten)

```bash
# 1) Offener Import-Auslöser weg
rm /var/www/vhosts/fotoweb.li/httpdocs/run-import.php

# 2) Werkzeuge zusätzlich auf Webserver-Ebene sperren
printf '<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n    Order allow,deny\n    Deny from all\n</IfModule>\n' \
  > /var/www/vhosts/fotoweb.li/httpdocs/tools/.htaccess
```

Danach prüfen: `https://fotoweb.li/tools/pruef-umgebung.php` muss **404** liefern.

```
# 3) DB-Passwörter rotieren (Abschnitt 8)
```

### Diese Woche

1. **GitHub:** Pages abschalten; Branch-Schutz für `main` (Require PR); Dependabot-Alerts und
   Secret-Scanning einschalten.
2. **`ort-db.sql` + `dem-etopo1.patch.sql`** aus dem Repo ins Release-Asset verschieben.
3. **CLI-Guard** in alle Dateien unter `tools/` (Muster: `pruef-dateien.php`).
4. **`?debug=1`** nur noch mit `ORT_DB_DEBUG` (M3).
5. **`foto-konv.php`**: `KONV_MAX_DIM` senken, Pixelprodukt begrenzen, `set_time_limit(30)`.
6. **`expose_php = Off`** in Plesk.

### Später / bei Gelegenheit

- Ratenbegrenzung für `ort-db.php` (M4).
- `escHtml()` in `js/schweizer-orte-usa.js` (N1).
- `secure`-Erkennung über `X-Forwarded-Proto` (N4).
- 2FA auf Plesk und GitHub einschalten, falls noch nicht aktiv.

---

## 10. Prüfmatrix (Anhang)

| # | Prüfung | Werkzeug | Ergebnis |
|---|---|---|---|
| 1 | Zugangsdateien in der Historie | `git log --all --diff-filter=A -- '*local.php'` | leer → **sauber** |
| 2 | DB-Name/Benutzer im Repo | `grep -rn "fmueller_\|fmuller_fot"` | 0 Treffer → **sauber** |
| 3 | `.gitignore`-Abdeckung | Datei gelesen | vollständig |
| 4 | Wer lädt den Schreib-User | `grep -rln "db-schreiben.local.php"` | nur `tools/` + Doku in `ort-db.php` |
| 5 | Wer lädt den Lese-User | `grep -rln "db-lesen.local.php"` | `ort-db.php` + `tools/` als Rückfall |
| 6 | SQL-Injection | Codeprüfung `prepare`/`execute`, Spaltenherkunft | **keine Lücke gefunden** |
| 7 | Gefährliche Funktionen | `eval/exec/system/unserialize` | nur `shell_exec` in `foto-konv.php` (mit `escapeshellarg`) |
| 8 | Include aus Benutzereingabe | `include $_GET…` | keine Treffer |
| 9 | Superglobal-Nutzung | alle `$_GET/$_POST/$_REQUEST/$_COOKIE` gelesen | alle validiert/allowlisted |
| 10 | XSS (serverseitig) | `htmlspecialchars`/`e()`/`$qHtml` | sauber |
| 11 | XSS (clientseitig) | `innerHTML`-Stellen | 1 latente Stelle (N1) |
| 12 | Sicherheits-Header | `header(…)` in allen PHP | vorhanden, CSP `default-src 'none'` |
| 13 | CLI-Guards | 17 Werkzeuge geprüft | 5 mit, 12 ohne (M1) |
| 14 | `.htaccess` live wirksam | 6 Proben (Abschnitt 7) | **alle sperren** |
| 15 | GitHub Pages | Pages-API + Abruf | **aktiv** (M6) |
| 16 | Repo-Sichtbarkeit | Repo-API | public (gewollt) |
| 17 | CI-Geheimnisse | `.github/workflows/ci.yml` | keine, kein `pull_request_target` |
| 18 | Fremd-Abhängigkeiten | `vendor/leaflet` | 1.9.4, lokal, aktuell |
| 19 | Zähler/Datenschutz | `counter.php` | keine IP-Speicherung, gehasht, `hash_equals` |
| 20 | Session/CSRF | `preisrechner.php` | Token + `regenerate_id` + Cookie-Flags |
| 21 | Grosse Dateien im Repo | `ls -lh` | `ort-db.sql` 33 MB, Patch 3 MB (M5) |
| 22 | Dumps öffentlich abrufbar | `/ort-db.sql` | **403** ✅ |

---

## 11. Wie man diese Prüfung wiederholt

```bash
# Repo aktualisieren
git -C /var/www/vhosts/fotoweb.li/httpdocs pull

# 1) Historie: wurden Zugangsdateien committet?
git -C /var/www/vhosts/fotoweb.li/httpdocs log --all --diff-filter=A -- '*local.php'

# 2) Web-Endpunkte, die es nicht geben darf (alle müssen 404/403 liefern)
for u in tools/pruef-umgebung.php run-import.php ort-db.sql .import-state; do
  printf '%-28s ' "$u"; curl -s -o /dev/null -w '%{http_code}\n' "https://fotoweb.li/$u"
done

# 3) Dateien, Rechte, Versionen, DB-Verbindung - ein Aufruf
/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/pruef-dateien.php

# 4) Datenbankrechte (in phpMyAdmin)
#    SHOW GRANTS FOR 'fmuller_fotoweb_ro'@'localhost';
#    SHOW GRANTS FOR 'fmuller_fotoli'@'localhost';
```

**Empfehlung:** Punkt 2 und 3 als tägliche Plesk-Aufgabe (`0 5 * * *`). Dann fällt auf, wenn ein
Endpunkt zurückkommt oder eine Zugangsdatei verschwindet — statt erst beim nächsten Fehlschlag.

---


## 12. Umgesetzt am 15.12.2026 (Code)

| Befund | Massnahme | Datei |
|---|---|---|
| **H1** | Web-Wrapper **gelöscht**, Import nur noch CLI; `RedirectMatch 404 ^/run-import\.php$` als Netz | `run-import.php` (entfernt), `.htaccess` |
| **M1** | **`tools/.htaccess`** mit `Require all denied` (zweite Ebene, unabhängig von `mod_rewrite`); **CLI-Guard in allen 12 Werkzeugen**, die ihn noch nicht hatten; der Web-Zweig in `import-geonames.php`/`import-delta.php` (`IMPORT_WEB_TOKEN`, `$_GET`-Optionen) ist **entfernt** | `tools/.htaccess`, `tools/*.php` |
| **M2** | `KONV_MAX_DIM` 30000 → **8000**; neu `KONV_MAX_PIXEL` = 40 MP, geprüft per `getimagesize()` **vor** dem Dekodieren; `set_time_limit(30)`; Rate-Limit 1 Auftrag / 5 s pro IP (IP nur als `sha256`); Fehlermeldungen ohne Endung/MIME | `foto-konv.php` |
| **M3** | `?debug=1` verrät den Pfad **nicht mehr** – nur noch `ORT_DB_DEBUG` in der Zugangsdatei | `ort-db.php` |
| **M4** | Rate-Limit **120 Anfragen/Minute** pro IP (429 + `Retry-After`), `?count=1` 60 s aus dem Cache; IP nur als `sha256`, keine Speicherung | `ort-db.php` |
| **M5** | `ort-db.sql` (33 MB) und `dem-etopo1.patch.sql` (3 MB) **aus dem Repo entfernt** und in `.gitignore` (Volldump bleibt Release-Asset) | `.gitignore`, Repo |
| **N1** | `escHtml()` für `name`/`staat`/`bezug` | `js/schweizer-orte-usa.js` |
| **N2** | `FilesMatch` deckt jetzt auch `.import-*`, `.alt-*`, `.datei-*` (Dateien ohne Endung) | `.htaccess` |
| **N4** | `ist_https()` prüft zusätzlich `X-Forwarded-Proto` → Cookie bekommt `Secure` auch hinter dem TLS-Proxy | `preisrechner.php` |
| **N6** | Fehlermeldungen im Konverter nennen weder Endung noch MIME-Typ | `foto-konv.php` |
| **N7** | Kopien wie `run-import.php.alt`, `x.php.bak`, `x.php.orig` werden per `FilesMatch` verweigert – **Umbenennen neutralisiert eine PHP-Datei nicht**: PHP führt den Namen nicht aus, Apache liefert ihn aber als Text aus (Quelltext mit Pfaden lesbar) | `.htaccess` |
| **N8** | **Runbooks waren öffentlich lesbar**: `https://fotoweb.li/cron-db-aktualisierung.md` lieferte den ganzen Text aus (Serverpfade, Werkzeugliste, Aufrufe); `README.md` und `fotopills-vergleich.md` ebenso – und nach dem nächsten Pull auch dieser Bericht mit der Liste der offenen Schwachstellen. Jetzt gesperrt: `.md`, `.markdown`, `README*` (`robots.txt` bleibt erreichbar) | `.htaccess` |

**Neue Versionen** (Kontrolle über `tools/pruef-dateien.php`, Soll-Tabelle ist mitgezogen):

| Datei | Version |
|---|---|
| `ort-db.php` | **2026-12-15.6** |
| `tools/pruef-dateien.php` | **2026-12-15.10** (prüft zusätzlich `.htaccess` und `tools/.htaccess`) |
| `tools/update-kurse.php` | 2026-12-15.5 |
| `tools/import-geonames.php`, `import-delta.php`, `fill-iata.php`, `fill-dem-etopo1.php`, `pruef-db.php` | 2026-12-15.3 |
| `tools/import-postal.php` | 2026-12-15.4 |
| `tools/alt-auswahl.php`, `geo-util.php`, `delta-parse.php`, `test-alt-auswahl.php` | 2026-12-15.2 |
| `tools/test-import-delta.php` | 2026-12-15.3 |

**Tests:** `node tests/run-tests.js` → **ALLE TESTS OK**. Die Zusicherungen wurden mitgezogen
(kein Web-Import, CLI-Guard überall, `tools/.htaccess`, Dumps nicht im Repo, `?debug` gesperrt).

---

## 13. Was jetzt noch offen ist — und nur du machen kannst

### Direkt nach dem `git pull`

```bash
/usr/bin/git -C /var/www/vhosts/fotoweb.li/httpdocs pull
```

Zwei Punkte beachten:

1. **`run-import.php`, `ort-db.sql`, `dem-etopo1.patch.sql` werden vom Pull gelöscht** (waren versioniert).
   Hat der Server eine lokal geänderte Kopie, bricht der Pull ab. Dann vorher:
   `git -C /var/www/vhosts/fotoweb.li/httpdocs checkout -- ort-db.sql dem-etopo1.patch.sql`
2. Der Pull legt **`tools/.htaccess`** an – danach ist `/tools/*` doppelt gesperrt.

**Kontrolle danach (jede Zeile muss stimmen):**

```bash
# Version
curl -s 'https://fotoweb.li/ort-db.php?version=1'          # -> {"version":"2026-12-15.6"}

# gesperrt
curl -s -o /dev/null -w '%{http_code}\n' https://fotoweb.li/tools/pruef-umgebung.php   # 403 oder 404
curl -s -o /dev/null -w '%{http_code}\n' https://fotoweb.li/run-import.php             # 404

# Rechner läuft weiter
curl -s https://fotoweb.li/kurse.json | head -3
```

### Datenbank (5 Minuten)

1. **Beide DB-Passwörter rotieren** (Ablauf in Abschnitt 8) – sie sind in dieser Sitzung im Klartext
   durch den Chat gegangen.
2. `SHOW GRANTS FOR 'fmuller_fotoweb_ro'@'localhost';` und für `fmuller_fotoli` prüfen
   (Soll-Zustand in Abschnitt 8): kein `FILE`, kein `SUPER`, kein `GRANT OPTION`.
3. Backup anlegen und **einmal zurückspielen** (Testdatenbank).

### GitHub (Klickarbeit – die API ist für mich gesperrt)

| Aufgabe | Wo |
|---|---|
| **GitHub Pages abschalten** (die Seite läuft auf hosttech) | Settings → Pages → Source: *None* |
| **Branch-Schutz für `main`**: «Require a pull request before merging» | Settings → Branches |
| **Dependabot-Alerts** und **Secret-Scanning** einschalten | Settings → Code security and analysis |
| **2FA** auf GitHub und Plesk prüfen | Account Settings |

### Hosting/Plesk

| Aufgabe | Wirkung |
|---|---|
| `expose_php = Off` | keine `X-Powered-By`-Version mehr (N3) |
| ImageMagick-`policy.xml`: `rights="none"` für `URL`, `HTTPS`, `MVG`, `MSL`, `EPHEMERAL`, `LABEL`, `TXT` | ImageTragick-Klasse entschärft |
| Tägliche Aufgabe `0 5 * * *` für `tools/pruef-dateien.php` | merkt, wenn eine Datei oder `.htaccess` verschwindet |
| `tools/sprachnamen-v2.php`-Aufgabe löschen | Einmal-Job, siehe PR #444 |

### Was bewusst offen bleibt

- **Kein CSP-Header** für die HTML-Seiten (nur `<meta>` pro Seite) – so gewollt und begründet (N5).
- **Git-Historie** enthält weiterhin `ort-db.sql` (33 MB) in alten Commits. Entfernen würde einen
  History-Rewrite mit neuen Klonen für alle bedeuten – nicht empfohlen: die Daten sind öffentlich
  (GeoNames CC BY 4.0) und enthalten keine Zugangsdaten.
- **Scraping** der Ortsdaten lässt sich mit Bordmitteln nur bremsen, nicht verhindern (M4). Wer es
  ganz dicht will, braucht einen Proxy/CDN mit Quote vor der Domain.

---

*Bericht erstellt am 15.12.2026. Geprüfter Stand: `main` = `107066f`.*
*Grenzen: kein Zugriff auf Plesk, MySQL-Rechte, Server-Logs oder Dateirechte — diese Punkte sind
als manuelle Prüfaufträge formuliert und nicht als erledigt markiert.*
