import argon2 from "argon2";
import { loadEnvironment } from "../config/env.js";
import {
  closeDatabasePool,
  initializeDatabasePool,
  withTransaction,
} from "../db/pool.js";
import { createAccount, createBusiness } from "../services/accountService.js";

const env = loadEnvironment();
if (
  env.NODE_ENV === "production" &&
  env.BOOTSTRAP_ADMIN_PASSWORD === "change-this-before-production"
)
  throw new Error("Configure BOOTSTRAP_ADMIN_PASSWORD before bootstrap.");
try {
  await withTransaction(initializeDatabasePool(env), async (db) => {
    const account = await createAccount(
      db,
      env.BOOTSTRAP_ADMIN_EMAIL,
      await argon2.hash(env.BOOTSTRAP_ADMIN_PASSWORD),
    );
    await createBusiness(
      db,
      account,
      env.BOOTSTRAP_ADMIN_NAME,
      env.BOOTSTRAP_ORGANIZATION_NAME,
      env.BOOTSTRAP_ORGANIZATION_SLUG,
    );
  });
  console.info("Administrator created.");
} finally {
  await closeDatabasePool();
}
