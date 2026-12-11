-- ort-db-index.sql – Indizes fuer die Umkreissuche in ort-db.php (einmalig einspielen).
-- Aufruf:  mysql -u USER -p DATENBANK < ort-db-index.sql
--          (oder phpMyAdmin > Importieren)
--
-- Der Composite-Index (lat, lon) macht aus der Bounding-Box von ort-db.php eine
-- kleine Range statt eines Scans ueber alle Zeilen – ohne ihn ist die Umkreissuche
-- bei mehreren Millionen Eintraegen langsam. Idempotent: existiert der Index schon,
-- passiert nichts. ort-db.sql legt ihn bei einem Neuimport bereits mit an.
--
-- Daten: GeoNames (CC BY 4.0, https://www.geonames.org).

SET @has := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orte' AND INDEX_NAME = 'idx_lat_lon');
SET @sql := IF(@has = 0,
    'ALTER TABLE orte ADD KEY idx_lat_lon (lat, lon)',
    'SELECT ''idx_lat_lon existiert bereits'' AS info');
PREPARE ort_stmt FROM @sql;
EXECUTE ort_stmt;
DEALLOCATE PREPARE ort_stmt;
