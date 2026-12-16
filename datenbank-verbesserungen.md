# Datenbank `orte` — mögliche Verbesserungen

**Stand:** 15. Dezember 2026 · Tabelle `orte`, **5'752'115 Zeilen** · MariaDB auf hosttech/Plesk
**Begleitdokumente:** `cron-db-aktualisierung.md` (Betrieb), `sicherheitsbericht-2026-12-15.md` (Sicherheit)

Hier steht, was beim Aufbau der Ortsdatenbank **liegen geblieben ist**: Tempo, Platz, Datenqualität.
Nichts davon ist ein Sicherheitsproblem, nichts ist dringend — die Seite läuft. Die Liste existiert,
damit die Ideen nicht verloren gehen und man sie später in Ruhe abarbeiten kann.

**Schema:** Die Struktur der Tabelle (CREATE TABLE mit allen 15 Indizes, ohne einen einzigen
Datensatz) steht in [`datenbank/orte-schema.sql`](datenbank/orte-schema.sql) — zum Nachlesen und für
einen Wiederaufbau auf einem neuen Server.

**Keine Zugangsdaten, kein Datenbankname in diesem Dokument.** Wo eine Datenbank nötig ist, steht
`DEINE_DB`; die passenden Werte stehen in `private/db-lesen.local.php` bzw. `private/db-schreiben.local.php`.

**Grundsatz:** Alles, was nur SQL ist, läuft in phpMyAdmin. Alles, was ein Skript braucht, läuft als
Plesk-Aufgabe «PHP-Skript ausführen» oder «Befehl ausführen» — nie im Browser.

---

## 1. Rangliste

| # | Massnahme | wirkt auf | Nutzen | Aufwand | Risiko |
|---|---|---|---|---|---|
| **V1** | `idx_norm` — **war schon vorhanden** (16.12.2026 geprüft) | Namenssuche | – | erledigt | – |
| **V2** | `idx_gh` — **war schon vorhanden** | Umkreissuche | – | erledigt | – |
| **V3** | Suche zweistufig (Code) — **umgesetzt** in `ort-db.php` 2026-12-15.7 | Namenssuche | **hoch** – der Normalfall wird ~100× schneller | erledigt | – |
| **V4** | `FULLTEXT` für `alt`/`alt2`/`alt3` | Teilstringsuche | mittel | 1 Befehl + Wartezeit | Verhalten ändert sich |
| **V5** | Zähler statt `COUNT(*)` | Zähler/Startseite | klein | ~30 Minuten | keins |
| **V6** | `ANALYZE`/`OPTIMIZE` nach dem Import | alles | klein–mittel | 2 Zeilen SQL | Tabelle kurz blockiert |
| **V7** | Spaltentypen straffen | Platz/IO | klein | nur im Wartungsfenster | mittel |
| **V8** | eigene Namenstabelle | alles | hoch, aber teuer | Tage | gross |
| **V9** | `EXPLAIN` + Slow-Query-Log | Messgrundlage | – | Minuten | keins |

Empfehlung in einem Satz: **V1–V3** bringen zusammen praktisch den ganzen Gewinn — und **alle drei
sind erledigt**: V1 und V2 waren bereits angelegt (am 16.12.2026 in `SHOW INDEX` gesehen), V3 ist
seit `ort-db.php` 2026-12-15.7 im Code.
**V4** nur, wenn die Teilstringsuche danach noch zu langsam ist. **V7 und V8** erst, wenn es wirklich klemmt.

---

## 2. Ausgangslage — was die Abfragen wirklich tun

Alles unten ist aus dem Code abgelesen (`ort-db.php`, `tools/import-geonames.php`), nicht geraten.

### Die Tabelle (so legt sie der Import an)

