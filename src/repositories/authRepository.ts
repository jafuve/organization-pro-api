import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type UserRole = "owner" | "manager" | "professional" | "staff";
export type AuthenticatedUser = {
  userId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  fullName: string;
  email: string;
  role: UserRole;
  professionalId: string | null;
  mustChangePassword: boolean;
};

type AuthRow = RowDataPacket & AuthenticatedUser & { passwordHash: string };

export async function findUserForLogin(database: Queryable, organizationSlug: string, email: string): Promise<AuthRow | undefined> {
  const [rows] = await database.execute<AuthRow[]>(
    `SELECT u.id AS userId, u.organization_id AS organizationId, o.name AS organizationName,
            o.slug AS organizationSlug, u.full_name AS fullName, u.email, u.role, pr.id AS professionalId, u.password_change_required AS mustChangePassword,
            u.password_hash AS passwordHash
       FROM users u
       JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN professionals pr ON pr.user_id = u.id
      WHERE o.slug = ? AND u.email = ? AND u.status = 'active'`,
    [organizationSlug, email.toLowerCase()]
  );
  return rows[0];
}

export async function findAuthenticatedUserByTokenHash(database: Queryable, tokenHash: string): Promise<AuthenticatedUser | undefined> {
  const [rows] = await database.execute<(RowDataPacket & AuthenticatedUser)[]>(
    `SELECT u.id AS userId, u.organization_id AS organizationId, o.name AS organizationName,
            o.slug AS organizationSlug, u.full_name AS fullName, u.email, u.role, pr.id AS professionalId, u.password_change_required AS mustChangePassword
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN professionals pr ON pr.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active'`,
    [tokenHash]
  );
  return rows[0];
}

export async function createSession(database: Queryable, input: { id: string; userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
  await database.execute("INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)", [input.id, input.userId, input.tokenHash, input.expiresAt]);
}

export async function deleteSession(database: Queryable, tokenHash: string): Promise<void> {
  await database.execute("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
}

export async function markLogin(database: Queryable, userId: string): Promise<void> {
  await database.execute("UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?", [userId]);
}

export async function changePassword(database: Queryable, userId: string, passwordHash: string): Promise<void> {
  await database.execute("UPDATE users SET password_hash = ?, password_change_required = FALSE WHERE id = ?", [passwordHash, userId]);
}
