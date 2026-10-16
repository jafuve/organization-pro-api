CREATE TABLE notification_logs (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  appointment_id CHAR(36) NULL,
  channel ENUM('email', 'whatsapp', 'sms') NOT NULL,
  recipient VARCHAR(254) NOT NULL,
  template_code VARCHAR(80) NOT NULL,
  payload JSON NOT NULL,
  delivery_status ENUM('simulated', 'sent', 'failed') NOT NULL DEFAULT 'simulated',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_logs_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_notification_logs_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  INDEX idx_notification_logs_appointment (appointment_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