| Spalte | Typ | Bedeutung |
|---|---|---|
| `geonameid` | `INT` | GeoNames-Schlüssel, **UNIQUE** `uq_geonameid` |
| `name` | `VARCHAR(200) NOT NULL` | Hauptname |
| `norm` | `VARCHAR(140)` | suchbarer Name: klein, ohne Akzente |
| `alt`, `alt2`, `alt3` | `VARCHAR(255)` | Alternativnamen, je Spalte 240 Zeichen Budget |
| `iata` | `CHAR(3)` | Flughafen-Code (nur bei Flughäfen) |
| `lat`, `lon` | – | Koordinaten |
| `gh` | `VARCHAR(12)` | Geohash — Vorfilter für die Umkreissuche |
| `cc`, `admin1`, `admin2`, `admin3`\*, `admin4`\* | – | Land, Verwaltungseinheiten (\*Import füllt sie nicht) |
| `pop`, `dem`, `tz`, `feat`, `lastmod` | – | Einwohner, Höhe, Zeitzone, Feature-Code, Änderungsdatum |
| `name_de` … `name_rm` | `VARCHAR(120)` | Sprachspalten (von `tools/sprachnamen-v2.php` gefüllt) |

### Die Abfragen und ihre Indexlage

| Abfrage | Filter | Was MariaDB tut | Index |
|---|---|---|---|
| Namenssuche | `norm LIKE 'zurich%'` | Bereichssuche — **nur mit Index** | **`idx_norm` legt kein Skript an** |
| Namenssuche | `alt LIKE '%zurigo%'` (3×) | **Vollscan** über 5,75 Mio. Zeilen, immer | keiner möglich (führendes `%`) |
| IATA | `iata = 'ZRH'` | Index-Treffer | `idx_iata` (wird angelegt) |
| Umkreissuche | `gh LIKE 'u0m%'` | Bereichssuche | **`idx_gh` legt kein Skript an** |
| Umkreis (Fallback) | `lat BETWEEN … AND lon BETWEEN …` | Bereich | `idx_lat`/`idx_lon` (zu prüfen) |
| Sprache | `name_fr LIKE 'zurich%'` | Bereich | `idx_name_fr` (nur mit `--index`) |
| Zähler | `SELECT COUNT(*)` | zählt alles | 60-Sekunden-Cache in `ort-db.php` |
| PLZ | `plz LIKE '80%'` | Bereich | Index auf `plz` prüfen |
| Delta | `WHERE geonameid = ?` | eindeutig | `uq_geonameid` |

**Der Knackpunkt (bis 15.12.2026):** Die Suche war **eine** Abfrage mit `OR` über `norm`, `alt`, `alt2`,
`alt3`, `iata` und die Sprachspalte. Das `OR` mit drei `%…%`-Bedingungen zwingt MariaDB zum Vollscan
über alle 5,75 Mio. Zeilen — **auch dann**, wenn `norm` über den Index längst zwölf Treffer hatte.
Der schnelle Weg wurde vom langsamen mitgezogen.

**Behoben in `ort-db.php` 2026-12-15.7** (Massnahme V3): Der Vollscan läuft jetzt nur noch als
Rückfall, wenn die indexierte Stufe zu wenig liefert. Der Index dafür ist vorhanden — **V1**.

### Messung vom 16.12.2026 (phpMyAdmin, echter Server)

`SHOW INDEX FROM orte` zeigt: `PRIMARY`, `uq_geonameid`, `idx_cc`, **`idx_norm`** (norm),
**`idx_gh`** (gh), `idx_lat`, `idx_lon`, `idx_geonameid`, `idx_iata` und alle sechs
`idx_name_xx` — **es fehlt kein Index**. Damit war der Verdacht widerlegt, kein Skript lege
`idx_norm` an; er wurde von Hand angelegt.

Die Stufe-1-Abfrage aus `ort-db.php` (25 Zeilen, Stichwort «zurich»):

```sql
SELECT name FROM orte WHERE norm LIKE 'zurich%' ORDER BY (norm = 'zurich') DESC, pop DESC, name LIMIT 25;
```

