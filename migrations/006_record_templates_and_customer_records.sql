-- Composite candidate keys let foreign keys enforce tenant ownership instead of
-- relying only on application-level filters.
ALTER TABLE customers
  ADD UNIQUE KEY uq_customers_organization_id (organization_id, id);
-- migration-break
ALTER TABLE professionals
  ADD UNIQUE KEY uq_professionals_organization_id (organization_id, id);
-- migration-break
ALTER TABLE users
  ADD UNIQUE KEY uq_users_organization_id (organization_id, id);
-- migration-break
ALTER TABLE appointments
  ADD UNIQUE KEY uq_appointments_organization_id (organization_id, id),
  ADD UNIQUE KEY uq_appointments_organization_customer_id (organization_id, id, customer_id);
-- migration-break
CREATE TABLE record_templates (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  status ENUM('draft', 'active', 'archived') NOT NULL DEFAULT 'draft',
  current_version_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_record_templates_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  UNIQUE KEY uq_record_templates_organization_id (organization_id, id),
  UNIQUE KEY uq_record_templates_organization_name (organization_id, name),
  INDEX idx_record_templates_organization_status (organization_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE record_template_versions (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  template_id CHAR(36) NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  status ENUM('draft', 'published', 'superseded') NOT NULL DEFAULT 'draft',
  published_at TIMESTAMP NULL,
  published_by_user_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_record_template_versions_template FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id),
  CONSTRAINT fk_record_template_versions_publisher FOREIGN KEY (organization_id, published_by_user_id) REFERENCES users(organization_id, id),
  CONSTRAINT chk_record_template_versions_number CHECK (version_number > 0),
  UNIQUE KEY uq_record_template_versions_organization_id (organization_id, id),
  UNIQUE KEY uq_record_template_versions_template_number (template_id, version_number),
  UNIQUE KEY uq_record_template_versions_id_template (id, template_id),
  INDEX idx_record_template_versions_template_status (template_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
ALTER TABLE record_templates
  ADD CONSTRAINT fk_record_templates_current_version FOREIGN KEY (current_version_id, id) REFERENCES record_template_versions(id, template_id);
-- migration-break
CREATE TABLE record_template_sections (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  version_id CHAR(36) NOT NULL,
  title VARCHAR(160) NOT NULL,
  position INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_record_template_sections_version FOREIGN KEY (organization_id, version_id) REFERENCES record_template_versions(organization_id, id),
  UNIQUE KEY uq_record_template_sections_organization_id (organization_id, id),
  UNIQUE KEY uq_record_template_sections_version_position (version_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE record_template_fields (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  section_id CHAR(36) NOT NULL,
  `key` VARCHAR(100) NOT NULL,
  label VARCHAR(255) NOT NULL,
  field_type ENUM('short_text', 'long_text', 'integer', 'decimal', 'boolean', 'date', 'single_select', 'multi_select') NOT NULL,
  required BOOLEAN NOT NULL DEFAULT FALSE,
  options_json JSON NOT NULL,
  position INT UNSIGNED NOT NULL,
  help_text TEXT NULL,
  placeholder VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_record_template_fields_section FOREIGN KEY (organization_id, section_id) REFERENCES record_template_sections(organization_id, id),
  UNIQUE KEY uq_record_template_fields_section_position (section_id, position),
  UNIQUE KEY uq_record_template_fields_section_key (section_id, `key`),
  INDEX idx_record_template_fields_section (section_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE record_template_professionals (
  organization_id CHAR(36) NOT NULL,
  template_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (template_id, professional_id),
  CONSTRAINT fk_record_template_professionals_template FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id),
  CONSTRAINT fk_record_template_professionals_professional FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id),
  INDEX idx_record_template_professionals_professional (organization_id, professional_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE customer_records (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NOT NULL,
  appointment_id CHAR(36) NULL,
  template_id CHAR(36) NOT NULL,
  template_version_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NOT NULL,
  created_by_user_id CHAR(36) NOT NULL,
  status ENUM('draft', 'finalized', 'corrected') NOT NULL DEFAULT 'draft',
  occurred_at DATETIME NOT NULL,
  finalized_at TIMESTAMP NULL,
  answers_json JSON NOT NULL,
  schema_snapshot JSON NOT NULL,
  parent_record_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_customer_records_customer FOREIGN KEY (organization_id, customer_id) REFERENCES customers(organization_id, id),
  CONSTRAINT fk_customer_records_appointment_customer FOREIGN KEY (organization_id, appointment_id, customer_id) REFERENCES appointments(organization_id, id, customer_id),
  CONSTRAINT fk_customer_records_template FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id),
  CONSTRAINT fk_customer_records_version_template FOREIGN KEY (template_version_id, template_id) REFERENCES record_template_versions(id, template_id),
  CONSTRAINT fk_customer_records_professional FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id),
  CONSTRAINT fk_customer_records_author FOREIGN KEY (organization_id, created_by_user_id) REFERENCES users(organization_id, id),
  CONSTRAINT fk_customer_records_parent FOREIGN KEY (organization_id, parent_record_id) REFERENCES customer_records(organization_id, id),
  UNIQUE KEY uq_customer_records_organization_id (organization_id, id),
  INDEX idx_customer_records_customer_occurred (organization_id, customer_id, occurred_at),
  INDEX idx_customer_records_appointment (organization_id, appointment_id),
  INDEX idx_customer_records_template (organization_id, template_id),
  INDEX idx_customer_records_professional (organization_id, professional_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE customer_record_audit_events (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  record_id CHAR(36) NOT NULL,
  actor_user_id CHAR(36) NULL,
  event_type VARCHAR(64) NOT NULL,
  payload_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_customer_record_audit_events_record FOREIGN KEY (organization_id, record_id) REFERENCES customer_records(organization_id, id),
  CONSTRAINT fk_customer_record_audit_events_actor FOREIGN KEY (organization_id, actor_user_id) REFERENCES users(organization_id, id),
  INDEX idx_customer_record_audit_events_record (organization_id, record_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
