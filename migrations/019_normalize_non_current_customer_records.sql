-- Only a current single-profile revision participates in this constraint.
-- NULL values are allowed to repeat by MySQL, while FALSE/0 values are not.
UPDATE customer_records
   SET is_current = NULL
 WHERE is_current = FALSE;

-- migration-break

-- Scope the current-profile invariant to an organization as well.
ALTER TABLE customer_records
  DROP INDEX uq_customer_records_current_profile,
  ADD UNIQUE KEY uq_customer_records_current_profile (organization_id, template_id, customer_id, is_current);