| Kennzahl | Wert |
|---|---|
| Dauer | **0,0037 s** (3,7 ms) |
| `EXPLAIN` | `type=range`, `key=idx_norm`, `key_len=563`, `rows=399`, `Using index condition; Using filesort` |
| Reihenfolge | Zürich zuerst, dann Zurich (NL/US/US/ZA), dann die Stadtkreise |

Also: **399 Zeilen statt 5 657 667**, und `range` statt `ALL`. Das `Using filesort` sortiert nur
diese 399 Zeilen und kostet Mikrosekunden.

#### Was in der Index-Liste auffällt (Kleinigkeiten, kein Handlungsbedarf)

- **`idx_geonameid` ist doppelt:** `uq_geonameid` deckt dieselbe Spalte bereits ab. Löschen spart
  Schreibkosten beim Import: `ALTER TABLE orte DROP INDEX idx_geonameid;`
- **`idx_norm` liegt über die ganze Spalte** (`key_len=563` heisst: 140 Zeichen utf8mb4 plus
  Verwaltung). Ein Präfix-Index `norm(24)` wäre rund fünfmal kleiner und für `LIKE 'zurich%'`
  gleich schnell — lohnt sich nur, wenn Indexgrösse oder Schreiblast stören. Umbau:
  `ALTER TABLE orte DROP INDEX idx_norm, ADD INDEX idx_norm (norm(24));`
- **`idx_lat` und `idx_lon` einzeln** helfen dem Bounding-Box-Rückfall kaum (zwei Bereiche auf zwei
  Indizes); der Weg über `gh` ist der schnellere. Sie schaden aber auch nicht.

---

## 3. Prüfen, was wirklich steht

> **Ergebnis vorweg (16.12.2026):** Alles vorhanden, nichts zu tun — die Messwerte stehen in
> Abschnitt 2. Die folgenden Befehle sind der Weg, wie man das jederzeit nachprüft.

**Am schnellsten mit dem Messwerkzeug** (ein Befehl, eine Ausgabe, echte Millisekunden):

```
/opt/plesk/php/8.5/bin/php /var/www/vhosts/<domain>/httpdocs/tools/pruef-index.php
```

Es liest nur (SELECT/SHOW/EXPLAIN, Lese-Benutzer genügt) und zeigt: Engine und Grösse, alle Indizes
mit Präfixlänge und Kardinalität, den Soll-Abgleich (`idx_norm`, `idx_gh`, `uq_geonameid`,
`idx_iata`, `idx_name_xx`), `EXPLAIN` und Zeitmessung für die heissen Abfragen — und am Ende
**die kopierfertigen `ALTER TABLE`-Befehle** für alles, was fehlt. Exit-Code 1, solange etwas fehlt.

Optionen: `--q=zurigo` (Stichwort) · `--laeufe=2` (Wiederholungen, Standard 2) ·
`--limit=15` (Zeitlimit je Abfrage in Sekunden) · `--vollscan` (auch die `alt`-Teilstringsuche
messen — ohne Index dauert die, darum ist sie standardmässig aus).

> **Lehre aus dem 16.12.2026:** Die erste Fassung mass mit 5/5/3 Läufen ohne Zeitlimit und lief
> auf dem Server **über 15 Minuten**, weil beide Indizes fehlten und jeder Lauf die ganze Tabelle
> las. Jetzt: 2 Läufe, 15 Sekunden Limit (`max_statement_time`), kein Vollscan ohne `--vollscan`.
> Ein Lauf, der ins Limit läuft, ist selbst der Befund: **kein Index**. Wenn es schnell gehen muss:
> `--laeufe=1 --limit=5`.

Dieselbe Prüfung von Hand, vier Zeilen in phpMyAdmin (Tab «SQL»):

```sql
SHOW INDEX FROM orte;
```

```sql
SHOW TABLE STATUS LIKE 'orte'\G
```

```sql
SELECT MAX(CHAR_LENGTH(norm)) AS norm_max, MAX(CHAR_LENGTH(gh)) AS gh_max FROM orte;
```

```sql
EXPLAIN SELECT name FROM orte WHERE norm LIKE 'zurich%' LIMIT 10;
```

