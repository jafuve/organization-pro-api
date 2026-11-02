import argon2 from "argon2";
import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { loadEnvironment } from "../config/env.js";
import { closeDatabasePool, initializeDatabasePool, withTransaction } from "../db/pool.js";

const environment = loadEnvironment();
const database = initializeDatabasePool(environment);

await withTransaction(database, async (connection) => {
  const [existing] = await connection.execute<(RowDataPacket & { id: string })[]>("SELECT id FROM users WHERE email = ?", [environment.BOOTSTRAP_ADMIN_EMAIL]);
  if (existing.length > 0) throw new Error("The bootstrap administrator already exists.");

  const organizationId = randomUUID();
  const userId = randomUUID();
  const locationId = randomUUID();
  const categoryId = randomUUID();
  await connection.execute(
    "INSERT INTO organizations (id, name, slug, timezone, currency_code, booking_policies) VALUES (?, ?, ?, 'America/Guatemala', 'GTQ', ?)",
    [organizationId, environment.BOOTSTRAP_ORGANIZATION_NAME, environment.BOOTSTRAP_ORGANIZATION_SLUG, JSON.stringify({ cancellationHours: 24, rescheduleHours: 24 })]
  );
  await connection.execute("INSERT INTO service_categories (id, organization_id, name) VALUES (?, ?, 'Otros')", [categoryId, organizationId]);
  await connection.execute("INSERT INTO locations (id, organization_id, name, timezone) VALUES (?, ?, 'Principal', 'America/Guatemala')", [locationId, organizationId]);
  await connection.execute(
    "INSERT INTO users (id, organization_id, full_name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?, 'owner', 'active')",
    [userId, organizationId, environment.BOOTSTRAP_ADMIN_NAME, environment.BOOTSTRAP_ADMIN_EMAIL, await argon2.hash(environment.BOOTSTRAP_ADMIN_PASSWORD)]
  );
  console.info(`Created ${environment.BOOTSTRAP_ADMIN_EMAIL} for ${environment.BOOTSTRAP_ORGANIZATION_NAME}.`);
});

await closeDatabasePool();
