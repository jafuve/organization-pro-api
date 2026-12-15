-- These fields are now represented by customer dynamic records. They are not
-- used by any deployed customer, so the legacy columns can be removed.
ALTER TABLE customers
  DROP COLUMN IF EXISTS identity_document,
  DROP COLUMN IF EXISTS locality,
  DROP COLUMN IF EXISTS city;
