import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";

const digest = (code: string) =>
  createHash("sha256").update(code).digest("hex");

export async function issueLinkCode(db: Queryable, userId: string) {
  const code = randomBytes(12).toString("hex");
  await db.execute(
    "UPDATE accounts a JOIN users u ON u.account_id=a.id SET a.link_hash=?, a.link_expires_at=UTC_TIMESTAMP()+INTERVAL 15 MINUTE WHERE u.id=?",
    [digest(code), userId],
  );
  return code;
}

export async function createAccount(
  db: Queryable,
  email: string,
  hash: string,
  temporary = false,
) {
  const id = randomUUID();
  try {
    await db.execute(
      "INSERT INTO accounts (id,email,password_hash,password_change_required) VALUES (?,?,?,?)",
      [id, email.trim().toLowerCase(), hash, temporary],
    );
    return id;
  } catch (error) {
    if ((error as { code?: string }).code === "ER_DUP_ENTRY")
      throw new AppError(
        409,
        "ACCOUNT_EXISTS",
        temporary
          ? "Esa cuenta ya existe. Solicita a la persona un código de vinculación."
          : "Ese correo ya tiene una cuenta. Inicia sesión para crear otro negocio.",
      );
    throw error;
  }
}

export async function teamAccount(
  db: Queryable,
  email: string,
  hash: string,
  code?: string,
) {
  if (!code) return createAccount(db, email, hash, true);
  const [result] = await db.execute<ResultSetHeader>(
    "UPDATE accounts SET link_hash=NULL, link_expires_at=NULL WHERE email=? AND link_hash=? AND link_expires_at>UTC_TIMESTAMP() AND password_change_required=FALSE",
    [email.toLowerCase(), digest(code)],
  );
  if (!result.affectedRows)
    throw new AppError(
      400,
      "INVALID_LINK",
      "El código no corresponde al correo, ya se usó o caducó.",
    );
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM accounts WHERE email=?",
    [email.toLowerCase()],
  );
  return rows[0].id as string;
}

export async function createBusiness(
  db: Queryable,
  accountId: string,
  fullName: string,
  name: string,
  slug?: string,
) {
  const organizationId = randomUUID();
  const userId = randomUUID();
  const base =
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 70)
      .replace(/^-|-$/g, "") || "negocio";
  await db.execute(
    "INSERT INTO organizations (id,name,slug,timezone,currency_code,booking_policies) VALUES (?,?,?,'America/Guatemala','GTQ',?)",
    [
      organizationId,
      name,
      slug ?? base + "-" + organizationId.slice(0, 8),
      JSON.stringify({ cancellationHours: 24, rescheduleHours: 24 }),
    ],
  );
  await db.execute(
    "INSERT INTO service_categories (id,organization_id,name) VALUES (?,?,'Otros')",
    [randomUUID(), organizationId],
  );
  await db.execute(
    "INSERT INTO locations (id,organization_id,name,timezone) VALUES (?,?,'Principal','America/Guatemala')",
    [randomUUID(), organizationId],
  );
  await db.execute(
    "INSERT INTO users (id,organization_id,account_id,full_name,role,status) VALUES (?,?,?,?,'owner','active')",
    [userId, organizationId, accountId, fullName],
  );
  return organizationId;
}
