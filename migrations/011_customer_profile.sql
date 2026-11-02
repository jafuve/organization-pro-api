ALTER TABLE customers
  ADD COLUMN customer_number VARCHAR(24) NOT NULL AFTER id,
  ADD COLUMN birth_date DATE NULL AFTER last_name,
  ADD COLUMN identity_document VARCHAR(80) NULL AFTER birth_date,
  ADD COLUMN gender VARCHAR(40) NULL AFTER identity_document,
  ADD COLUMN address VARCHAR(255) NULL AFTER phone,
  ADD COLUMN locality VARCHAR(120) NULL AFTER address,
  ADD COLUMN city VARCHAR(120) NULL AFTER locality,
  ADD UNIQUE KEY uq_customers_organization_number (organization_id, customer_number),
  ADD INDEX idx_customers_organization_document (organization_id, identity_document);
