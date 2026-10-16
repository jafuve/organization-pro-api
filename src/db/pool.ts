import mysql, { type Pool, type PoolConnection, type PoolOptions } from "mysql2/promise";
import type { Environment } from "../config/env.js";

export type Queryable = Pool | PoolConnection;

let pool: Pool | undefined;

export function initializeDatabasePool(environment: Environment): Pool {
  const options: PoolOptions = {
    host: environment.DATABASE_HOST,
    port: environment.DATABASE_PORT,
    database: environment.DATABASE_NAME,
    user: environment.DATABASE_USER,
    password: environment.DATABASE_PASSWORD,
    connectionLimit: environment.DATABASE_CONNECTION_LIMIT,
    timezone: "Z",
    decimalNumbers: true
  };
  pool = mysql.createPool(options);
  return pool;
}

export function getDatabasePool(): Pool {
  if (!pool) throw new Error("Database pool has not been initialized.");
  return pool;
}

export async function closeDatabasePool(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

export async function withTransaction<T>(database: Pool, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await database.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
