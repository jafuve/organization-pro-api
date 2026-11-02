import type { RowDataPacket } from "mysql2";
import type { ResultSetHeader } from "mysql2";
import type { Queryable } from "../db/pool.js";
import { toSqlDate } from "../services/slotCalculator.js";
import type { CustomerRecord, CustomerRecordAuditEventType, RecordAnswer, RecordTemplateSchemaSnapshot } from "../types/records.js";

type CustomerRecordRow = RowDataPacket & Omit<CustomerRecord, "answers" | "schemaSnapshot"> & { answersJson: string | Record<string, RecordAnswer>; schemaSnapshot: string | RecordTemplateSchemaSnapshot };

export type NewCustomerRecord = Omit<CustomerRecord, "createdAt" | "updatedAt" | "finalizedAt" | "status"> & { status?: CustomerRecord["status"]; finalizedAt?: string | null };

function parseJson<T>(value: string | T): T {
  return typeof value === "string" ? JSON.parse(value) as T : value;
}

function toSqlDateTime(value: string): string {
  return toSqlDate(new Date(value));
}

function toCustomerRecord(row: CustomerRecordRow): CustomerRecord {
  const { answersJson, schemaSnapshot, ...record } = row;
  return { ...record, answers: parseJson<Record<string, RecordAnswer>>(answersJson), schemaSnapshot: parseJson<RecordTemplateSchemaSnapshot>(schemaSnapshot) };
}

export async function findCustomerRecord(database: Queryable, organizationId: string, id: string): Promise<CustomerRecord | undefined> {
  const [rows] = await database.execute<CustomerRecordRow[]>(
    `SELECT id, customer_id AS customerId, appointment_id AS appointmentId, template_id AS templateId,
            template_version_id AS templateVersionId, professional_id AS professionalId, created_by_user_id AS createdByUserId,
            status, occurred_at AS occurredAt, finalized_at AS finalizedAt, answers_json AS answersJson,
            schema_snapshot AS schemaSnapshot, parent_record_id AS parentRecordId, created_at AS createdAt, updated_at AS updatedAt
       FROM customer_records WHERE organization_id = ? AND id = ?`, [organizationId, id]
  );
  return rows[0] ? toCustomerRecord(rows[0]) : undefined;
}

export async function listCustomerRecords(database: Queryable, organizationId: string, customerId: string): Promise<CustomerRecord[]> {
  const [rows] = await database.execute<CustomerRecordRow[]>(
    `SELECT id, customer_id AS customerId, appointment_id AS appointmentId, template_id AS templateId,
            template_version_id AS templateVersionId, professional_id AS professionalId, created_by_user_id AS createdByUserId,
            status, occurred_at AS occurredAt, finalized_at AS finalizedAt, answers_json AS answersJson,
            schema_snapshot AS schemaSnapshot, parent_record_id AS parentRecordId, created_at AS createdAt, updated_at AS updatedAt
       FROM customer_records WHERE organization_id = ? AND customer_id = ? ORDER BY occurred_at DESC, created_at DESC`,
    [organizationId, customerId]
  );
  return rows.map(toCustomerRecord);
}

export async function listAppointmentRecords(database: Queryable, organizationId: string, appointmentId: string): Promise<CustomerRecord[]> {
  const [rows] = await database.execute<CustomerRecordRow[]>(
    `SELECT id, customer_id AS customerId, appointment_id AS appointmentId, template_id AS templateId,
            template_version_id AS templateVersionId, professional_id AS professionalId, created_by_user_id AS createdByUserId,
            status, occurred_at AS occurredAt, finalized_at AS finalizedAt, answers_json AS answersJson,
            schema_snapshot AS schemaSnapshot, parent_record_id AS parentRecordId, created_at AS createdAt, updated_at AS updatedAt
       FROM customer_records WHERE organization_id = ? AND appointment_id = ? ORDER BY occurred_at DESC, created_at DESC`,
    [organizationId, appointmentId]
  );
  return rows.map(toCustomerRecord);
}

export async function updateCustomerRecordDraft(database: Queryable, organizationId: string, id: string, answers: Record<string, RecordAnswer>, occurredAt: string): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>(
    "UPDATE customer_records SET answers_json = ?, occurred_at = ? WHERE organization_id = ? AND id = ? AND status = 'draft'",
    [JSON.stringify(answers), toSqlDateTime(occurredAt), organizationId, id]
  );
  return result.affectedRows > 0;
}

export async function finalizeCustomerRecord(database: Queryable, organizationId: string, id: string): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>(
    "UPDATE customer_records SET status = 'finalized', finalized_at = UTC_TIMESTAMP() WHERE organization_id = ? AND id = ? AND status = 'draft'",
    [organizationId, id]
  );
  return result.affectedRows > 0;
}

export async function insertCustomerRecord(database: Queryable, organizationId: string, input: NewCustomerRecord): Promise<void> {
  await database.execute(
    `INSERT INTO customer_records (id, organization_id, customer_id, appointment_id, template_id, template_version_id,
       professional_id, created_by_user_id, status, occurred_at, finalized_at, answers_json, schema_snapshot, parent_record_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.id, organizationId, input.customerId, input.appointmentId, input.templateId, input.templateVersionId, input.professionalId,
      input.createdByUserId, input.status ?? "draft", toSqlDateTime(input.occurredAt), input.finalizedAt ?? null, JSON.stringify(input.answers), JSON.stringify(input.schemaSnapshot), input.parentRecordId]
  );
}

export async function insertCustomerRecordAuditEvent(database: Queryable, organizationId: string, input: { id: string; recordId: string; actorUserId: string | null; eventType: CustomerRecordAuditEventType; payload: Record<string, unknown> }): Promise<void> {
  await database.execute(
    `INSERT INTO customer_record_audit_events (id, organization_id, record_id, actor_user_id, event_type, payload_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [input.id, organizationId, input.recordId, input.actorUserId, input.eventType, JSON.stringify(input.payload)]
  );
}
