ALTER TABLE record_template_fields ADD COLUMN column_span TINYINT UNSIGNED NOT NULL DEFAULT 12 AFTER placeholder;
-- migration-break
ALTER TABLE record_template_fields ADD COLUMN `sensitive` BOOLEAN NOT NULL DEFAULT FALSE AFTER column_span;
-- migration-break
ALTER TABLE record_template_fields ADD COLUMN default_value_json JSON NULL AFTER `sensitive`;
-- migration-break
ALTER TABLE record_template_fields ADD COLUMN validation_json JSON NULL AFTER default_value_json;
-- migration-break
ALTER TABLE record_template_fields ADD CONSTRAINT chk_record_template_fields_column_span CHECK (column_span IN (3, 4, 6, 8, 9, 12));
