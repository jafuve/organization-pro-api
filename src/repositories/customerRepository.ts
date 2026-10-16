import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Customer = { id: string; fullName: string; email: string | null; phone: string | null; notes: string | null };

export async function listCustomers(database: Queryable, organizationId: string, search?: string): Promise<Customer[]> {
  const term = search?.trim();
  const [rows] = await database.execute<(RowDataPacket & Customer)[]>(
    `SELECT id, full_name AS fullName, email, phone, notes FROM customers WHERE organization_id = ?
      AND (? IS NULL OR full_name LIKE ? OR email LIKE ? OR phone LIKE ?) ORDER BY full_name LIMIT 50`,
    [organizationId, term || null, `%${term ?? ""}%`, `%${term ?? ""}%`, `%${term ?? ""}%`]
  );
  return rows;
}

export async function findCustomer(database: Queryable, organizationId: string, id: string): Promise<Customer | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Customer)[]>("SELECT id, full_name AS fullName, email, phone, notes FROM customers WHERE organization_id = ? AND id = ?", [organizationId, id]);
  return rows[0];
}

export async function createCustomer(database: Queryable, organizationId: string, input: Omit<Customer, "id">): Promise<Customer> {
  const customer: Customer = { id: randomUUID(), ...input };
  await database.execute("INSERT INTO customers (id, organization_id, full_name, email, phone, notes) VALUES (?, ?, ?, ?, ?, ?)", [customer.id, organizationId, customer.fullName, customer.email, customer.phone, customer.notes]);
  return customer;
}