**Soll-Liste bei `SHOW INDEX`:** `uq_geonameid`, `idx_geonameid`, `idx_iata`, `idx_gh`, `idx_norm`
und je gefüllter Sprache `idx_name_de`, `idx_name_fr`, `idx_name_it`, `idx_name_en`, `idx_name_es`,
`idx_name_rm`.

- Fehlt `idx_norm` → **V1**.
- Fehlt `idx_gh` → **V2**.
- Steht bei `EXPLAIN` in der Spalte `type` ein `ALL` und bei `rows` rund 5,7 Mio. → der Index fehlt
  oder wird nicht benutzt; genau das ist der Grund für **V1**.
- `Engine` bei `SHOW TABLE STATUS`: muss `InnoDB` sein, sonst ist **V4** nicht möglich.

---

## 4. Die Massnahmen im Detail

### V1 — `idx_norm` anlegen  ✅ **vorhanden**

**Warum:** Die Suche beginnt mit `norm LIKE 'zurich%'`. Ohne Index ist das ein Vollscan; mit Index
sind es wenige Zeilen. Das ist die billigste Verbesserung überhaupt.

**Wie** (phpMyAdmin, SQL):

```sql
ALTER TABLE orte ADD INDEX idx_norm (norm(24));
```

**Vorher und nachher messen:** `tools/pruef-index.php` (Abschnitt 3) zeigt für die Stufe-1-Abfrage
`type=` und die Millisekunden. Vor dem `ALTER` steht dort `type=ALL` (Vollscan), nach dem `ALTER`
`key=idx_norm` und eine Zahl, die zwei- bis dreistellig ist statt vierstellig.

**Warum nur 24 Zeichen?** Ein Index über die ganzen 140 Zeichen würde bei utf8mb4 rund 3 GB belegen.
Für eine Präfixsuche genügen 24 Zeichen: `LIKE 'zurich%'` kann damit eingegrenzt werden, und der
Index bleibt bei wenigen hundert MB. Wer mehr will, nimmt 40 — dann wird er deutlich grösser.

**Dauer:** einige Minuten bei 5,75 Mio. Zeilen. Die Tabelle bleibt dabei lesbar (InnoDB baut
Sekundärindizes online). Platz vorher prüfen: `SHOW TABLE STATUS` → `Data_length` + `Index_length`.

**Prüfung:** `EXPLAIN` wie in Abschnitt 3 — `key` muss `idx_norm` nennen.

**Rückweg:** `ALTER TABLE orte DROP INDEX idx_norm;`

---

### V2 — `idx_gh` prüfen bzw. anlegen  ✅ **vorhanden**

**Warum:** Die Umkreissuche (`ort-db.php?lat=…&lon=…&maxkm=…`, von `sonne-mond.html` bei jedem
gesetzten Ort benutzt) filtert zuerst über den Geohash-Präfix. Ohne Index ist auch das ein Vollscan.

```sql
ALTER TABLE orte ADD INDEX idx_gh (gh(6));
```

**Prüfung:** `tools/pruef-index.php` (Abschnitt 3) oder von Hand:
`EXPLAIN SELECT name FROM orte WHERE gh LIKE 'u0m%';` → `key: idx_gh`.

**Rückweg:** `ALTER TABLE orte DROP INDEX idx_gh;`

---

### V3 — Die Suche zweistufig machen (Code, kein Schema)

**Warum:** Das ist die Massnahme mit dem grössten Effekt für die Nutzer. Der Normalfall — jemand
tippt «Zür», «Zuri», «Zurich» — braucht die drei `%…%`-Vergleiche überhaupt nicht.

**Heute:** eine Abfrage, `OR` über alles (siehe Abschnitt 2) → immer Vollscan.

**Vorschlag:**

1. **Erste Stufe** (schnell, Index): `WHERE norm LIKE 'zurich%'` plus die Sprachspalte
   `name_fr LIKE 'zurich%'`, `ORDER BY … LIMIT 10`. Das sind Millisekunden.
