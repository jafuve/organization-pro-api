CREATE TABLE service_categories (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_service_categories_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  UNIQUE KEY uq_service_categories_organization_name (organization_id, name),
  INDEX idx_service_categories_organization (organization_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
INSERT INTO service_categories (id, organization_id, name)
SELECT UUID(), id, 'Otros' FROM organizations;
-- migration-break
ALTER TABLE services ADD COLUMN category_id CHAR(36) NULL AFTER organization_id;
-- migration-break
UPDATE services AS service
JOIN service_categories AS category ON category.organization_id = service.organization_id AND category.name = 'Otros'
SET service.category_id = category.id;
-- migration-break
ALTER TABLE services
  MODIFY category_id CHAR(36) NOT NULL,
  ADD CONSTRAINT fk_services_category FOREIGN KEY (category_id) REFERENCES service_categories(id),
  ADD INDEX idx_services_category (category_id);
