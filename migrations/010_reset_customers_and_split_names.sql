-- This is an explicitly authorized clean break: existing customer data and all
-- customer-dependent operational history are discarded before the new identity
-- model is introduced.
ALTER TABLE customer_records
  DROP FOREIGN KEY fk_customer_records_parent;
-- migration-break
DELETE FROM customer_records;
-- migration-break
DELETE FROM notification_logs WHERE appointment_id IS NOT NULL;
-- migration-break
DELETE FROM appointment_slot_locks;
-- migration-break
DELETE FROM appointment_events;
-- migration-break
DELETE FROM appointments;
-- migration-break
DELETE FROM customers;
-- migration-break
ALTER TABLE customer_records
  ADD CONSTRAINT fk_customer_records_parent FOREIGN KEY (organization_id, parent_record_id, customer_id, template_id) REFERENCES customer_records(organization_id, id, customer_id, template_id);
-- migration-break
ALTER TABLE customers
  DROP INDEX idx_customers_organization_name,
  DROP COLUMN full_name,
  ADD COLUMN first_name VARCHAR(80) NOT NULL AFTER organization_id,
  ADD COLUMN last_name VARCHAR(80) NOT NULL AFTER first_name,
  ADD INDEX idx_customers_organization_last_first (organization_id, last_name, first_name);
