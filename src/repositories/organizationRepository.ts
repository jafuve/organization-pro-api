import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Organization = { id: string; name: string; slug: string; timezone: string; currencyCode: string; brandName: string | null; logoUrl: string | null; publicBookingEnabled: boolean; bookingPolicies: Record<string, unknown> };

export async function findOrganization(database: Queryable, organizationId: string): Promise<Organization | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Organization)[]>(
    `SELECT id, name, slug, timezone, currency_code AS currencyCode, brand_name AS brandName,
            logo_url AS logoUrl, public_booking_enabled AS publicBookingEnabled, booking_policies AS bookingPolicies
       FROM organizations WHERE id = ?`, [organizationId]
  );
  const organization = rows[0];
  if (!organization) return undefined;
  return { ...organization, publicBookingEnabled: Boolean(organization.publicBookingEnabled), bookingPolicies: typeof organization.bookingPolicies === "string" ? JSON.parse(organization.bookingPolicies) as Record<string, unknown> : organization.bookingPolicies };
}

export async function updateOrganization(database: Queryable, organizationId: string, input: Partial<Pick<Organization, "name" | "brandName" | "publicBookingEnabled" | "bookingPolicies">>): Promise<void> {
  const assignments: string[] = [];
  const values: (string | boolean | null)[] = [];
  if (input.name !== undefined) { assignments.push("name = ?"); values.push(input.name); }
  if (input.brandName !== undefined) { assignments.push("brand_name = ?"); values.push(input.brandName); }
  if (input.publicBookingEnabled !== undefined) { assignments.push("public_booking_enabled = ?"); values.push(input.publicBookingEnabled); }
  if (input.bookingPolicies !== undefined) { assignments.push("booking_policies = ?"); values.push(JSON.stringify(input.bookingPolicies)); }
  if (assignments.length === 0) return;
  await database.execute(`UPDATE organizations SET ${assignments.join(", ")} WHERE id = ?`, [...values, organizationId]);
}
