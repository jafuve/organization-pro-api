import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type OrganizationUser = { id: string; fullName: string; email: string; role: "owner" | "manager" | "professional"; status: "active" | "inactive"; lastLoginAt: string | null };

export async function listOrganizationUsers(database: Queryable, organizationId: string): Promise<OrganizationUser[]> {
  const [rows] = await database.execute<(RowDataPacket & OrganizationUser)[]>(
    "SELECT id, full_name AS fullName, email, role, status, last_login_at AS lastLoginAt FROM users WHERE organization_id = ? ORDER BY full_name",
    [organizationId]
  );
  return rows;
}
