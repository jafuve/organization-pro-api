import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Service = { id: string; name: string; description: string | null; durationMinutes: number; price: number; active: boolean; categoryId: string; categoryName: string };
export type ServicePriceRule = { id: string; serviceId: string; weekday: number; startsAt: string; endsAt: string; price: number };

export async function listServices(database: Queryable, organizationId: string): Promise<Service[]> {
  const [rows] = await database.execute<(RowDataPacket & Service)[]>(
    `SELECT service.id, service.name, service.description, service.duration_minutes AS durationMinutes, service.price, service.active,
      service.category_id AS categoryId, category.name AS categoryName
    FROM services AS service
    JOIN service_categories AS category ON category.id = service.category_id
    WHERE service.organization_id = ? ORDER BY category.name, service.name`, [organizationId]
  );
  return rows;
}

export async function findService(database: Queryable, organizationId: string, id: string): Promise<Service | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Service)[]>(
    `SELECT service.id, service.name, service.description, service.duration_minutes AS durationMinutes, service.price, service.active,
      service.category_id AS categoryId, category.name AS categoryName
    FROM services AS service
    JOIN service_categories AS category ON category.id = service.category_id
    WHERE service.organization_id = ? AND service.id = ?`, [organizationId, id]
  );
  return rows[0];
}

export async function listPriceRules(database: Queryable, organizationId: string, serviceId: string): Promise<ServicePriceRule[]> {
  const [rows] = await database.execute<(RowDataPacket & ServicePriceRule)[]>(
    `SELECT rule.id, rule.service_id AS serviceId, rule.weekday, TIME_FORMAT(rule.starts_at, '%H:%i') AS startsAt,
            TIME_FORMAT(rule.ends_at, '%H:%i') AS endsAt, rule.price
       FROM service_price_rules rule JOIN services service ON service.id = rule.service_id
      WHERE service.organization_id = ? AND rule.service_id = ?
      ORDER BY rule.weekday, rule.starts_at`, [organizationId, serviceId]
  );
  return rows;
}

export async function replacePriceRules(database: Queryable, serviceId: string, rules: Omit<ServicePriceRule, "id" | "serviceId">[]): Promise<void> {
  await database.execute("DELETE FROM service_price_rules WHERE service_id = ?", [serviceId]);
  for (const rule of rules) await database.execute(
    "INSERT INTO service_price_rules (id, service_id, weekday, starts_at, ends_at, price) VALUES (?, ?, ?, ?, ?, ?)",
    [randomUUID(), serviceId, rule.weekday, rule.startsAt, rule.endsAt, rule.price]
  );
}

export async function createService(database: Queryable, input: Omit<Service, "categoryName"> & { organizationId: string }): Promise<void> {
  await database.execute("INSERT INTO services (id, organization_id, category_id, name, description, duration_minutes, price, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [input.id, input.organizationId, input.categoryId, input.name, input.description, input.durationMinutes, input.price, input.active]);
}

export async function updateService(database: Queryable, organizationId: string, id: string, input: Partial<Omit<Service, "id" | "categoryName">>): Promise<boolean> {
  const assignments: string[] = [];
  const values: (string | number | boolean | null)[] = [];
  if (input.name !== undefined) { assignments.push("name = ?"); values.push(input.name); }
  if (input.description !== undefined) { assignments.push("description = ?"); values.push(input.description); }
  if (input.durationMinutes !== undefined) { assignments.push("duration_minutes = ?"); values.push(input.durationMinutes); }
  if (input.price !== undefined) { assignments.push("price = ?"); values.push(input.price); }
  if (input.active !== undefined) { assignments.push("active = ?"); values.push(input.active); }
  if (input.categoryId !== undefined) { assignments.push("category_id = ?"); values.push(input.categoryId); }
  if (assignments.length === 0) return false;
  const [result] = await database.execute<ResultSetHeader>(
    `UPDATE services SET ${assignments.join(", ")} WHERE id = ? AND organization_id = ?`,
    [...values, id, organizationId]
  );
  return result.affectedRows > 0;
}

export async function countServicesOwned(database: Queryable, organizationId: string, serviceIds: string[]): Promise<number> {
  if (serviceIds.length === 0) return 0;
  const placeholders = serviceIds.map(() => "?").join(",");
  const [rows] = await database.query<(RowDataPacket & { total: number })[]>(`SELECT COUNT(*) AS total FROM services WHERE organization_id = ? AND id IN (${placeholders})`, [organizationId, ...serviceIds]);
  return rows[0].total;
}
