-- Keep 006 immutable: it is already recorded in existing environments.
ALTER TABLE record_template_versions
  ADD COLUMN published_template_id CHAR(36) GENERATED ALWAYS AS (CASE WHEN status = 'published' THEN template_id ELSE NULL END) STORED,
  ADD UNIQUE KEY uq_record_template_versions_one_published (published_template_id);
-- migration-break
ALTER TABLE record_template_sections
  ADD UNIQUE KEY uq_record_template_sections_organization_id_version (organization_id, id, version_id);
-- migration-break
ALTER TABLE record_template_fields
  ADD COLUMN version_id CHAR(36) NULL AFTER section_id;
-- migration-break
UPDATE record_template_fields AS field
JOIN record_template_sections AS section ON section.id = field.section_id AND section.organization_id = field.organization_id
SET field.version_id = section.version_id;
-- migration-break
ALTER TABLE record_template_fields
  MODIFY version_id CHAR(36) NOT NULL;
-- migration-break
ALTER TABLE record_template_fields
  DROP FOREIGN KEY fk_record_template_fields_section;
-- migration-break
ALTER TABLE record_template_fields
  ADD CONSTRAINT fk_record_template_fields_section FOREIGN KEY (organization_id, section_id, version_id) REFERENCES record_template_sections(organization_id, id, version_id),
  ADD UNIQUE KEY uq_record_template_fields_version_key (version_id, `key`);
-- migration-break
ALTER TABLE customer_records
  ADD UNIQUE KEY uq_customer_records_organization_id_customer_template (organization_id, id, customer_id, template_id);
-- migration-break
ALTER TABLE customer_records
  DROP FOREIGN KEY fk_customer_records_parent;
-- migration-break
ALTER TABLE customer_records
  ADD CONSTRAINT fk_customer_records_parent FOREIGN KEY (organization_id, parent_record_id, customer_id, template_id) REFERENCES customer_records(organization_id, id, customer_id, template_id);
