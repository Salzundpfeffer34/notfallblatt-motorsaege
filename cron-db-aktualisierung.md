# Ort-DB per Cron aktualisieren – Runbook

Schritt für Schritt zum Abarbeiten. Alle Befehle sind **eine Zeile** und enthalten **absolute Pfade**; genau so gehören sie in Plesk unter *Websites & Domains → Cron Jobs → Add Task → «Run a command»*.

- Domain-Pfade: `/var/www/vhosts/fotoweb.li/httpdocs` (Docroot), `/var/www/vhosts/fotoweb.li/private` (Daten, ausserhalb des Docroots)
- PHP: `/opt/plesk/php/8.5/bin/php` (**PHP 8.5.13**, so im Panel eingestellt). Das System-PHP `/usr/bin/php` ist **7.2.24** – nicht verwenden.
- Datenbank-Zugang: `private/db-schreiben.local.php` (Schreib-User), **nicht** `db-lesen.local.php` (der ist SELECT-only). Gesucht wird in dieser Reihenfolge: `private/` **ausserhalb** des Docroots, dann `httpdocs/geschuetzt/` (per `.htaccess` gesperrt, frueher `httpdocs/private/`), dann der Docroot – `tools/pruef-db.php` zeigt den **vollen Pfad** der Datei, die tatsächlich benutzt wird. `allCountries.txt` und die Logs liegen in derselben `private/`-Ablage wie im Prüflauf angezeigt.

## Was liegt wo, was macht was, wann läuft was

### Die Bausteine

| Datei | Ort | Was sie macht | Schreibt in die DB | Wann |
|---|---|---|---|---|
| `tools/backfill-alt.sh` | Docroot `/httpdocs/tools/` | zieht `alt`/`alt2`/`alt3` bei **bestehenden** Zeilen nach; merkt den Byte-Offset, unterbrechbar | `UPDATE` auf `alt`, `alt2`, `alt3` | **einmalig** (02:00) |
| `tools/import-geonames.php` | Docroot | Vollimport aus `allCountries.txt`; `--fresh` leert vorher, `--nur-alt` setzt nur die zwei Spalten | `INSERT IGNORE` (bzw. `TRUNCATE` + `INSERT`, bzw. `UPDATE`) | 1. des Monats, 03:00 |
| `tools/import-delta.php` | Docroot | Tagesdelta: lädt `modifications-`/`deletes-<tag>.txt` | `DELETE` + `INSERT` je `geonameid` | täglich, 04:00 |
| `tools/fill-iata.php` | Docroot | IATA-Code aus den AIRP-Namen | `UPDATE` auf `iata` | nach Vollimport/Neuaufbau |
| `tools/fill-dem-etopo1.php` | Docroot | Höhen aus dem ETOPO1-Gitter | schreibt **Patch-Datei** (kein DB-Zugriff) | nach Neuaufbau |
| `tools/rebuild-orte.sh` | Docroot | Neuaufbau inkl. Nacharbeit: `--fresh`, dann `fill-iata`, dann `fill-dem` | `TRUNCATE` + alles oben | **nur Wartungsfenster** |
| `tools/alt-auswahl.php` | Docroot | Hilfsmodul: wählt Alternativnamen, wirft reine Kennungen (`ZRH`) weg, priorisiert gleicher Anfangsbuchstabe → natürliche Schreibweise → lateinische Schrift → kurz vor lang (damit `Zurigo`/`Zirik` nicht dem 240-Zeichen-Budget zum Opfer fallen), hält das Budget ein | – (wird eingebunden) | immer, wenn importiert wird |
| `tools/alt-v2-nachziehen.php` | Docroot | einmaliger Qualitätslauf: Vorzugsnamen je Sprache aus `alternateNamesV2` nach vorne holen | `UPDATE` auf `alt`, `alt2`, `alt3` | **einmalig**, danach nicht mehr |
| `tools/sprachnamen-v2.php` | Docroot | füllt die Sprachspalten `name_de`/`name_fr`/`name_it`/`name_en`/`name_es`/`name_rm` aus `alternateNamesV2`; ohne `--schreiben` nur Trockenlauf | `ALTER TABLE` (Spalten, mit `--index` je Sprache ein Index) + ein `UPDATE` je Sprache | **einmalig**, nach einem `--fresh`-Neuaufbau wiederholen |
| `private/db-schreiben.local.php` | **ausserhalb** des Docroots | Zugangsdaten des **Schreib-Users** | – | Voraussetzung |
| `private/allCountries.txt` | ausserhalb | GeoNames-Volldump (~1,6 GB) | – | Voraussetzung |
| `private/alt.log`, `delta.log`, `import.log`, `rebuild.log` | ausserhalb | Protokolle | – | entstehen beim Laufen |
| `private/.alt-state` | ausserhalb | Fortschritt des Nachlaufs: Byte-Zahl oder `FERTIG` | – | entsteht beim Laufen |

