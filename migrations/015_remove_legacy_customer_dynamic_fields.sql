-- MySQL 8.4 does not support DROP COLUMN IF EXISTS.
SET @legacy_columns = (
  SELECT GROUP_CONCAT(CONCAT('DROP COLUMN `', COLUMN_NAME, '`') SEPARATOR ', ')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers'
    AND COLUMN_NAME IN ('identity_document', 'locality', 'city')
);
-- migration-break
SET @legacy_sql = IFNULL(CONCAT('ALTER TABLE customers ', @legacy_columns), 'SELECT 1');
-- migration-break
PREPARE legacy_drop FROM @legacy_sql;
-- migration-break
EXECUTE legacy_drop;
-- migration-break
DEALLOCATE PREPARE legacy_drop;
