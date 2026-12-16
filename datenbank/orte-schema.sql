-- ===========================================================================
-- datenbank/orte-schema.sql – Schema der Tabelle `orte` (nur Struktur, KEINE Daten)
-- Stand: 16.12.2026
-- ===========================================================================
--
-- ZWECK
--   Nachweis und Wiederaufbau der Tabelle OHNE die 5,75 Mio. Datensätze.
--   Die Daten selbst kommen aus tools/import-geonames.php (allCountries.txt,
--   ~1,6 GB) – nicht aus diesem File. Es enthält keine Daten und keine
--   Zugangsdaten, darum darf es im Repo liegen (die alten Dumps ort-db.sql mit
--   33 MB bleiben draussen, siehe .gitignore).
--
-- GRUNDLAGE (in dieser Reihenfolge abgeleitet, nicht geraten)
--   1. historischer Dump ort-db.sql, Commit 6f5334a^ (vor #448): Grundschema mit
--      id, name, norm, lat, lon, cc, dem, gh, lastmod und den Indizes
--      idx_cc / idx_norm / idx_gh / idx_lat / idx_lon
--   2. tools/import-geonames.php: die ALTER-Zeilen, die daraus das heutige Schema
--      machen – pop, tz, admin1..admin4, geonameid, feat, alt/alt2/alt3, iata,
--      name_de..name_rm; dazu name → VARCHAR(200), gh → VARCHAR(12),
--      cc → CHAR(2) NULL, UNIQUE uq_geonameid, idx_geonameid, idx_iata
--   3. SHOW INDEX FROM orte auf dem Produktivserver, 16.12.2026:
--      PRIMARY, uq_geonameid, idx_cc, idx_norm, idx_gh, idx_lat, idx_lon,
--      idx_geonameid, idx_iata, idx_name_de, idx_name_fr, idx_name_it,
--      idx_name_en, idx_name_es, idx_name_rm  (15 Stück, vollständig)
--
-- WAS NICHT ABGEGLICHEN IST
--   Die genauen Typen von `id`, `lat`, `lon`, `dem` stammen aus dem historischen
--   Dump; die Live-Ausgabe von SHOW CREATE TABLE war in der Panel-Anzeige
--   abgeschnitten. Erwartet wird `id int(10) unsigned NOT NULL AUTO_INCREMENT`.
--   Wer es exakt braucht: SHOW CREATE TABLE orte; und den Abschnitt "Abgleich"
--   am Ende vergleichen. Alles andere ist durch Code und SHOW INDEX belegt.
--
-- AUSFÜHREN
--   Nur auf einer leeren Datenbank (neuer Server, Testumgebung). Auf dem
--   Produktivserver ist die Tabelle vorhanden – dort gehört nur der Abschnitt
--   "Nachziehen" ans Ende, und auch der nur, wenn etwas fehlt.
-- ===========================================================================

CREATE TABLE `orte` (
  `id`         int(10) unsigned NOT NULL AUTO_INCREMENT,
  `name`       varchar(200) NOT NULL,
  `norm`       varchar(140) DEFAULT NULL,
  `lat`        decimal(9,6)  NOT NULL,
  `lon`        decimal(10,6) NOT NULL,
  `cc`         char(2)       DEFAULT NULL,
  `dem`        smallint      DEFAULT NULL,
  `gh`         varchar(12)   DEFAULT NULL,
  `lastmod`    date          DEFAULT NULL,
  `geonameid`  int           DEFAULT NULL,
  `feat`       varchar(7)    DEFAULT NULL,
  `pop`        int           DEFAULT NULL,
  `tz`         varchar(40)   DEFAULT NULL,
  `admin1`     varchar(20)   DEFAULT NULL,
  `admin2`     varchar(80)   DEFAULT NULL,
  `admin3`     varchar(20)   DEFAULT NULL,
  `admin4`     varchar(20)   DEFAULT NULL,
  `alt`        varchar(255)  DEFAULT NULL,
  `alt2`       varchar(255)  DEFAULT NULL,
  `alt3`       varchar(255)  DEFAULT NULL,
  `iata`       char(3)       DEFAULT NULL,
  `name_de`    varchar(120)  DEFAULT NULL,
  `name_fr`    varchar(120)  DEFAULT NULL,
  `name_it`    varchar(120)  DEFAULT NULL,
  `name_en`    varchar(120)  DEFAULT NULL,
  `name_es`    varchar(120)  DEFAULT NULL,
  `name_rm`    varchar(120)  DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_geonameid` (`geonameid`),
  KEY `idx_cc`        (`cc`),
  KEY `idx_norm`      (`norm`),
  KEY `idx_gh`        (`gh`),
  KEY `idx_lat`       (`lat`),
  KEY `idx_lon`       (`lon`),
  KEY `idx_geonameid` (`geonameid`),
  KEY `idx_iata`      (`iata`),
  KEY `idx_name_de`   (`name_de`),
  KEY `idx_name_fr`   (`name_fr`),
  KEY `idx_name_it`   (`name_it`),
  KEY `idx_name_en`   (`name_en`),
  KEY `idx_name_es`   (`name_es`),
  KEY `idx_name_rm`   (`name_rm`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Nachziehen (nur wenn die Tabelle schon existiert und etwas fehlt)
-- ---------------------------------------------------------------------------
-- Die Suche in ort-db.php braucht idx_norm (Stufe 1) und idx_gh (Umkreis).
-- Ob sie da sind, sagt:  php tools/pruef-index.php
--
--   ALTER TABLE orte ADD INDEX idx_norm (norm);
--   ALTER TABLE orte ADD INDEX idx_gh (gh);
--   ALTER TABLE orte ADD UNIQUE KEY uq_geonameid (geonameid);
--   ALTER TABLE orte ADD INDEX idx_iata (iata);
--   ALTER TABLE orte ADD INDEX idx_name_de (name_de);   -- je vorhandener Sprache
--
-- Optional, Kleinigkeit: idx_geonameid ist doppelt zu uq_geonameid und darf weg.
--
--   ALTER TABLE orte DROP INDEX idx_geonameid;
--
-- ---------------------------------------------------------------------------
-- Abgleich mit dem Produktivserver
-- ---------------------------------------------------------------------------
--   SHOW CREATE TABLE orte;
--
-- Vergleiche nur diese vier Stellen mit dem, was hier steht (alles andere ist
-- durch Code und SHOW INDEX belegt):
--   `id`   int(10) unsigned NOT NULL AUTO_INCREMENT
--   `lat`  decimal(9,6) NOT NULL
--   `lon`  decimal(10,6) NOT NULL
--   `dem`  smallint DEFAULT NULL
--
-- Weicht eine Zeile ab: hier korrigieren (das File ist die Doku, die Datenbank
-- ist die Wahrheit). Die Indexliste muss in jedem Fall mit `SHOW INDEX FROM
-- orte` übereinstimmen – 15 Einträge, wie oben in der Grundlage notiert.
--
-- ---------------------------------------------------------------------------
-- Nicht Teil dieses Files
-- ---------------------------------------------------------------------------
--   Tabelle `plz` (PLZ-Suche)  -> tools/import-postal.php legt sie an
--   Datensätze                 -> tools/import-geonames.php (allCountries.txt)
--   Höhen-Patch                -> tools/fill-dem-etopo1.php (private/*.patch.sql)
