import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Organization = { id: string; name: string; slug: string; timezone: string; currencyCode: string; brandName: string | null; logoVersion: string | null; address: string | null; phone: string | null; publicBookingEnabled: boolean; bookingPolicies: Record<string, unknown> };

export async function findOrganization(database: Queryable, organizationId: string): Promise<Organization | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Organization)[]>(
    `SELECT id, name, slug, timezone, currency_code AS currencyCode, brand_name AS brandName,
            logo_url AS logoVersion, address, phone, public_booking_enabled AS publicBookingEnabled, booking_policies AS bookingPolicies
       FROM organizations WHERE id = ?`, [organizationId]
  );
  const organization = rows[0];
  if (!organization) return undefined;
  return { ...organization, publicBookingEnabled: Boolean(organization.publicBookingEnabled), bookingPolicies: typeof organization.bookingPolicies === "string" ? JSON.parse(organization.bookingPolicies) as Record<string, unknown> : organization.bookingPolicies };
}

export async function updateOrganization(database: Queryable, organizationId: string, input: Partial<Pick<Organization, "name" | "brandName" | "logoVersion" | "address" | "phone" | "publicBookingEnabled" | "bookingPolicies">>): Promise<void> {
  const assignments: string[] = [];
  const values: (string | boolean | null)[] = [];
  if (input.name !== undefined) { assignments.push("name = ?"); values.push(input.name); }
  if (input.brandName !== undefined) { assignments.push("brand_name = ?"); values.push(input.brandName); }
  if (input.logoVersion !== undefined) { assignments.push("logo_url = ?"); values.push(input.logoVersion); }
  if (input.address !== undefined) { assignments.push("address = ?"); values.push(input.address); }
  if (input.phone !== undefined) { assignments.push("phone = ?"); values.push(input.phone); }
  if (input.publicBookingEnabled !== undefined) { assignments.push("public_booking_enabled = ?"); values.push(input.publicBookingEnabled); }
  if (input.bookingPolicies !== undefined) { assignments.push("booking_policies = ?"); values.push(JSON.stringify(input.bookingPolicies)); }
  if (assignments.length === 0) return;
  await database.execute(`UPDATE organizations SET ${assignments.join(", ")} WHERE id = ?`, [...values, organizationId]);
}

export async function lockLogoVersion(database: Queryable, organizationId: string) {
  const [rows] = await database.execute<(RowDataPacket & {logoVersion:string|null})[]>(
    "SELECT logo_url AS logoVersion FROM organizations WHERE id=? FOR UPDATE", [organizationId]
  );
  return rows[0]?.logoVersion;
}
