CREATE TABLE appointment_instructions (
  organization_id CHAR(36) NOT NULL,
  appointment_id CHAR(36) NOT NULL,
  treatments JSON NOT NULL,
  notes TEXT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_by_user_id CHAR(36) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (organization_id, appointment_id),
  CONSTRAINT fk_appointment_instructions_appointment
    FOREIGN KEY (organization_id, appointment_id) REFERENCES appointments(organization_id, id),
  CONSTRAINT fk_appointment_instructions_author
    FOREIGN KEY (organization_id, updated_by_user_id) REFERENCES users(organization_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
