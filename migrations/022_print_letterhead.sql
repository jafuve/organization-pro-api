ALTER TABLE organizations
  MODIFY COLUMN logo_url MEDIUMTEXT NULL,
  ADD COLUMN address VARCHAR(255) NULL,
  ADD COLUMN phone VARCHAR(40) NULL;
-- migration-break
ALTER TABLE professionals
  ADD COLUMN specialty VARCHAR(160) NULL,
  ADD COLUMN license_number VARCHAR(60) NULL;
