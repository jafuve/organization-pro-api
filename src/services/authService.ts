import { createHash, randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import type { RowDataPacket, ResultSetHeader } from "mysql2";
import type { Environment } from "../config/env.js";
import {
  getDatabasePool,
  withTransaction,
  type Queryable,
} from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as repo from "../repositories/authRepository.js";
import { createAccount, createBusiness } from "./accountService.js";

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const invalid = () =>
  new AppError(401, "INVALID_CREDENTIALS", "Correo o contraseña incorrectos.");

async function startSession(
  db: Queryable,
  env: Environment,
  accountId: string,
) {
  const [members] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM users WHERE account_id=? AND status='active' ORDER BY id FOR UPDATE",
    [accountId],
  );
  if (!members.length) throw invalid();
  const userId = members[0].id;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600000);
  const tokenHash = hashToken(token);
  await repo.createSession(db, {
    id: randomUUID(),
    userId,
    tokenHash,
    expiresAt,
    selectionRequired: members.length > 1,
  });
  if (members.length === 1) await repo.markLogin(db, userId);
  const user = await repo.findAuthenticatedUserByTokenHash(db, tokenHash);
  if (!user) throw invalid();
  return { token, expiresAt, user };
}
export async function register(
  env: Environment,
  input: { email: string; password: string; fullName: string; name: string },
) {
  const hash = await argon2.hash(input.password);
  return withTransaction(getDatabasePool(), async (db) => {
    const accountId = await createAccount(db, input.email, hash);
    await createBusiness(db, accountId, input.fullName, input.name);
    return startSession(db, env, accountId);
  });
}
export async function login(env: Environment, email: string, password: string) {
  const pool = getDatabasePool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    "SELECT id,password_hash FROM accounts WHERE email=?",
    [email.toLowerCase()],
  );
  const account = rows[0];
  if (!account || !(await argon2.verify(account.password_hash, password)))
    throw invalid();
  return withTransaction(pool, async (db) => {
    const [current] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM accounts WHERE id=? AND BINARY password_hash=? FOR UPDATE",
      [account.id, account.password_hash],
    );
    if (!current.length) throw invalid();
    return startSession(db, env, account.id);
  });
}
export async function authenticate(token: string) {
  return repo.findAuthenticatedUserByTokenHash(
    getDatabasePool(),
    hashToken(token),
  );
}
export async function logout(token: string) {
  await repo.deleteSession(getDatabasePool(), hashToken(token));
}

export async function selectBusiness(
  token: string,
  userId: string,
  input: { organizationId: string } | { name: string; fullName: string },
) {
  return withTransaction(getDatabasePool(), async (db) => {
    const tokenHash = hashToken(token);
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT u.account_id FROM sessions s JOIN users u ON u.id=s.user_id JOIN accounts a ON a.id=u.account_id
 WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>UTC_TIMESTAMP() AND u.status='active' AND a.password_change_required=FALSE FOR UPDATE`,
      [tokenHash, userId],
    );
    if (!rows.length) throw invalid();
    const organizationId =
      "organizationId" in input
        ? input.organizationId
        : await createBusiness(
            db,
            rows[0].account_id,
            input.fullName,
            input.name,
          );
    const member = (await repo.memberships(db, userId)).find(
      (m) => m.organizationId === organizationId,
    );
    if (!member)
      throw new AppError(403, "NO_ACCESS", "No tienes acceso a este negocio.");
    await db.execute(
      "UPDATE sessions SET user_id=?, selection_required=FALSE WHERE token_hash=?",
      [member.userId, tokenHash],
    );
    await repo.markLogin(db, member.userId);
    const user = await repo.findAuthenticatedUserByTokenHash(db, tokenHash);
    if (!user) throw invalid();
    return user;
  });
}

export async function changePassword(
  userId: string,
  password: string,
  token: string,
) {
  const hash = await argon2.hash(password);
  await withTransaction(getDatabasePool(), async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE accounts a JOIN users u ON u.account_id=a.id JOIN sessions s ON s.user_id=u.id
 SET a.password_hash=?,a.password_change_required=FALSE,a.link_hash=NULL WHERE u.id=? AND s.token_hash=? AND s.expires_at>UTC_TIMESTAMP()`,
      [hash, userId, hashToken(token)],
    );
    if (!result.affectedRows) throw invalid();
    await db.execute(
      `DELETE s FROM sessions s JOIN users u ON u.id=s.user_id JOIN users actor ON actor.account_id=u.account_id WHERE actor.id=? AND s.token_hash<>?`,
      [userId, hashToken(token)],
    );
  });
}
