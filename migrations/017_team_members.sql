ALTER TABLE users MODIFY COLUMN role ENUM('owner', 'manager', 'professional', 'staff') NOT NULL;
-- migration-break
ALTER TABLE users ADD UNIQUE KEY uq_users_organization_id (organization_id, id);
-- migration-break
CREATE TABLE user_access_profiles (
  organization_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  access_profile_id CHAR(36) NOT NULL,
  PRIMARY KEY (user_id, access_profile_id),
  CONSTRAINT fk_user_access_profiles_user FOREIGN KEY (organization_id, user_id) REFERENCES users(organization_id, id),
  CONSTRAINT fk_user_access_profiles_profile FOREIGN KEY (organization_id, access_profile_id) REFERENCES access_profiles(organization_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
