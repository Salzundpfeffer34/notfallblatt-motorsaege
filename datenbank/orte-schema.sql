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
-- ABGEGLICHEN AM 16.12.2026 GEGEN DEN PRODUKTIVSERVER
--   SHOW COLUMNS FROM orte   -> 27 Spalten, in dieser Reihenfolge, keine Abweichung
--   SHOW INDEX FROM orte     -> 15 Indizes, vollständig (siehe unten)
--   Die Spaltenreihenfolge hier ist absichtlich die der echten Tabelle: sie
--   bestimmt, was ein `SELECT *` oder ein Dump ausgibt.
--
--   Schreibweise: `int(10) unsigned`, `int(11)`, `smallint(6)` sind die
--   Anzeigebreiten, wie MariaDB sie ausgibt. In MySQL 8 sind sie abgekündigt,
--   bedeuten aber dasselbe (`int`, `smallint`).
--
-- KURZ GESCHICHTE (woher das Schema kommt)
--   1. Grundschema aus dem früheren Dump ort-db.sql (Commit 6f5334a^, vor #448):
--      id, name, norm, lat, lon, cc, dem, gh, lastmod + idx_cc/idx_norm/idx_gh/
--      idx_lat/idx_lon
--   2. tools/import-geonames.php ergänzt pop, tz, admin1..admin4, geonameid,
--      feat, alt/alt2/alt3, iata, name_de..name_rm und zieht name auf
--      VARCHAR(200), gh auf VARCHAR(12), cc auf CHAR(2) NULL nach; dazu
--      UNIQUE uq_geonameid, idx_geonameid, idx_iata
--   3. tools/sprachnamen-v2.php legt idx_name_xx an (nur mit --index)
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
  `dem`        smallint(6)   DEFAULT NULL,
  `gh`         varchar(12)   DEFAULT NULL,
  `lastmod`    date          DEFAULT NULL,
  `pop`        int(11)       DEFAULT NULL,
  `tz`         varchar(40)   DEFAULT NULL,
  `admin1`     varchar(20)   DEFAULT NULL,
  `geonameid`  int(11)       DEFAULT NULL,
  `feat`       varchar(7)    DEFAULT NULL,
  `admin2`     varchar(80)   DEFAULT NULL,
  `alt`        varchar(255)  DEFAULT NULL,
  `iata`       char(3)       DEFAULT NULL,
  `admin3`     varchar(20)   DEFAULT NULL,
  `admin4`     varchar(20)   DEFAULT NULL,
  `alt2`       varchar(255)  DEFAULT NULL,
  `alt3`       varchar(255)  DEFAULT NULL,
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
-- Gegenprobe (jederzeit)
-- ---------------------------------------------------------------------------
--   SHOW COLUMNS FROM orte;    -- 27 Spalten, Reihenfolge wie oben
--   SHOW INDEX FROM orte;      -- 15 Indizes: PRIMARY, uq_geonameid, idx_cc,
--                              -- idx_norm, idx_gh, idx_lat, idx_lon,
--                              -- idx_geonameid, idx_iata, idx_name_de/fr/it/
--                              -- en/es/rm
--   SHOW CREATE TABLE orte;    -- die vollständige Fassung in einem Stück
--
-- Die Datenbank ist die Wahrheit, dieses File die Doku. Weicht etwas ab, wird
-- hier korrigiert – nicht umgekehrt.
--
-- ---------------------------------------------------------------------------
-- Nicht Teil dieses Files
-- ---------------------------------------------------------------------------
--   Tabelle `plz` (PLZ-Suche)  -> tools/import-postal.php legt sie an
--   Datensätze                 -> tools/import-geonames.php (allCountries.txt)
--   Höhen-Patch                -> tools/fill-dem-etopo1.php (private/*.patch.sql)
