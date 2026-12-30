import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type ProfessionalField = { id: string; label: string; showInIndications: boolean };
export type ProfessionalFieldValue = { fieldId: string; value: string | null };
export type PrintableProfessionalField = { label: string; value: string };

export async function listProfessionalFields(database: Queryable, organizationId: string): Promise<ProfessionalField[]> {
  const [rows] = await database.execute<(RowDataPacket & ProfessionalField)[]>(
    `SELECT id, label, show_in_indications AS showInIndications
       FROM professional_fields WHERE organization_id = ? ORDER BY created_at, label, id`,
    [organizationId],
  );
  return rows.map(({ id, label, showInIndications }) => ({ id, label, showInIndications: Boolean(showInIndications) }));
}

export async function createProfessionalField(database: Queryable, organizationId: string, field: ProfessionalField): Promise<void> {
  await database.execute(
    "INSERT INTO professional_fields (organization_id, id, label, show_in_indications) VALUES (?, ?, ?, ?)",
    [organizationId, field.id, field.label, field.showInIndications],
  );
}

export async function updateProfessionalField(database: Queryable, organizationId: string, field: ProfessionalField): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>(
    "UPDATE professional_fields SET label = ?, show_in_indications = ? WHERE organization_id = ? AND id = ?",
    [field.label, field.showInIndications, organizationId, field.id],
  );
  return result.affectedRows > 0;
}

export async function listProfessionalFieldValues(database: Queryable, organizationId: string, professionalId: string): Promise<ProfessionalFieldValue[]> {
  const [rows] = await database.execute<(RowDataPacket & ProfessionalFieldValue)[]>(
    "SELECT field_id AS fieldId, value FROM professional_field_values WHERE organization_id = ? AND professional_id = ?",
    [organizationId, professionalId],
  );
  return rows.map(({ fieldId, value }) => ({ fieldId, value }));
}

export async function listPrintableProfessionalFields(database: Queryable, organizationId: string, professionalId: string): Promise<PrintableProfessionalField[]> {
  const [rows] = await database.execute<(RowDataPacket & PrintableProfessionalField)[]>(
    `SELECT field.label, TRIM(entry.value) AS value
       FROM professional_field_values entry
       JOIN professional_fields field ON field.organization_id = entry.organization_id AND field.id = entry.field_id
      WHERE entry.organization_id = ? AND entry.professional_id = ?
        AND field.show_in_indications = TRUE AND TRIM(entry.value) <> ''
      ORDER BY field.created_at, field.label, field.id`,
    [organizationId, professionalId],
  );
  return rows.map(({ label, value }) => ({ label, value }));
}

export async function saveProfessionalFieldValues(database: Queryable, organizationId: string, professionalId: string, values: ProfessionalFieldValue[]): Promise<void> {
  for (const { fieldId, value } of values) {
    if (value === null) {
      await database.execute(
        "DELETE FROM professional_field_values WHERE organization_id = ? AND professional_id = ? AND field_id = ?",
        [organizationId, professionalId, fieldId],
      );
    } else {
      await database.execute(
        `INSERT INTO professional_field_values (organization_id, professional_id, field_id, value)
         VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = ?`,
        [organizationId, professionalId, fieldId, value, value],
      );
    }
  }
}
