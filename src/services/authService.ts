import argon2 from "argon2";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Environment } from "../config/env.js";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as authRepository from "../repositories/authRepository.js";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function login(environment: Environment, organizationSlug: string, email: string, password: string) {
  const database = getDatabasePool();
  const user = await authRepository.findUserForLogin(database, organizationSlug, email);
  if (!user || !(await argon2.verify(user.passwordHash, password))) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Organization, email, or password is incorrect.");
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + environment.SESSION_TTL_HOURS * 60 * 60 * 1000);
  await withTransaction(database, async (connection) => {
    await authRepository.createSession(connection, { id: randomUUID(), userId: user.userId, tokenHash: hashToken(token), expiresAt });
    await authRepository.markLogin(connection, user.userId);
  });
  const { passwordHash, ...authenticatedUser } = user;
  void passwordHash;
  return { token, expiresAt, user: authenticatedUser };
}

export async function authenticate(token: string) {
  return authRepository.findAuthenticatedUserByTokenHash(getDatabasePool(), hashToken(token));
}

export async function logout(token: string): Promise<void> {
  await authRepository.deleteSession(getDatabasePool(), hashToken(token));
}

export async function changePassword(userId: string, password: string): Promise<void> {
  await authRepository.changePassword(getDatabasePool(), userId, await argon2.hash(password));
}
