import { randomUUID } from "node:crypto";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as locationRepository from "../repositories/locationRepository.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import * as scheduleRepository from "../repositories/scheduleRepository.js";

type ScheduleWindow = { weekday: number; startsAt: string; endsAt: string };

function isContainedInLocationHours(schedule: ScheduleWindow, locationSchedules: ScheduleWindow[]): boolean {
  return locationSchedules.some((locationSchedule) => locationSchedule.weekday === schedule.weekday && locationSchedule.startsAt <= schedule.startsAt && locationSchedule.endsAt >= schedule.endsAt);
}

function assertNoOverlaps(schedules: ScheduleWindow[], message: string): void {
  for (let index = 0; index < schedules.length; index += 1) for (let comparison = index + 1; comparison < schedules.length; comparison += 1) {
    const current = schedules[index]; const other = schedules[comparison];
    if (current.weekday === other.weekday && current.startsAt < other.endsAt && other.startsAt < current.endsAt) throw new AppError(409, "SCHEDULE_OVERLAP", message);
  }
}

export async function replaceSchedules(organizationId: string, professionalId: string, schedules: Omit<scheduleRepository.WeeklySchedule, "id" | "professionalId">[]): Promise<void> {
  const database = getDatabasePool();
  if (!(await professionalRepository.belongsToOrganization(database, professionalId, organizationId))) throw new AppError(404, "PROFESSIONAL_NOT_FOUND", "Professional not found.");
  for (const schedule of schedules) if (!(await locationRepository.belongsToOrganization(database, schedule.locationId, organizationId))) throw new AppError(400, "INVALID_LOCATION", "Schedule location does not belong to this organization.");
  assertNoOverlaps(schedules, "A professional cannot have overlapping work hours, even across different locations.");
  for (const schedule of schedules) {
    const locationSchedules = await locationRepository.listSchedules(database, organizationId, schedule.locationId);
    if (!isContainedInLocationHours(schedule, locationSchedules)) throw new AppError(409, "OUTSIDE_LOCATION_HOURS", "A professional's work hours must be within the location's working hours.");
  }
  await withTransaction(database, (connection) => scheduleRepository.replaceWeeklySchedules(connection, professionalId, schedules.map((schedule) => ({ ...schedule, id: randomUUID(), professionalId }))));
}

export async function replaceLocationSchedules(organizationId: string, locationId: string, schedules: Omit<locationRepository.LocationSchedule, "id" | "locationId">[]): Promise<void> {
  const database = getDatabasePool();
  if (!(await locationRepository.belongsToOrganization(database, locationId, organizationId))) throw new AppError(404, "LOCATION_NOT_FOUND", "Location not found.");
  assertNoOverlaps(schedules, "A location cannot have overlapping working hours.");
  const professionalSchedules = await scheduleRepository.listWeeklySchedulesForLocation(database, organizationId, locationId);
  if (professionalSchedules.some((schedule) => !isContainedInLocationHours(schedule, schedules))) throw new AppError(409, "LOCATION_HOURS_CONFLICT", "Update professional schedules before reducing this location's working hours.");
  await withTransaction(database, (connection) => locationRepository.replaceSchedules(connection, locationId, schedules.map((schedule) => ({ ...schedule, id: randomUUID(), locationId }))));
}

export async function createAvailabilityBlock(organizationId: string, createdByUserId: string, input: Omit<scheduleRepository.AvailabilityBlock, "id">): Promise<string> {
  const database = getDatabasePool();
  if (input.professionalId && !(await professionalRepository.belongsToOrganization(database, input.professionalId, organizationId))) throw new AppError(400, "INVALID_PROFESSIONAL", "Professional does not belong to this organization.");
  if (input.locationId && !(await locationRepository.belongsToOrganization(database, input.locationId, organizationId))) throw new AppError(400, "INVALID_LOCATION", "Location does not belong to this organization.");
  const id = randomUUID();
  await scheduleRepository.createBlock(database, { ...input, id, organizationId, createdByUserId });
  return id;
}
