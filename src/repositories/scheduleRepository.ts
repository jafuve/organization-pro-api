import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type WeeklySchedule = { id: string; professionalId: string; locationId: string; weekday: number; startsAt: string; endsAt: string };
export type AvailabilityBlock = { id: string; professionalId: string | null; locationId: string | null; startsAt: string; endsAt: string; reason: string | null };

export async function listWeeklySchedules(database: Queryable, organizationId: string, professionalId: string): Promise<WeeklySchedule[]> {
  const [rows] = await database.execute<(RowDataPacket & WeeklySchedule)[]>(
    `SELECT s.id, s.professional_id AS professionalId, s.location_id AS locationId, s.weekday,
            TIME_FORMAT(s.starts_at, '%H:%i') AS startsAt, TIME_FORMAT(s.ends_at, '%H:%i') AS endsAt
       FROM professional_schedules s JOIN professionals p ON p.id = s.professional_id
      WHERE p.organization_id = ? AND s.professional_id = ? ORDER BY s.weekday, s.starts_at`, [organizationId, professionalId]
  );
  return rows;
}

export async function replaceWeeklySchedules(database: Queryable, professionalId: string, schedules: WeeklySchedule[]): Promise<void> {
  await database.execute("DELETE FROM professional_schedules WHERE professional_id = ?", [professionalId]);
  for (const schedule of schedules) {
    await database.execute("INSERT INTO professional_schedules (id, professional_id, location_id, weekday, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?)", [schedule.id, professionalId, schedule.locationId, schedule.weekday, schedule.startsAt, schedule.endsAt]);
  }
}

export async function listWeeklySchedulesForLocation(database: Queryable, organizationId: string, locationId: string): Promise<WeeklySchedule[]> {
  const [rows] = await database.execute<(RowDataPacket & WeeklySchedule)[]>(
    `SELECT s.id, s.professional_id AS professionalId, s.location_id AS locationId, s.weekday,
            TIME_FORMAT(s.starts_at, '%H:%i') AS startsAt, TIME_FORMAT(s.ends_at, '%H:%i') AS endsAt
       FROM professional_schedules s JOIN professionals p ON p.id = s.professional_id
      WHERE p.organization_id = ? AND s.location_id = ? ORDER BY s.weekday, s.starts_at`, [organizationId, locationId]
  );
  return rows;
}

export async function listBlocks(database: Queryable, organizationId: string, from?: string, to?: string): Promise<AvailabilityBlock[]> {
  const [rows] = await database.execute<(RowDataPacket & AvailabilityBlock)[]>(
    `SELECT id, professional_id AS professionalId, location_id AS locationId, starts_at AS startsAt, ends_at AS endsAt, reason
       FROM availability_blocks WHERE organization_id = ?
       AND (? IS NULL OR ends_at > ?) AND (? IS NULL OR starts_at < ?) ORDER BY starts_at`,
    [organizationId, from ?? null, from ?? null, to ?? null, to ?? null]
  );
  return rows;
}

export async function createBlock(database: Queryable, input: AvailabilityBlock & { organizationId: string; createdByUserId: string }): Promise<void> {
  await database.execute(
    "INSERT INTO availability_blocks (id, organization_id, professional_id, location_id, starts_at, ends_at, reason, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [input.id, input.organizationId, input.professionalId, input.locationId, input.startsAt, input.endsAt, input.reason, input.createdByUserId]
  );
}

export async function deleteBlock(database: Queryable, organizationId: string, id: string): Promise<boolean> {
  const [result] = await database.execute<import("mysql2").ResultSetHeader>("DELETE FROM availability_blocks WHERE id = ? AND organization_id = ?", [id, organizationId]);
  return result.affectedRows > 0;
}
