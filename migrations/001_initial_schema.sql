CREATE TABLE organizations (
  id CHAR(36) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  slug VARCHAR(80) NOT NULL UNIQUE,
  timezone VARCHAR(64) NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'GTQ',
  brand_name VARCHAR(160) NULL,
  logo_url VARCHAR(500) NULL,
  public_booking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  booking_policies JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE locations (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  timezone VARCHAR(64) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_locations_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  INDEX idx_locations_organization (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE users (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('owner', 'manager', 'professional') NOT NULL,
  status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  last_login_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  UNIQUE KEY uq_users_organization_email (organization_id, email),
  INDEX idx_users_organization (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE professionals (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  user_id CHAR(36) NULL UNIQUE,
  display_name VARCHAR(160) NOT NULL,
  color VARCHAR(16) NOT NULL DEFAULT '#6366F1',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_professionals_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_professionals_user FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_professionals_organization (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE services (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_services_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  INDEX idx_services_organization_active (organization_id, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE professional_services (
  professional_id CHAR(36) NOT NULL,
  service_id CHAR(36) NOT NULL,
  duration_minutes SMALLINT UNSIGNED NULL,
  price DECIMAL(12,2) NULL,
  PRIMARY KEY (professional_id, service_id),
  CONSTRAINT fk_professional_services_professional FOREIGN KEY (professional_id) REFERENCES professionals(id),
  CONSTRAINT fk_professional_services_service FOREIGN KEY (service_id) REFERENCES services(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE professional_schedules (
  id CHAR(36) PRIMARY KEY,
  professional_id CHAR(36) NOT NULL,
  location_id CHAR(36) NOT NULL,
  weekday TINYINT UNSIGNED NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  CONSTRAINT fk_professional_schedules_professional FOREIGN KEY (professional_id) REFERENCES professionals(id),
  CONSTRAINT fk_professional_schedules_location FOREIGN KEY (location_id) REFERENCES locations(id),
  UNIQUE KEY uq_professional_schedule (professional_id, location_id, weekday, starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE availability_blocks (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NULL,
  location_id CHAR(36) NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  reason VARCHAR(500) NULL,
  created_by_user_id CHAR(36) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_availability_blocks_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_availability_blocks_professional FOREIGN KEY (professional_id) REFERENCES professionals(id),
  CONSTRAINT fk_availability_blocks_location FOREIGN KEY (location_id) REFERENCES locations(id),
  CONSTRAINT fk_availability_blocks_author FOREIGN KEY (created_by_user_id) REFERENCES users(id),
  INDEX idx_availability_blocks_professional_period (professional_id, starts_at, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE customers (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(254) NULL,
  phone VARCHAR(40) NULL,
  notes TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_customers_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  INDEX idx_customers_organization_name (organization_id, full_name),
  INDEX idx_customers_organization_phone (organization_id, phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE appointments (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  location_id CHAR(36) NOT NULL,
  customer_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NOT NULL,
  service_id CHAR(36) NULL,
  status ENUM('pending_confirmation', 'confirmed', 'cancelled', 'completed', 'no_show') NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  service_name_snapshot VARCHAR(160) NOT NULL,
  duration_minutes_snapshot SMALLINT UNSIGNED NOT NULL,
  price_snapshot DECIMAL(12,2) NOT NULL,
  booking_source ENUM('staff', 'public') NOT NULL,
  notes TEXT NULL,
  created_by_user_id CHAR(36) NULL,
  cancelled_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_appointments_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_appointments_location FOREIGN KEY (location_id) REFERENCES locations(id),
  CONSTRAINT fk_appointments_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_appointments_professional FOREIGN KEY (professional_id) REFERENCES professionals(id),
  CONSTRAINT fk_appointments_service FOREIGN KEY (service_id) REFERENCES services(id),
  CONSTRAINT fk_appointments_author FOREIGN KEY (created_by_user_id) REFERENCES users(id),
  INDEX idx_appointments_calendar (organization_id, location_id, starts_at),
  INDEX idx_appointments_professional_period (professional_id, starts_at, ends_at),
  INDEX idx_appointments_customer (customer_id, starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE appointment_events (
  id CHAR(36) PRIMARY KEY,
  appointment_id CHAR(36) NOT NULL,
  actor_user_id CHAR(36) NULL,
  event_type VARCHAR(64) NOT NULL,
  payload JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_appointment_events_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  CONSTRAINT fk_appointment_events_actor FOREIGN KEY (actor_user_id) REFERENCES users(id),
  INDEX idx_appointment_events_appointment (appointment_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE appointment_slot_locks (
  appointment_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NOT NULL,
  slot_starts_at DATETIME NOT NULL,
  PRIMARY KEY (appointment_id, slot_starts_at),
  UNIQUE KEY uq_professional_slot (professional_id, slot_starts_at),
  CONSTRAINT fk_appointment_slot_locks_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  CONSTRAINT fk_appointment_slot_locks_professional FOREIGN KEY (professional_id) REFERENCES professionals(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
