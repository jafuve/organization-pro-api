import type { RowDataPacket } from "mysql2";
import type { ResultSetHeader } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type OrganizationUser = { id: string; fullName: string; email: string; role: "owner" | "manager" | "professional" | "staff"; status: "active" | "inactive"; lastLoginAt: string | null; accessProfiles: string[] };

export async function listOrganizationUsers(database: Queryable, organizationId: string): Promise<OrganizationUser[]> {
  const [rows] = await database.execute<(RowDataPacket & Omit<OrganizationUser, "accessProfiles"> & { accessProfiles: string | null })[]>(
    `SELECT u.id, u.full_name AS fullName, u.email, u.role, u.status, u.last_login_at AS lastLoginAt, GROUP_CONCAT(DISTINCT memberships.name ORDER BY memberships.name) AS accessProfiles
       FROM users u
       LEFT JOIN (
         SELECT p.organization_id, p.user_id, ap.name
           FROM professionals p
           JOIN professional_access_profiles pap ON pap.organization_id = p.organization_id AND pap.professional_id = p.id
           JOIN access_profiles ap ON ap.organization_id = pap.organization_id AND ap.id = pap.access_profile_id
         UNION ALL
         SELECT uap.organization_id, uap.user_id, ap.name
           FROM user_access_profiles uap
           JOIN access_profiles ap ON ap.organization_id = uap.organization_id AND ap.id = uap.access_profile_id
       ) memberships ON memberships.organization_id = u.organization_id AND memberships.user_id = u.id
      WHERE u.organization_id = ? GROUP BY u.id, u.full_name, u.email, u.role, u.status, u.last_login_at ORDER BY u.full_name`,
    [organizationId]
  );
  return rows.map((row) => ({ ...row, accessProfiles: typeof row.accessProfiles === "string" ? row.accessProfiles.split(",") : [] }));
}
export async function insertOrganizationUser(database: Queryable, input: { id: string; organizationId: string; fullName: string; email: string; passwordHash: string; role: "manager" | "staff" }) { await database.execute("INSERT INTO users (id, organization_id, full_name, email, password_hash, password_change_required, role, status) VALUES (?, ?, ?, ?, ?, TRUE, ?, 'active')", [input.id, input.organizationId, input.fullName, input.email.toLowerCase(), input.passwordHash, input.role]); }

export async function updateOrganizationUser(database: Queryable, organizationId: string, id: string, input: { fullName: string; email: string; passwordHash?: string }): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>("UPDATE users SET full_name = ?, email = ?, password_hash = COALESCE(?, password_hash), password_change_required = IF(? IS NULL, password_change_required, TRUE) WHERE organization_id = ? AND id = ?", [input.fullName, input.email.toLowerCase(), input.passwordHash ?? null, input.passwordHash ?? null, organizationId, id]);
  return result.affectedRows > 0;
}

/** Owners are the last administrative authority and cannot be archived from this surface. */
export async function updateOrganizationUserStatus(database: Queryable, organizationId: string, id: string, status: "active" | "inactive"): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>("UPDATE users SET status = ? WHERE organization_id = ? AND id = ? AND role <> 'owner'", [status, organizationId, id]);
  return result.affectedRows > 0;
}