`db-lesen.local.php` (SELECT-User) wird hier **nicht** benutzt – das ist nur für `ort-db.php`, den Web-Endpunkt.

### Die Reihenfolge

1. **Voraussetzungen** (einmalig): Dateien, `private/db-schreiben.local.php`, `allCountries.txt`, PHP 8.5 mit `pdo_mysql`
2. **Trockenlauf** `import-delta.php --dry-run` – prüft Zugangsdatei und Rechte, schreibt keine Daten
3. **Einmalig** `backfill-alt.sh` – füllt `alt`/`alt2`/`alt3` bei allen bestehenden Zeilen
4. **Kontrolle**: Log, `.alt-state`, SQL-Zählung
5. **Dauerbetrieb**: Delta (täglich 04:00) und Vollimport (1. des Monats 03:00) als Cronjobs
6. **Aufräumen**: Einmal-Job löschen, sobald `FERTIG` im Log steht

   Das gilt ausdrücklich auch für `tools/sprachnamen-v2.php` und `tools/alt-v2-nachziehen.php`:
   beide sind **keine Daueraufgaben**. Die Plesk-Aufgabe nach dem Lauf **löschen** – nicht nur
   deaktivieren. Zwei Gründe:
   - Die Bezeichnung in der Aufgabenliste ist irreführend: eine Aufgabe mit `--schreiben` (und
     ohne `--dry-run`) **schreibt wirklich**. Sie legt Spalten an und setzt rund zwei Millionen
     `UPDATE`s ab; bei 5,7 Mio. Zeilen ist die Tabelle während Minuten ausgelastet.
   - Mit `--entpacken` wird bei **jedem** Lauf erneut die 787 MB grosse `alternateNamesV2.txt`
     entpackt (ohne `--behalten` am Ende wieder gelöscht). Das dauert einige Minuten und ist
     reine Verschwendung, wenn die Spalten schon gefüllt sind.

   Ein erneuter Lauf ist nur nötig, wenn die Spalten leer sind – also nach einem `--fresh`-Neuaufbau
   oder wenn eine neue Sprache dazukommt (`--langs de,fr,it,en,es,rm,pt`). Ein Lauf über bereits
   gefüllte Spalten schadet nicht (er schreibt dieselben Werte), kostet aber die genannten Minuten.
   Ob die Spalten gefüllt sind, sagt `tools/pruef-sprachspalten.php` (gefüllte Zeilen je Sprache,
   Indizes, sechs Stichproben).

   Voraussetzung für einen erneuten Lauf: `private/alternateNamesV2.zip` (205 MB) muss noch da sein –
   wird das ZIP gelöscht, endet die Aufgabe mit «Datei fehlt» und schreibt bei jedem Lauf eine
   Fehlermeldung.

Nie gleichzeitig starten: Nachlauf/Vollimport lesen beide die 1,6-GB-Datei und schreiben massenhaft.

## Die drei Jobs im Überblick

| Job | Zeitplan | Befehl | Wirkung |
|---|---|---|---|
| Tagesdelta | `0 4 * * *` | `tools/import-delta.php` | Änderungen/Löschungen von gestern, `DELETE`+`INSERT` je `geonameid` |
| Monats-Import | `0 3 1 * *` | `tools/import-geonames.php --geonames …/allCountries.txt …` | neue Orte aus dem Volldump (`INSERT IGNORE`), bestehende Zeilen bleiben stehen |
| Alt-Nachlauf | einmalig `0 2 * * *` | `/bin/sh …/tools/backfill-alt.sh` | füllt `alt`/`alt2`/`alt3` bei **bestehenden** Zeilen per `UPDATE`, unterbrechbar |

Reihenfolge an einem Monatsersten: 02:00 Nachlauf (falls noch offen) → 03:00 Volldump → 04:00 Delta. Nicht zwei grosse Läufe gleichzeitig starten.

---

## Schritt 0 – Voraussetzungen prüfen

**0.1 Dateien vorhanden**

