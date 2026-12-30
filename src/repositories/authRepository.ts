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
  selectionRequired: boolean;
};

export async function memberships(database: Queryable, userId: string) {
  const [rows] = await database.execute<
    (RowDataPacket & {
      userId: string;
      organizationId: string;
      organizationName: string;
      organizationSlug: string;
      role: UserRole;
    })[]
  >(
    `SELECT u.id AS userId, o.id AS organizationId, o.name AS organizationName, o.slug AS organizationSlug, u.role
     FROM users current_member JOIN users u ON u.account_id=current_member.account_id
     JOIN organizations o ON o.id=u.organization_id
     WHERE current_member.id=? AND current_member.status='active' AND u.status='active' ORDER BY o.name, o.id`,
    [userId],
  );
  return rows;
}

export async function findAuthenticatedUserByTokenHash(
  database: Queryable,
  tokenHash: string,
): Promise<AuthenticatedUser | undefined> {
  const [rows] = await database.execute<(RowDataPacket & AuthenticatedUser)[]>(
    `SELECT u.id AS userId, u.organization_id AS organizationId, o.name AS organizationName,
            o.slug AS organizationSlug, u.full_name AS fullName, a.email, u.role, pr.id AS professionalId, a.password_change_required AS mustChangePassword, s.selection_required AS selectionRequired
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN accounts a ON a.id=u.account_id JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN professionals pr ON pr.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP() AND u.status = 'active'`,
    [tokenHash],
  );
  const user = rows[0];
  return (
    user && {
      ...user,
      mustChangePassword: Boolean(user.mustChangePassword),
      selectionRequired: Boolean(user.selectionRequired),
    }
  );
}

export async function createSession(
  database: Queryable,
  input: {
    id: string;
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    selectionRequired: boolean;
  },
): Promise<void> {
  await database.execute(
    "INSERT INTO sessions (id, user_id, token_hash, expires_at,selection_required) VALUES (?, ?, ?, ?, ?)",
    [
      input.id,
      input.userId,
      input.tokenHash,
      input.expiresAt,
      input.selectionRequired,
    ],
  );
}

export async function deleteSession(
  database: Queryable,
  tokenHash: string,
): Promise<void> {
  await database.execute("DELETE FROM sessions WHERE token_hash = ?", [
    tokenHash,
  ]);
}

export async function markLogin(
  database: Queryable,
  userId: string,
): Promise<void> {
  await database.execute(
    "UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?",
    [userId],
  );
}
