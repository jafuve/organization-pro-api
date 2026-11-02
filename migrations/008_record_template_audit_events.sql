CREATE TABLE record_template_audit_events (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  template_id CHAR(36) NOT NULL,
  version_id CHAR(36) NULL,
  actor_user_id CHAR(36) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  payload_json JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_record_template_audit_events_template FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id),
  CONSTRAINT fk_record_template_audit_events_version FOREIGN KEY (organization_id, version_id) REFERENCES record_template_versions(organization_id, id),
  CONSTRAINT fk_record_template_audit_events_actor FOREIGN KEY (organization_id, actor_user_id) REFERENCES users(organization_id, id),
  INDEX idx_record_template_audit_events_template (organization_id, template_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
