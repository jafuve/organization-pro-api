import "dotenv/config";
import { z } from "zod";

const storageValue = z.string().trim().optional().transform(value => value || undefined);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_HOST: z.string().min(1),
  DATABASE_PORT: z.coerce.number().int().positive().default(3306),
  DATABASE_NAME: z.string().min(1),
  DATABASE_USER: z.string().min(1),
  DATABASE_PASSWORD: z.string(),
  DATABASE_CONNECTION_LIMIT: z.coerce.number().int().positive().default(10),
  UI_ORIGIN: z.string().url().default("http://localhost:5173"),
  UI_ORIGINS: z.string().optional(),
  STORAGE_ENDPOINT: storageValue.pipe(z.string().url().optional()),
  STORAGE_BUCKET: storageValue,
  STORAGE_ACCESS_KEY: storageValue,
  STORAGE_SECRET_KEY: storageValue,
  STORAGE_REGION: storageValue,
  SESSION_COOKIE_NAME: z.string().min(1).default("kronely_session"),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().max(24 * 90).default(168),
  BOOTSTRAP_ORGANIZATION_NAME: z.string().min(1).default("Kronely Demo"),
  BOOTSTRAP_ORGANIZATION_SLUG: z.string().min(3).max(80).default("kronely-demo"),
  BOOTSTRAP_ADMIN_NAME: z.string().min(1).default("Administrador"),
  BOOTSTRAP_ADMIN_EMAIL: z.string().email().default("admin@kronely.local"),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).default("change-this-before-production")
});

export type Environment = z.infer<typeof schema>;

export function loadEnvironment(): Environment {
  return schema.parse(process.env);
}