2. **Zweite Stufe** (langsam, aber nur im Ausnahmefall): nur wenn Stufe 1 **weniger als 10 Treffer**
   liefert, zusätzlich über `alt`/`alt2`/`alt3` und `iata` suchen und die Ergebnisse hinter die der
   ersten Stufe hängen.

Damit bleibt «Zirik», «Zurigo» oder «ZRH» auffindbar (diese Namen stehen nur in `alt`), aber die
teure Abfrage läuft nur noch bei exotischen Eingaben statt bei jedem Tastendruck.

**Zusätzlich sinnvoll:** Die Treffer der ersten Stufe dürfen nicht durch `LIMIT 10` abgeschnitten
werden, bevor die zweite Stufe entscheidet — also in Stufe 1 mit `LIMIT 10` arbeiten und die
Zusammenführung erst danach begrenzen.

**Aufwand/Risiko:** eine Funktion in `ort-db.php` (die Stelle mit `$hasNorm`), etwa eine Stunde
inklusive Tests. Die Daten selbst werden nicht angefasst. Pflicht: Stichproben `zurigo`, `zirik`,
`zurich`, `zrh`, `wien`, `munich` vorher/nachher vergleichen — die Trefferliste darf sich nicht
verschlechtern, nur schneller werden.

**Reihenfolge:** erst V1 (sonst bringt die erste Stufe nichts), dann V3.

**Umgesetzt am 15.12.2026 in `ort-db.php` 2026-12-15.7.** So sieht es jetzt aus:

| Stufe | Abfrage | Kosten | Läuft |
|---|---|---|---|
| 1 | `norm LIKE 'zurich%'` (+ Sprachspalte), `ORDER BY (norm = ?) DESC, pop DESC LIMIT 25` — exakte Treffer zuerst | Bereichsscan über `idx_norm` | immer |
| 1b | `iata = 'ZRH'` | Index | immer (eigener Zugriff) |
| 2 | die alte OR-Abfrage über `alt`/`alt2`/`alt3` (= Vollscan) | teuer | **nur wenn Stufe 1 weniger als 10 Treffer hat und kein IATA-Code exakt gepasst hat** |
| 3 | erste drei Zeichen + Levenshtein in PHP | Bereichsscan | nur wenn 1 und 2 leer bleiben |

Danach werden die Treffer nach `geonameid` entdoppelt, in PHP bewertet (`ortDbTrefferWert`:
exakter Name 1000 > IATA 900 > exakter Sprachtreffer 880 > **exakter Alternativname 860** >
Präfix 800 > Wortanfang 700 > Teilstring im Namen 600 > Teilstring in `alt*` 500 > Tippfehler 450,
dazu bis 120 Punkte nach Einwohnerzahl und 100 nach Nähe) und auf 10 gekürzt.

### Live-Test vom 16.12.2026 (`2026-12-15.7`, nach dem Merge von #450)

| Aufruf | Ergebnis | Urteil |
|---|---|---|
| `?q=zurich` | Zürich (CH) zuerst, danach die Stadtkreise | gut |
| `?q=zurigo` | Zurigo (IT) vor Zürich (über `alt` gefunden) | gut |
| `?q=zirik` | Zirikan, Zirike Bulake, Zirikla — **Zürich erst an 4. Stelle** | Nachbesserung |
| `?q=zrh` | 1 Treffer: Zurich Airport, `iata: ZRH`, ohne Vollscan | sehr gut |
| `?q=zurihc` | Zürich zuerst (Tippfehler-Stufe) | gut |

Zwei Dinge sind daraus nachgebessert worden (`2026-12-15.8`):

1. **`?q=zurich` verlor „Zurich/Kansas“**: Stufe 1 sortierte nur nach Einwohnerzahl, und der
   kleine exakte Treffer fiel hinter das `LIMIT 25` der Zürcher Stadtkreise. Jetzt steht
   `ORDER BY (norm = ?) DESC` davor — exakte Namen zuerst, dann der Rest nach Einwohnern.
