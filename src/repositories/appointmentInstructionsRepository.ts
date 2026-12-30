import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Treatment = { treatment: string; quantity: string; usage: string };
export type InstructionsContent = { treatments: Treatment[]; notes: string | null };
export type AppointmentInstructions = InstructionsContent & { version: number; updatedAt: Date };

export async function findInstructions(database: Queryable, organizationId: string, appointmentId: string): Promise<AppointmentInstructions | null> {
  const [rows] = await database.execute<(RowDataPacket & {
    treatments: Treatment[] | string;
    notes: string | null;
    version: number;
    updatedAt: Date;
  })[]>(
    `SELECT treatments, notes, version, updated_at AS updatedAt
       FROM appointment_instructions WHERE organization_id = ? AND appointment_id = ?`,
    [organizationId, appointmentId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    treatments: typeof row.treatments === "string" ? JSON.parse(row.treatments) as Treatment[] : row.treatments,
    notes: row.notes,
    version: row.version,
    updatedAt: row.updatedAt,
  };
}

// Call with the parent appointment locked to serialize the version check and write.
export async function saveInstructions(database: Queryable, organizationId: string, appointmentId: string, userId: string, content: InstructionsContent): Promise<void> {
  const treatments = JSON.stringify(content.treatments);
  await database.execute(
    `INSERT INTO appointment_instructions (organization_id, appointment_id, treatments, notes, updated_by_user_id)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE treatments = ?, notes = ?, updated_by_user_id = ?,
                             version = version + 1, updated_at = CURRENT_TIMESTAMP`,
    [organizationId, appointmentId, treatments, content.notes, userId, treatments, content.notes, userId],
  );
}
