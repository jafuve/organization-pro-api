import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Professional = { id: string; displayName: string; color: string; active: boolean; userId: string | null; userEmail: string | null; userStatus: "active" | "inactive" | null; locationIds: string[] };
type ProfessionalRow = Omit<Professional, "locationIds"> & { locationIds: string | null };

export async function listProfessionals(database: Queryable, organizationId: string): Promise<Professional[]> {
  const [rows] = await database.execute<(RowDataPacket & ProfessionalRow)[]>(
    `SELECT p.id, p.display_name AS displayName, p.color, p.active, p.user_id AS userId, u.email AS userEmail, u.status AS userStatus,
            GROUP_CONCAT(DISTINCT ps.location_id) AS locationIds
       FROM professionals p LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN professional_schedules ps ON ps.professional_id = p.id
      WHERE p.organization_id = ?
      GROUP BY p.id, p.display_name, p.color, p.active, p.user_id, u.email, u.status
      ORDER BY p.display_name`, [organizationId]
  );
  return rows.map((row) => ({ ...row, locationIds: row.locationIds ? row.locationIds.split(",") : [] }));
}

export async function findProfessional(database: Queryable, organizationId: string, id: string): Promise<Professional | undefined> {
  const [rows] = await database.execute<(RowDataPacket & ProfessionalRow)[]>(
    `SELECT p.id, p.display_name AS displayName, p.color, p.active, p.user_id AS userId, u.email AS userEmail, u.status AS userStatus,
            GROUP_CONCAT(DISTINCT ps.location_id) AS locationIds
       FROM professionals p LEFT JOIN users u ON u.id = p.user_id
       LEFT JOIN professional_schedules ps ON ps.professional_id = p.id
      WHERE p.organization_id = ? AND p.id = ?
      GROUP BY p.id, p.display_name, p.color, p.active, p.user_id, u.email, u.status`, [organizationId, id]
  );
  const professional = rows[0];
  return professional ? { ...professional, locationIds: professional.locationIds ? professional.locationIds.split(",") : [] } : undefined;
}

export async function listServiceIds(database: Queryable, organizationId: string, professionalId: string): Promise<string[]> {
  const [rows] = await database.execute<(RowDataPacket & { serviceId: string })[]>(
    `SELECT ps.service_id AS serviceId FROM professional_services ps
       JOIN professionals p ON p.id = ps.professional_id
      WHERE p.organization_id = ? AND ps.professional_id = ?`, [organizationId, professionalId]
  );
  return rows.map((row) => row.serviceId);
}

export async function createProfessional(database: Queryable, input: Omit<Professional, "locationIds" | "userStatus"> & { organizationId: string }): Promise<void> {
  await database.execute("INSERT INTO professionals (id, organization_id, user_id, display_name, color, active) VALUES (?, ?, ?, ?, ?, ?)", [input.id, input.organizationId, input.userId, input.displayName, input.color, input.active]);
}

export async function updateProfessional(database: Queryable, organizationId: string, id: string, input: Partial<Pick<Professional, "displayName" | "color" | "active">>): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>(
    "UPDATE professionals SET display_name = COALESCE(?, display_name), color = COALESCE(?, color), active = COALESCE(?, active) WHERE id = ? AND organization_id = ?",
    [input.displayName ?? null, input.color ?? null, input.active ?? null, id, organizationId]
  );
  return result.affectedRows > 0;
}

export async function belongsToOrganization(database: Queryable, id: string, organizationId: string): Promise<boolean> {
  const [rows] = await database.execute<RowDataPacket[]>("SELECT id FROM professionals WHERE id = ? AND organization_id = ?", [id, organizationId]);
  return rows.length > 0;
}

export async function replaceServices(database: Queryable, professionalId: string, serviceIds: string[]): Promise<void> {
  await database.execute("DELETE FROM professional_services WHERE professional_id = ?", [professionalId]);
  for (const serviceId of serviceIds) await database.execute("INSERT INTO professional_services (professional_id, service_id) VALUES (?, ?)", [professionalId, serviceId]);
}

export async function createUser(database: Queryable, input: { id: string; organizationId: string; fullName: string; email: string; passwordHash: string }): Promise<void> {
  await database.execute("INSERT INTO users (id, organization_id, full_name, email, password_hash, password_change_required, role, status) VALUES (?, ?, ?, ?, ?, TRUE, 'professional', 'active')", [input.id, input.organizationId, input.fullName, input.email.toLowerCase(), input.passwordHash]);
}