2. **`?q=zirik` zeigte fremde Orte vor Zürich**: „Zirik“ ist ein echter Alternativname von
   Zürich, ging aber als einfacher Teilstring (500) gegen den Präfix von „Zirikan“ (800) unter.
   Ein **exakt passender Alternativname** zählt jetzt 860 — stärker als ein Präfix eines fremden
   Ortes, schwächer als ein exakter Hauptname oder ein Sprachtreffer.

**Damit ist V1 die einzige verbleibende Voraussetzung:** ohne `idx_norm` ist auch Stufe 1 ein
Vollscan – die Suche funktioniert dann zwar richtig, bleibt aber langsam.

---

### V4 — `FULLTEXT` für die Alternativnamen

**Warum:** Wenn auch die Teilstringsuche schnell werden soll (`%urigo%`, also Treffer mitten im
Wort), hilft nur ein Volltextindex. Er ist die Alternative zu V3 — beides zusammen ist möglich, aber
meist nicht nötig.

```sql
ALTER TABLE orte ADD FULLTEXT INDEX ft_alt (alt, alt2, alt3);
```

Abfrage dann so:

```sql
SELECT name, alt FROM orte
 WHERE MATCH (alt, alt2, alt3) AGAINST ('+zurigo*' IN BOOLEAN MODE)
 LIMIT 10;
```

**Grenzen — ehrlich aufgezählt, weil sie den Nutzen schmälern:**

- Wörter unter **3 Zeichen** werden nicht indexiert (`innodb_ft_min_token_size`). «Ulm» geht,
  «Aa» nicht. Die Einstellung ist serverseitig und auf Shared Hosting nicht änderbar.
- Satzzeichen trennen Wörter: «St. Gallen» wird zu «st» + «gallen», «l'Aldosa» zu «l» + «aldosa».
- Der `*` wirkt nur **am Wortende**: `+zurigo*` findet «Zurigo» und «Zurigon», aber `+urigo*`
  findet nichts. Die heutige `LIKE '%…%'`-Suche findet auch Treffer mitten im Wort — das ginge verloren.
- Der Index braucht mehrere hundert MB und einige Minuten Bauzeit.
- Nur **InnoDB**, MariaDB ≥ 10.0.5. Vorher `Engine` prüfen (Abschnitt 3).

**Rückweg:** `ALTER TABLE orte DROP INDEX ft_alt;`

---

### V5 — Zähler statt `COUNT(*)`

**Warum:** `ort-db.php?count=1` macht `SELECT COUNT(*) FROM orte`. InnoDB zählt dafür den Index
durch — bei 5,75 Mio. Zeilen knapp eine Sekunde. Heute ist das mit einem 60-Sekunden-Cache
abgefedert; das genügt meist. Wer es ganz ohne Rechnen will:

```sql
CREATE TABLE IF NOT EXISTS orte_meta (
  k VARCHAR(32) NOT NULL PRIMARY KEY,
  v BIGINT NULL
);
```

Am Ende von `tools/import-geonames.php` (und nach dem Delta, wenn sich die Zahl ändern kann):

```sql
INSERT INTO orte_meta (k, v) VALUES ('anzahl', (SELECT COUNT(*) FROM orte))
  ON DUPLICATE KEY UPDATE v = VALUES(v);
```

Danach liest `ort-db.php` `SELECT v FROM orte_meta WHERE k = 'anzahl'`. Der Lese-Benutzer braucht
dafür `SELECT` auf `orte_meta` — eine zusätzliche Freigabe, die gut überlegt sein will. **Deshalb:
nur machen, wenn der Zähler wirklich stört.**

---

### V6 — Nach jedem Import `ANALYZE`, nach `--fresh` auch `OPTIMIZE`

```sql
ANALYZE TABLE orte;
```

```sql
OPTIMIZE TABLE orte;
```