```
ls -l /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh /var/www/vhosts/fotoweb.li/httpdocs/tools/import-geonames.php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-delta.php /var/www/vhosts/fotoweb.li/httpdocs/tools/alt-auswahl.php
```

Erwartet: vier Zeilen, keine «No such file».

**0.2 Daten und Zugangsdatei**

```
ls -l /var/www/vhosts/fotoweb.li/private/allCountries.txt /var/www/vhosts/fotoweb.li/private/db-schreiben.local.php
```

Erwartet: `allCountries.txt` mit **~1,6 GB** und `db-schreiben.local.php` mit `600`.

**0.3 PHP-Version und Datenbank-Modul**

```
/opt/plesk/php/8.5/bin/php -v
```

```
/opt/plesk/php/8.5/bin/php -m | grep -E '^(pdo_mysql|PDO)$'
```

Erwartet: `PHP 8.5.13` und zwei Zeilen `PDO` / `pdo_mysql`.

**0.4 Gesamtcheck des Nachlaufs** (schreibt nichts)

```
/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh --pruefen
```

Erwartet in **Zeile 2**: `Bereit:  ja …`. Darunter: `PHP: … (PHP 8.5.13)`, `Ext: pdo_mysql OK`, `Syntax: … OK` zweimal, `Quelle: … Bytes`, `State: …`, `Zugang: …`.

Ist Zeile 2 `Bereit: NEIN - Details darunter`, zuerst die genannte Zeile beheben. Erwartet sind ausserdem `Ext: pdo_mysql OK`, `Syntax: … OK` (zweimal) und `DB: OK` – die DB-Zeile kommt aus `tools/pruef-db.php` und prueft Verbindung, Tabelle, die Spalten `alt`/`alt2` und die Schreibrechte (in einer Transaktion, danach zurueckgerollt).

---

## Schritt 1 – Tagesdelta testen (schreibt nichts)

```
/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-delta.php --dry-run
```

Erwartet:

```
Zugangsdatei: db-schreiben.local.php (User …)
alt-Budget: 240 Zeichen (Spalte 255, --alt-max 240)
Delta <datum>: … (--dry-run, nichts geschrieben)
```

Kommt `keine Zugangsdatei gefunden`, fehlt `private/db-schreiben.local.php`.
Kommt `keine Schreibrechte auf orte`, steht dort der SELECT-only-User – dann den Schreib-User eintragen.

## Schritt 2 – Tagesdelta als Cronjob anlegen

Zeitplan: `0 4 * * *`

```
/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-delta.php >> /var/www/vhosts/fotoweb.li/private/delta.log 2>&1
```

Hier ist die Umleitung in Ordnung: `private/` existiert und ist schreibbar. Kontrolle nach dem ersten Lauf:

```
tail -5 /var/www/vhosts/fotoweb.li/private/delta.log
```

## Schritt 3 – `alt`/`alt2`/`alt3` einmalig füllen

Jetzt starten (läuft im Hintergrund weiter, wenn die Panel-Seite schliesst):

```
/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh
```

Oder als Job um 02:00 (nach `FERTIG` wieder löschen), Zeitplan `0 2 * * *`:

```
/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/backfill-alt.sh
```

**Keine Umleitung anhängen** – das Skript schreibt selbst nach `private/alt.log`.

Fortschritt und Abschluss:

```
tail -3 /var/www/vhosts/fotoweb.li/private/alt.log
```

```
cat /var/www/vhosts/fotoweb.li/private/.alt-state
```

- Datei enthält eine **Zahl** → Lauf unterbrochen, einfach nochmal starten (macht an derselben Byte-Position weiter)
- Datei enthält **`FERTIG`** → fertig, Job löschen
- Log endet mit `FERTIG: alt/alt2/alt3 sind bereits nachgezogen` → fertig

Neu starten (z. B. nach einem neuen Volldump):

```
rm /var/www/vhosts/fotoweb.li/private/.alt-state
```

## Schritt 4 – Monats-Import als Cronjob anlegen

Zeitplan: `0 3 1 * *` (jeden 1. um 03:00)

```
/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-geonames.php --geonames /var/www/vhosts/fotoweb.li/private/allCountries.txt --features P,S,H,PASS,PK --min-pop 1 --alt-max 240 >> /var/www/vhosts/fotoweb.li/private/import.log 2>&1
```

