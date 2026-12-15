CREATE TABLE access_profiles (
  id CHAR(36) PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_access_profiles_organization FOREIGN KEY (organization_id) REFERENCES organizations(id),
  UNIQUE KEY uq_access_profiles_name (organization_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
ALTER TABLE access_profiles
  ADD UNIQUE KEY uq_access_profiles_organization_id (organization_id, id);
-- migration-break
ALTER TABLE professionals
  ADD UNIQUE KEY uq_professionals_organization_id (organization_id, id);
-- migration-break
CREATE TABLE professional_access_profiles (
  organization_id CHAR(36) NOT NULL,
  professional_id CHAR(36) NOT NULL,
  access_profile_id CHAR(36) NOT NULL,
  PRIMARY KEY (professional_id, access_profile_id),
  CONSTRAINT fk_professional_access_profiles_professional FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id),
  CONSTRAINT fk_professional_access_profiles_profile FOREIGN KEY (organization_id, access_profile_id) REFERENCES access_profiles(organization_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
CREATE TABLE record_template_access_profiles (
  organization_id CHAR(36) NOT NULL,
  template_id CHAR(36) NOT NULL,
  access_profile_id CHAR(36) NOT NULL,
  can_view BOOLEAN NOT NULL DEFAULT TRUE,
  can_create BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (template_id, access_profile_id),
  CONSTRAINT fk_record_template_access_profiles_template FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id),
  CONSTRAINT fk_record_template_access_profiles_profile FOREIGN KEY (organization_id, access_profile_id) REFERENCES access_profiles(organization_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