**Warum:** Nach `TRUNCATE` + Massen-`INSERT` (also nach `rebuild-orte.sh --fresh`) sind die
Statistiken veraltet — der Optimierer wählt dann falsche Indizes, und die Suche wird langsam, ohne
dass sich am Code etwas geändert hat. `OPTIMIZE` gibt ausserdem den Platz gelöschter Zeilen zurück.

**Wann:** `ANALYZE` ist billig (Sekunden) und darf nach jedem Vollimport laufen. `OPTIMIZE` baut die
Tabelle neu, braucht Platz in Tabellengrösse und blockiert sie eine Weile → **nur im Wartungsfenster**,
nie während der Nachtjobs.

---

### V7 — Spaltentypen straffen (nur mit `--fresh`-Neuaufbau)

Jedes Byte pro Zeile zählt bei 5,75 Mio. Zeilen. Vorschläge, vorher mit `SELECT MAX(…)` prüfen:

| Spalte | heute | Vorschlag | Begründung |
|---|---|---|---|
| `dem` | Typ prüfen (`INT`?) | `SMALLINT` | Höhen liegen zwischen −9999 und 8848 → `SMALLINT` reicht, halbiert die Spalte |
| `gh` | `VARCHAR(12)` | `CHAR(6)` | der Code fragt höchstens 5 Zeichen Präfix ab (`SELECT MAX(CHAR_LENGTH(gh))`) |
| `admin3`, `admin4` | `VARCHAR(20)` | weglassen, wenn unbenutzt | der Import füllt sie nicht |
| `norm` | `VARCHAR(140)` | `VARCHAR(100)` | nur wenn `MAX(CHAR_LENGTH(norm))` es zulässt |
| `name` | `VARCHAR(200)` | bleibt | längster Ortsname der Welt braucht das |
| `alt2`, `alt3` | `VARCHAR(255)` | bleiben | 240-Zeichen-Budget, siehe `tools/alt-auswahl.php` |

**Wichtig:** `ALTER TABLE` auf einer gefüllten 5,75-Mio.-Tabelle kopiert die Tabelle und dauert lange.
**Nur zusammen mit einem `--fresh`-Neuaufbau machen** — dann ist die Tabelle leer, das `ALTER` ist in
Sekunden fertig, und der Import schreibt gleich ins neue Schema. Also: Typen zuerst in
`tools/import-geonames.php` (die `MODIFY`-Zeilen) ändern, dann neu aufbauen.

---

### V8 — Eigene Namenstabelle (nur wenn V1–V4 nicht reichen)

Die saubere Lösung wäre, die Komma-Listen in `alt`/`alt2`/`alt3` aufzulösen:

```sql
CREATE TABLE ortsname (
  geonameid INT NOT NULL,
  name      VARCHAR(200) NOT NULL,
  norm      VARCHAR(200) NOT NULL,
  lang      CHAR(2) NULL,
  prio      TINYINT NOT NULL DEFAULT 5,
  KEY idx_ortsname_norm (norm(24)),
  KEY idx_ortsname_geo (geonameid)
);
```

Eine Zeile pro Name statt drei Listen-Spalten. Vorteile: Suche über einen Index, Sortierung nach
Sprache/Vorzug, keine 255-Zeichen-Grenze mehr. Nachteile: Die Tabelle wächst auf ein Vielfaches
(ca. 15–20 Mio. Zeilen), der Import wird umgebaut, `ort-db.php` muss die Ergebnisse wieder
zusammensetzen — **Tage Arbeit, neue Fehlerquelle**.

**Empfehlung: jetzt nicht.** Erst messen, ob V1–V4 genügen. Wenn die Suche danach im Millisekunden-
bereich liegt, löst V8 ein Problem, das niemand mehr hat.

---

### V9 — Messen statt raten

- `EXPLAIN` vor jede Optimierung (Abschnitt 3) — es zeigt, ob der Index benutzt wird.
- Während einer langsamen Suche: `SHOW FULL PROCESSLIST;` — dort steht die laufende Abfrage mit
  ihrem Zustand.