Optionaler Zusatz, damit auch die Alt-Namen der bestehenden Zeilen monatlich frisch werden (liest die 1,6 GB ein zweites Mal, nur `UPDATE`). **`--reset` ist Pflicht:** nach einem abgeschlossenen Lauf steht `FERTIG` in der State-Datei, ohne `--reset` beendet sich der Job sofort ohne Arbeit.

```
/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-geonames.php --geonames /var/www/vhosts/fotoweb.li/private/allCountries.txt --nur-alt --alt-max 240 --state /var/www/vhosts/fotoweb.li/private/.alt-state --reset --maxtime 0 >> /var/www/vhosts/fotoweb.li/private/alt.log 2>&1
```

Vorher testen:

```
/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/import-geonames.php --geonames /var/www/vhosts/fotoweb.li/private/allCountries.txt --features P,S,H,PASS,PK --min-pop 1 --alt-max 240 --dry-run
```

## Schritt 5 – Ergebnis in der Datenbank kontrollieren

In phpMyAdmin (deine Datenbank, Tabelle `orte`):

```sql
SELECT COUNT(*) AS orte, SUM(alt IS NOT NULL AND alt <> '') AS mit_alt FROM orte;
```

```sql
SELECT geonameid, name, alt, alt2, alt3 FROM orte WHERE alt <> '' LIMIT 10;
```

```sql
SELECT name, alt FROM orte WHERE geonameid = 2657896;
```

Sinnvolle Erwartung: `mit_alt` wächst nach dem Nachlauf deutlich (die grosse Mehrheit der Orte hat Alternativnamen); `alt2` bleibt meist leer und `alt3` nur bei Orten mit sehr vielen Namen (Zürich, Wien, Rom), weil je Spalte 240 Zeichen zur Verfügung stehen.

In der Suche prüfen: `ort-db.php?q=Zurigo` muss Zürich finden (gesucht wird in `name`, `alt`, `alt2` und `alt3`).

---

## Fehlersuche

