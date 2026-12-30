import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2";
import { loadEnvironment } from "../config/env.js";
import { closeDatabasePool, initializeDatabasePool } from "./pool.js";

const migrationDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");

type MysqlSchemaError = {
  code?: string;
  errno?: number;
  sqlMessage?: string;
};

/**
 * DDL statements are implicitly committed by MySQL, so a failed migration can
 * leave an object created even when its row was not written to
 * `schema_migrations`. Treat only duplicate-schema errors as reconciled work;
 * every other error must still stop the migration.
 */
function isExistingSchemaObjectError(error: unknown): error is MysqlSchemaError {
  const code = (error as MysqlSchemaError)?.code;
  return ["ER_TABLE_EXISTS_ERROR", "ER_DUP_FIELDNAME", "ER_DUP_KEYNAME", "ER_FK_DUP_NAME"].includes(code ?? "");
}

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
        try {
          await connection.query(statement);
        } catch (error) {
          if (file === "024_accounts.sql" && (error as MysqlSchemaError).code === "ER_DUP_ENTRY") {
            throw new Error("Hay correos duplicados. Revisa las identidades según LOCAL_SETUP.md antes de volver a migrar.");
          }
          if (!isExistingSchemaObjectError(error)) throw error;
          console.info(`Reconciled existing schema object while applying ${file}: ${(error as MysqlSchemaError).code}`);
        }
      }
      await connection.execute("INSERT IGNORE INTO schema_migrations (id) VALUES (?)", [file]);
      await connection.commit();
      console.info(`Applied ${file}`);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

run().finally(closeDatabasePool).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
