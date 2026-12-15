import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type OrganizationUser = { id: string; fullName: string; email: string; role: "owner" | "manager" | "professional"; status: "active" | "inactive"; lastLoginAt: string | null; accessProfiles: string[] };

export async function listOrganizationUsers(database: Queryable, organizationId: string): Promise<OrganizationUser[]> {
  const [rows] = await database.execute<(RowDataPacket & Omit<OrganizationUser, "accessProfiles"> & { accessProfiles: string | null })[]>(
    `SELECT u.id, u.full_name AS fullName, u.email, u.role, u.status, u.last_login_at AS lastLoginAt, GROUP_CONCAT(DISTINCT ap.name ORDER BY ap.name) AS accessProfiles
       FROM users u LEFT JOIN professionals p ON p.user_id = u.id AND p.organization_id = u.organization_id
       LEFT JOIN professional_access_profiles pap ON pap.professional_id = p.id AND pap.organization_id = u.organization_id
       LEFT JOIN access_profiles ap ON ap.id = pap.access_profile_id AND ap.organization_id = u.organization_id
      WHERE u.organization_id = ? GROUP BY u.id, u.full_name, u.email, u.role, u.status, u.last_login_at ORDER BY u.full_name`,
    [organizationId]
  );
  return rows.map((row) => ({ ...row, accessProfiles: typeof row.accessProfiles === "string" ? row.accessProfiles.split(",") : [] }));
}
export async function insertOrganizationUser(database: Queryable, input: { id: string; organizationId: string; fullName: string; email: string; passwordHash: string; role: "manager" }) { await database.execute("INSERT INTO users (id, organization_id, full_name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?, ?, 'active')", [input.id, input.organizationId, input.fullName, input.email.toLowerCase(), input.passwordHash, input.role]); }
