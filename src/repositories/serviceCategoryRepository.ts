import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type ServiceCategory = { id: string; name: string };

export async function listServiceCategories(database: Queryable, organizationId: string): Promise<ServiceCategory[]> {
  const [rows] = await database.execute<(RowDataPacket & ServiceCategory)[]>(
    "SELECT id, name FROM service_categories WHERE organization_id = ? ORDER BY name",
    [organizationId]
  );
  return rows;
}

export async function createServiceCategory(database: Queryable, input: ServiceCategory & { organizationId: string }): Promise<void> {
  await database.execute(
    "INSERT INTO service_categories (id, organization_id, name) VALUES (?, ?, ?)",
    [input.id, input.organizationId, input.name]
  );
}

export async function categoryBelongsToOrganization(database: Queryable, organizationId: string, categoryId: string): Promise<boolean> {
  const [rows] = await database.execute<RowDataPacket[]>(
    "SELECT id FROM service_categories WHERE id = ? AND organization_id = ? LIMIT 1",
    [categoryId, organizationId]
  );
  return rows.length > 0;
}
