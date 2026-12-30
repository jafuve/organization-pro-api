import mysql from "mysql2/promise";
import { execFileSync } from "node:child_process";

const env = process.env;
if (!/^[A-Za-z0-9+/]{43}=$/.test(env.RECORDS_ENCRYPTION_KEY ?? "")) {
  throw new Error("Configura RECORDS_ENCRYPTION_KEY con 32 bytes en Base64.");
}
const db = await mysql.createConnection({
  port: Number(env.DATABASE_PORT || 3306), host: env.DATABASE_HOST, user: env.DATABASE_USER,
  password: env.DATABASE_PASSWORD, database: env.DATABASE_NAME
});
try {
  const [tables] = await db.query("SHOW TABLES");
  if (tables.length) {
    const [rows] = await db.execute("SELECT id FROM schema_migrations WHERE id = ?",
      ["010_reset_customers_and_split_names.sql"]);
    if (!rows.length) throw new Error("Migración 010 destructiva pendiente. Revisa el respaldo y el esquema.");
  }
} finally {
  await db.end();
}
execFileSync(process.execPath, ["dist/db/migrate.js"], { stdio: "inherit" });
await import("../dist/index.js");
