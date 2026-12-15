CREATE TABLE IF NOT EXISTS service_price_rules (
  id CHAR(36) PRIMARY KEY,
  service_id CHAR(36) NOT NULL,
  weekday TINYINT UNSIGNED NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  CONSTRAINT fk_service_price_rules_service FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE,
  CONSTRAINT chk_service_price_rule_weekday CHECK (weekday BETWEEN 0 AND 6),
  CONSTRAINT chk_service_price_rule_times CHECK (starts_at < ends_at),
  CONSTRAINT chk_service_price_rule_price CHECK (price >= 0),
  INDEX idx_service_price_rules_service_weekday (service_id, weekday)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
