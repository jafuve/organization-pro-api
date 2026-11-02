import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type PublicOrganization = { id: string; name: string; slug: string; timezone: string; currencyCode: string; brandName: string | null; bookingPolicies: Record<string, unknown> };
export type PublicService = { id: string; name: string; description: string | null; durationMinutes: number; price: number };
export type PublicProfessional = { id: string; displayName: string; color: string };
export type PublicLocation = { id: string; name: string };

export async function findPublicOrganization(database: Queryable, slug: string): Promise<PublicOrganization | undefined> {
  const [rows] = await database.execute<(RowDataPacket & PublicOrganization)[]>("SELECT id, name, slug, timezone, currency_code AS currencyCode, brand_name AS brandName, booking_policies AS bookingPolicies FROM organizations WHERE slug = ? AND public_booking_enabled = TRUE", [slug]);
  const organization = rows[0];
  if (!organization) return undefined;
  return { ...organization, bookingPolicies: typeof organization.bookingPolicies === "string" ? JSON.parse(organization.bookingPolicies) as Record<string, unknown> : organization.bookingPolicies };
}

export async function listPublicServices(database: Queryable, organizationId: string): Promise<PublicService[]> {
  const [rows] = await database.execute<(RowDataPacket & PublicService)[]>("SELECT id, name, description, duration_minutes AS durationMinutes, price FROM services WHERE organization_id = ? AND active = TRUE ORDER BY name", [organizationId]);
  return rows;
}

export async function listPublicLocations(database: Queryable, organizationId: string): Promise<PublicLocation[]> {
  const [rows] = await database.execute<(RowDataPacket & PublicLocation)[]>("SELECT id, name FROM locations WHERE organization_id = ? AND active = TRUE ORDER BY name", [organizationId]);
  return rows;
}

export async function listProfessionalsForService(database: Queryable, organizationId: string, serviceId: string): Promise<PublicProfessional[]> {
  const [rows] = await database.execute<(RowDataPacket & PublicProfessional)[]>(
    `SELECT p.id, p.display_name AS displayName, p.color FROM professionals p
      JOIN professional_services ps ON ps.professional_id = p.id
      JOIN services s ON s.id = ps.service_id
     WHERE p.organization_id = ? AND ps.service_id = ? AND p.active = TRUE AND s.active = TRUE ORDER BY p.display_name`, [organizationId, serviceId]
  );
  return rows;
}

export async function lockedSlots(database: Queryable, professionalId: string, from: string, to: string): Promise<(string | Date)[]> {
  const [rows] = await database.execute<(RowDataPacket & { slot: string | Date })[]>("SELECT slot_starts_at AS slot FROM appointment_slot_locks WHERE professional_id = ? AND slot_starts_at >= ? AND slot_starts_at < ?", [professionalId, from, to]);
  return rows.map((row) => row.slot);
}

export async function blockedPeriods(database: Queryable, organizationId: string, professionalId: string, locationId: string, from: string, to: string): Promise<{ startsAt: string; endsAt: string }[]> {
  const [rows] = await database.execute<(RowDataPacket & { startsAt: string; endsAt: string })[]>(
    `SELECT starts_at AS startsAt, ends_at AS endsAt FROM availability_blocks WHERE organization_id = ? AND starts_at < ? AND ends_at > ?
      AND (professional_id IS NULL OR professional_id = ?) AND (location_id IS NULL OR location_id = ?)`, [organizationId, to, from, professionalId, locationId]
  );
  return rows;
}