| Meldung / Symptom | Ursache | Lösung |
|---|---|---|
| `chrootsh: syntax error near unexpected token '('` | im Feld «Befehl» steht die ganze Aufgabe samt Meldungstext | Feld leeren, nur den Befehl eintragen |
| `cd: too many arguments` | mehrere Zeilen / `\`-Umbrüche im Feld | alles in **eine** Zeile, absolute Pfade, kein `cd` |
| Job endet «nach 1 Sekunde» | Umleitung in ein fehlendes Verzeichnis, falsches PHP, Abbruch in der Vorprüfung | `private/alt.log` bzw. `private/delta.log` lesen; `--pruefen` zeigt die Ursache |
| Job endet nach ~2 Sekunden, im Log steht `SQLSTATE…` / `Access denied` | Datenbankverbindung oder Rechte stimmen nicht | `/opt/plesk/php/8.5/bin/php /var/www/vhosts/fotoweb.li/httpdocs/tools/pruef-db.php` – zeigt Zugangsdatei, Verbindung, Tabelle, Spalten und Schreibrechte in je einer Zeile |
| `Spalten: alt2 fehlt noch - wird beim Lauf angelegt` | Spalte kam mit der Zweispalten-Umstellung; der Import legt sie selbst an | nichts tun, der Lauf erledigt es (Info, kein Fehler) |
| `Spalten: FEHLT - alt2` + `darf nicht ALTER` | User hat kein ALTER-Recht, der Import kann die Spalte nicht anlegen | `ALTER TABLE orte ADD COLUMN alt2 VARCHAR(255) NULL;` in phpMyAdmin ausführen oder dem User ALTER geben |
| `Platzhalter: DB_NAME … nicht ersetzt` / `[1044] Access denied … to database 'HIER_…'` | in `db-schreiben.local.php` stehen noch Vorlagen-Werte (z.B. `HIER_DIE_DB_AUS_db-lesen.local.php`) | `DB_HOST`/`DB_NAME` aus `db-lesen.local.php` übernehmen, `DB_USER`/`DB_PASS` = Schreib-User; Datei mit `chmod 600`, Verzeichnis `700` |
| `keine Zugangsdatei gefunden` | `private/db-schreiben.local.php` fehlt (weder ausserhalb des Docroots noch in `httpdocs/geschuetzt/`) | `cp tools/import.local.example.php /var/www/vhosts/fotoweb.li/private/db-schreiben.local.php`, Daten eintragen, `chmod 600`, Verzeichnis `chmod 700` |
| `keine Schreibrechte auf orte` | in `db-schreiben.local.php` steht der SELECT-only-User | Schreib-User eintragen (nicht die Rollen tauschen) |
| `allCountries.txt fehlt` | Volldump nicht vorhanden | `--pruefen` zeigt den Download-Befehl (`curl` + `unzip` nach `private/`) |
| `pdo_mysql FEHLT` | PHP-Modul nicht geladen | anderes Binary wählen: `ls /opt/plesk/php/`, dann `PHP=/opt/plesk/php/<version>/bin/php` voranstellen |
| `Syntax: … FEHLER` | PHP-Version kann das Skript nicht auswerten | neueres Binary vorgeben (`PHP=…`) |
| Lauf bricht ab, `.alt-state` enthält eine Zahl | Hoster hat den Prozess beendet | Befehl erneut starten, läuft an derselben Stelle weiter |
| `FERTIG: alt/alt2/alt3 sind bereits nachgezogen` statt Arbeit | State-Datei ist auf `FERTIG` | `rm /var/www/vhosts/fotoweb.li/private/.alt-state` |

## Nach dem Durchlauf aufräumen

- Einmal-Job (02:00) löschen, sobald `FERTIG` im Log steht
- Der Monats- und der Delta-Job bleiben dauerhaft
- `private/alt.log`, `delta.log`, `import.log` wachsen langsam; bei Bedarf leeren:
  `: > /var/www/vhosts/fotoweb.li/private/alt.log`

## Variante B – Tabelle komplett neu aufbauen (inkl. Nacharbeit)

Nur nötig, wenn das Schema geändert werden soll oder die Tabelle bewusst «sauber» neu entstehen soll. **Nicht als Cronjob** – jeder Lauf bedeutet Stunden ohne Ortssuche.

Der Schalter dafür ist eingebaut: `--fresh` leert `orte` und liest alles neu ein. Weil der Import die Nacharbeit nicht selbst macht, gibt es dafür ein Skript, das alle drei Schritte hintereinander ausführt:

```
/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/rebuild-orte.sh --pruefen
```

Das zeigt nur den Plan (nichts wird geschrieben): PHP, `allCountries.txt`, ETOPO1-Gitter, `private/` und ob `iata` nachgefüllt wird.

**Vorher: Backup** (phpMyAdmin → deine Datenbank → Tabelle `orte` → Export, SQL/gzip). Ohne Backup gibt es keinen Rückweg.

Dann starten, entweder mit Rückfrage oder mit `--ja`:

```
/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/rebuild-orte.sh
```

```
/bin/sh /var/www/vhosts/fotoweb.li/httpdocs/tools/rebuild-orte.sh --ja
```

Was das Skript tut:

1. `import-geonames.php --fresh` → `TRUNCATE orte`, dann Vollimport (`alt`/`alt2`/`alt3` kommen dabei gleich mit)
2. `fill-iata.php` → IATA-Codes, weil der Import `iata` auf `NULL` setzt
3. `fill-dem-etopo1.php` → schreibt `private/dem-etopo1.patch.sql` (Höhen aus ETOPO1)

**Offene Nacharbeit danach:** den Höhen-Patch einspielen – phpMyAdmin → DB wählen → Tab «SQL»/«Import» → `private/dem-etopo1.patch.sql`. Erst danach sind die verfeinerten Höhen wieder drin.

Optionen: `--ohne-iata`, `--ohne-dem`, `--grid PFAD`, `--ja`; Umgebung `PHP=…`, `GEONAMES=…`, `PRIV=…`, `FEATURES=…`, `MINPOP=…`. Log: `private/rebuild.log`.

Kontrolle wie in Schritt 5 (`SELECT COUNT(*)`, Suche nach `Zurigo`).

Was diese Variante **nicht** löst: sie ersetzt `backfill-alt.sh` nur, indem sie die ganze Tabelle abwirft. Für den reinen `alt`/`alt2`/`alt3`-Nachlauf ist der Weg in Schritt 3 kürzer, ohne Ausfallzeit und ohne Verlust von `iata`/Höhen.

## Warum kein reiner SQL-Befehl genügt

Die Alternativnamen stehen nicht in der Datenbank, sondern nur im GeoNames-Volldump (`allCountries.txt`, ~1,6 GB). Ein `UPDATE orte SET alt = …` kann sie nicht selbst beschaffen – es braucht einen Lauf, der die Datei liest und daraus `UPDATE`-Statements ableitet. Genau das machen die Befehle oben; der Nachlauf setzt dabei ausschliesslich die beiden Spalten und fasst keine anderen Daten an.
