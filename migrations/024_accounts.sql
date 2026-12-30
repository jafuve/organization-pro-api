-- users keeps the membership IDs referenced by sessions, professionals and audit events.
CREATE TABLE accounts (
  id CHAR(36) PRIMARY KEY,
  email VARCHAR(254) COLLATE utf8mb4_bin NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  password_change_required BOOLEAN NOT NULL DEFAULT FALSE,
  link_hash CHAR(64),
  link_expires_at DATETIME
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- migration-break
ALTER TABLE sessions ADD COLUMN selection_required BOOLEAN NOT NULL DEFAULT FALSE;
-- migration-break
ALTER TABLE users ADD COLUMN account_id CHAR(36);
-- migration-break
START TRANSACTION;
-- migration-break
-- A reviewed duplicate may explicitly reference the chosen credential owner.
-- Unreviewed duplicates fail on accounts.email. Invalid mappings fail closed.
UPDATE users u LEFT JOIN users source
  ON source.id = u.account_id AND LOWER(TRIM(source.email)) COLLATE utf8mb4_bin = LOWER(TRIM(u.email))
  AND (source.account_id IS NULL OR source.account_id = source.id)
SET u.account_id = COALESCE(source.id, u.id);
-- migration-break
INSERT INTO accounts (id, email, password_hash, password_change_required)
SELECT id, LOWER(TRIM(email)), password_hash, password_change_required FROM users WHERE id = account_id;
-- migration-break
-- A pre-migration session must never inherit a second membership.
DELETE s FROM sessions s JOIN users u ON u.id = s.user_id
JOIN users linked ON linked.account_id = u.account_id AND linked.id <> u.id;
