import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Customer = { id: string; customerNumber: string; firstName: string; lastName: string; birthDate: string | null; identityDocument: string | null; gender: string | null; email: string | null; phone: string | null; address: string | null; locality: string | null; city: string | null; notes: string | null; status: "active" | "inactive" };
const customerColumns = "id, customer_number AS customerNumber, first_name AS firstName, last_name AS lastName, birth_date AS birthDate, identity_document AS identityDocument, gender, email, phone, address, locality, city, notes, status";

export async function listCustomers(database: Queryable, organizationId: string, search?: string): Promise<Customer[]> {
  const term = search?.trim();
  const [rows] = await database.execute<(RowDataPacket & Customer)[]>(
    `SELECT ${customerColumns} FROM customers WHERE organization_id = ?
      AND (? IS NULL OR first_name LIKE ? OR last_name LIKE ? OR CONCAT(first_name, ' ', last_name) LIKE ? OR email LIKE ? OR phone LIKE ?) ORDER BY last_name, first_name LIMIT 50`,
    [organizationId, term || null, `%${term ?? ""}%`, `%${term ?? ""}%`, `%${term ?? ""}%`, `%${term ?? ""}%`, `%${term ?? ""}%`]
  );
  return rows;
}

export async function searchCustomers(database: Queryable, organizationId: string, query: string, limit: number): Promise<{ customers: Customer[]; hasMore: boolean }> {
  const term = query.trim();
  const [rows] = await database.execute<(RowDataPacket & Customer)[]>(
    `SELECT ${customerColumns} FROM customers WHERE organization_id = ?
      AND (first_name LIKE ? OR last_name LIKE ? OR CONCAT(first_name, ' ', last_name) LIKE ? OR email LIKE ? OR phone LIKE ?) ORDER BY last_name, first_name LIMIT ?`,
    [organizationId, `%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`, limit + 1]
  );
  return { customers: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function findCustomerDuplicates(database: Queryable, organizationId: string, email: string | null, phone: string | null): Promise<Customer[]> {
  if (!email && !phone) return [];
  const [rows] = await database.execute<(RowDataPacket & Customer)[]>(
    `SELECT ${customerColumns} FROM customers WHERE organization_id = ?
      AND ((? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND phone = ?)) ORDER BY last_name, first_name LIMIT 10`,
    [organizationId, email, email, phone, phone]
  );
  return rows;
}

export async function findCustomer(database: Queryable, organizationId: string, id: string): Promise<Customer | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Customer)[]>(`SELECT ${customerColumns} FROM customers WHERE organization_id = ? AND id = ?`, [organizationId, id]);
  return rows[0];
}

export async function createCustomer(database: Queryable, organizationId: string, input: Omit<Customer, "id" | "customerNumber" | "status"> & { status?: Customer["status"] }): Promise<Customer> {
  const customer: Customer = { id: randomUUID(), customerNumber: `C-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`, status: "active", ...input };
  await database.execute("INSERT INTO customers (id, customer_number, organization_id, first_name, last_name, birth_date, identity_document, gender, email, phone, address, locality, city, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [customer.id, customer.customerNumber, organizationId, customer.firstName, customer.lastName, customer.birthDate, customer.identityDocument, customer.gender, customer.email, customer.phone, customer.address, customer.locality, customer.city, customer.notes, customer.status]);
  return customer;
}

export async function updateCustomer(database: Queryable, organizationId: string, id: string, input: Omit<Customer, "id" | "customerNumber" | "status">): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>("UPDATE customers SET first_name = ?, last_name = ?, birth_date = ?, identity_document = ?, gender = ?, email = ?, phone = ?, address = ?, locality = ?, city = ?, notes = ? WHERE organization_id = ? AND id = ?", [input.firstName, input.lastName, input.birthDate, input.identityDocument, input.gender, input.email, input.phone, input.address, input.locality, input.city, input.notes, organizationId, id]);
  return result.affectedRows > 0;
}

export async function updateCustomerStatus(database: Queryable, organizationId: string, id: string, status: Customer["status"]): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>("UPDATE customers SET status = ? WHERE organization_id = ? AND id = ?", [status, organizationId, id]);
  return result.affectedRows > 0;
}
