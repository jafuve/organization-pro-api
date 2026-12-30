ALTER TABLE professionals ADD COLUMN name_prefix VARCHAR(24) NULL;
-- migration-break
CREATE TABLE professional_fields (
  organization_id CHAR(36) NOT NULL,
  id CHAR(36) NOT NULL,
  label VARCHAR(80) NOT NULL,
  show_in_indications BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (organization_id, id),
  UNIQUE KEY uq_professional_fields_label (organization_id, label),
  CONSTRAINT fk_professional_fields_organization
    FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE professional_field_values (
  organization_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NOT NULL,
  field_id CHAR(36) NOT NULL,
  value VARCHAR(240) NOT NULL,
  PRIMARY KEY (organization_id, professional_id, field_id),
  CONSTRAINT fk_professional_field_values_professional
    FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id),
  CONSTRAINT fk_professional_field_values_field
    FOREIGN KEY (organization_id, field_id) REFERENCES professional_fields(organization_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
INSERT INTO professional_fields (organization_id, id, label, show_in_indications)
SELECT DISTINCT organization_id, '81857182-03dc-4ea5-bfc4-f302d08b8c7d', 'Especialidad', TRUE
  FROM professionals WHERE TRIM(specialty) <> ''
UNION ALL
SELECT DISTINCT organization_id, '06d54d97-0b7e-4fe1-bdd2-a766e7345145', 'Número de colegiado', TRUE
  FROM professionals WHERE TRIM(license_number) <> ''
ON DUPLICATE KEY UPDATE id = professional_fields.id;
-- migration-break
INSERT INTO professional_field_values (organization_id, professional_id, field_id, value)
SELECT organization_id, id, '81857182-03dc-4ea5-bfc4-f302d08b8c7d', specialty
  FROM professionals WHERE TRIM(specialty) <> ''
UNION ALL
SELECT organization_id, id, '06d54d97-0b7e-4fe1-bdd2-a766e7345145', license_number
  FROM professionals WHERE TRIM(license_number) <> ''
ON DUPLICATE KEY UPDATE value = professional_field_values.value;
