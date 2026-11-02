ALTER TABLE customers
  ADD COLUMN status ENUM('active', 'inactive') NOT NULL DEFAULT 'active' AFTER notes,
  ADD INDEX idx_customers_organization_status (organization_id, status);
