ALTER TABLE users
  MODIFY account_id CHAR(36) NOT NULL,
  ADD CONSTRAINT fk_membership_account FOREIGN KEY (account_id) REFERENCES accounts(id),
  ADD UNIQUE KEY uq_membership (organization_id, account_id),
  DROP INDEX uq_users_organization_email,
  DROP COLUMN email,
  DROP COLUMN password_hash,
  DROP COLUMN password_change_required;
