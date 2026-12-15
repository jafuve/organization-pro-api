ALTER TABLE customer_records
  ADD COLUMN is_current BOOLEAN NULL AFTER parent_record_id,
  ADD UNIQUE KEY uq_customer_records_current_profile (template_id, customer_id, is_current);
