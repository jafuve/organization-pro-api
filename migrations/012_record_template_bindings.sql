ALTER TABLE record_templates
  ADD COLUMN mode ENUM('single', 'repeatable') NOT NULL DEFAULT 'repeatable' AFTER name;
-- migration-break
CREATE TABLE IF NOT EXISTS record_template_bindings (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  template_id CHAR(36) NOT NULL,
  target_type ENUM('customer', 'appointment') NOT NULL,
  required_for_save BOOLEAN NOT NULL DEFAULT FALSE,
  min_responses INT UNSIGNED NOT NULL DEFAULT 0,
  max_responses INT UNSIGNED NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_record_template_bindings_template FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id),
  CONSTRAINT chk_record_template_bindings_range CHECK (max_responses IS NULL OR max_responses >= min_responses),
  UNIQUE KEY uq_record_template_bindings_target (template_id, target_type),
  INDEX idx_record_template_bindings_target (organization_id, target_type, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
