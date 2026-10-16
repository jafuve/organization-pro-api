import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2";
import { loadEnvironment } from "../config/env.js";
import { closeDatabasePool, initializeDatabasePool } from "./pool.js";

const migrationDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");

async function run(): Promise<void> {
  const environment = loadEnvironment();
  const database = initializeDatabasePool(environment);
  await database.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  const files = (await readdir(migrationDirectory)).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    const [applied] = await database.execute<(RowDataPacket & { id: string })[]>("SELECT id FROM schema_migrations WHERE id = ?", [file]);
    if (applied.length > 0) continue;
    const sql = await readFile(path.join(migrationDirectory, file), "utf8");
    const connection = await database.getConnection();
    try {
      await connection.beginTransaction();
      for (const statement of sql.split("-- migration-break").map((item) => item.trim()).filter(Boolean)) {
        await connection.query(statement);
      }
      await connection.execute("INSERT INTO schema_migrations (id) VALUES (?)", [file]);
      await connection.commit();
      console.info(`Applied ${file}`);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
  await closeDatabasePool();
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
