CREATE TABLE location_schedules (
  id CHAR(36) PRIMARY KEY,
  location_id CHAR(36) NOT NULL,
  weekday TINYINT UNSIGNED NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  CONSTRAINT fk_location_schedules_location FOREIGN KEY (location_id) REFERENCES locations(id),
  UNIQUE KEY uq_location_schedule (location_id, weekday, starts_at),
  INDEX idx_location_schedules_location_weekday (location_id, weekday)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
-- Preserve existing availability on upgrade. Administrators should review these inferred hours.
INSERT INTO location_schedules (id, location_id, weekday, starts_at, ends_at)
SELECT UUID(), location_id, weekday, starts_at, ends_at
FROM (
  SELECT DISTINCT location_id, weekday, starts_at, ends_at
  FROM professional_schedules
) AS existing_professional_schedules;