- Slow-Query-Log: auf Shared Hosting meist Sache des Hosters. Bei hosttech anfragen, ob es für die
  Datenbank aktiviert werden kann — sonst bleibt nur das Messen mit `EXPLAIN` und die Uhr.

---

## 5. Reihenfolge (so abarbeiten)

| Schritt | Massnahme | Wo | Dauer | Bemerkung |
|---|---|---|---|---|
| 1 | Abschnitt 3: `SHOW INDEX`, `SHOW TABLE STATUS`, `EXPLAIN` | phpMyAdmin | 2 Min. | Stand fotografieren, bevor etwas geändert wird |
| 2 | ~~**V1** `idx_norm`~~ | – | – | **war schon da** (16.12.2026) |
| 3 | ~~**V2** `idx_gh`~~ | – | – | **war schon da** |
| 4 | Suche von Hand prüfen | Browser | 2 Min. | `?q=zurich`, `?q=zurigo`, `?q=zirik`, `?lat=47.37&lon=8.54&maxkm=20` |
| 5 | ~~**V3** zweistufige Suche~~ | – | – | **erledigt** (2026-12-15.7) – wirkt ab V1 |
| 6 | **V6** `ANALYZE` in den Import einhängen | Plesk-Aufgabe | Minuten | nach dem nächsten Vollimport |
| 7 | **V4** nur falls die Teilstringsuche noch stört | phpMyAdmin | Minuten + Bauzeit | Verhalten ändert sich, siehe Grenzen |
| 8 | **V7** beim nächsten `--fresh`-Neuaufbau | Code + Wartungsfenster | – | nie nebenbei |

**V5** und **V8** sind Rückfallpositionen: nur anfassen, wenn der Zähler stört bzw. die Suche trotz
V1–V4 zu langsam bleibt.

---

## 6. Was ich nicht empfehle

- **Index auf `alt`, `alt2`, `alt3`.** Für `LIKE '%…%'` kann MariaDB ihn nicht nutzen. Er kostet
  mehrere hundert MB und bringt exakt null.
- **Partitionierung der Tabelle.** Bei 5,75 Mio. Zeilen und einer Abfrageart ist der Verwaltungs-
  aufwand grösser als der Gewinn, und die Suche über `alt` wird davon nicht schneller.
- **Wechsel auf MyISAM.** Kein Crash-Schutz, dafür ein paar Millisekunden beim Zählen — schlechter
  Tausch. Wenn etwas klemmt, dann InnoDB behalten und die Puffer-Einstellungen beim Hoster erfragen.
- **History-Rewrite wegen `ort-db.sql`.** Die Datei steckt in alten Commits, enthält aber nur
  GeoNames-Daten (CC BY 4.0) und keine Zugangsdaten. Ein Rewrite würde alle Klone neu brauchen —
  kein Gegenwert.
- **Teilstringsuche über einen externen Dienst.** Damit gäbe man die Ortsdaten aus der Hand und
  hätte eine Netzabhängigkeit mehr, für ein Problem, das V1–V4 lokal löst.

---

## 7. Was ich von hier nicht sehen kann

Damit niemand diese Liste für geprüft hält, was sie nicht ist:

- **ob `idx_norm` und `idx_gh` live stehen** — kein Skript legt sie an, also wurden sie entweder von
  Hand angelegt oder fehlen (Abschnitt 3 klärt es),
- **die Engine** der Tabelle (InnoDB/MyISAM) — entscheidet über V4,
- **Tabellengrösse und freier Platz** — entscheidet, ob `OPTIMIZE` und `FULLTEXT` überhaupt Platz haben,
- **`innodb_buffer_pool_size`** und andere Server-Einstellungen (Shared Hosting, Sache des Hosters),
- **echte Antwortzeiten** — ich sehe keinen Server und keine Datenbank, nur den Code.

Sobald die Ausgaben von Abschnitt 3 vorliegen, kann diese Liste auf den echten Stand gekürzt werden.
