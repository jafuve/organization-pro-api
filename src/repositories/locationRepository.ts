import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type Location = { id: string; name: string; timezone: string; active: boolean };
export type LocationSchedule = { id: string; locationId: string; weekday: number; startsAt: string; endsAt: string };

export async function listLocations(database: Queryable, organizationId: string): Promise<Location[]> {
  const [rows] = await database.execute<(RowDataPacket & Location)[]>("SELECT id, name, timezone, active FROM locations WHERE organization_id = ? ORDER BY name", [organizationId]);
  return rows;
}

export async function createLocation(database: Queryable, input: Location & { organizationId: string }): Promise<void> {
  await database.execute("INSERT INTO locations (id, organization_id, name, timezone, active) VALUES (?, ?, ?, ?, ?)", [input.id, input.organizationId, input.name, input.timezone, input.active]);
}

export async function findLocation(database: Queryable, organizationId: string, id: string): Promise<Location | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Location)[]>("SELECT id, name, timezone, active FROM locations WHERE id = ? AND organization_id = ?", [id, organizationId]);
  return rows[0];
}

export async function listSchedules(database: Queryable, organizationId: string, locationId: string): Promise<LocationSchedule[]> {
  const [rows] = await database.execute<(RowDataPacket & LocationSchedule)[]>(
    `SELECT ls.id, ls.location_id AS locationId, ls.weekday, TIME_FORMAT(ls.starts_at, '%H:%i') AS startsAt, TIME_FORMAT(ls.ends_at, '%H:%i') AS endsAt
       FROM location_schedules ls JOIN locations l ON l.id = ls.location_id
      WHERE l.organization_id = ? AND ls.location_id = ? ORDER BY ls.weekday, ls.starts_at`, [organizationId, locationId]
  );
  return rows;
}

export async function replaceSchedules(database: Queryable, locationId: string, schedules: LocationSchedule[]): Promise<void> {
  await database.execute("DELETE FROM location_schedules WHERE location_id = ?", [locationId]);
  for (const schedule of schedules) await database.execute("INSERT INTO location_schedules (id, location_id, weekday, starts_at, ends_at) VALUES (?, ?, ?, ?, ?)", [schedule.id, locationId, schedule.weekday, schedule.startsAt, schedule.endsAt]);
}

export async function updateLocation(database: Queryable, organizationId: string, id: string, input: Partial<Omit<Location, "id">>): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>(
    "UPDATE locations SET name = COALESCE(?, name), timezone = COALESCE(?, timezone), active = COALESCE(?, active) WHERE id = ? AND organization_id = ?",
    [input.name ?? null, input.timezone ?? null, input.active ?? null, id, organizationId]
  );
  return result.affectedRows > 0;
}

export async function belongsToOrganization(database: Queryable, locationId: string, organizationId: string): Promise<boolean> {
  const [rows] = await database.execute<RowDataPacket[]>("SELECT id FROM locations WHERE id = ? AND organization_id = ?", [locationId, organizationId]);
  return rows.length > 0;
}
