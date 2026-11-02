import { randomUUID } from "node:crypto";
import type { PoolConnection } from "mysql2/promise";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as appointmentRepository from "../repositories/appointmentRepository.js";
import * as customerRepository from "../repositories/customerRepository.js";
import * as locationRepository from "../repositories/locationRepository.js";
import * as scheduleRepository from "../repositories/scheduleRepository.js";
import { slotStartsBetween, toSqlDate } from "./slotCalculator.js";

const sqlDate = toSqlDate;

function localDayAndTime(date: Date, timezone: string): { weekday: number; time: string; day: string } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { weekday: weekdays[value("weekday")], time: `${value("hour")}:${value("minute")}`, day: `${value("year")}-${value("month")}-${value("day")}` };
}

async function assertWithinWorkingHours(organizationId: string, professionalId: string, locationId: string, startsAt: Date, endsAt: Date): Promise<void> {
  const database = getDatabasePool();
  const location = await locationRepository.findLocation(database, organizationId, locationId);
  if (!location) throw new AppError(400, "INVALID_LOCATION", "Location does not belong to this organization.");
  const start = localDayAndTime(startsAt, location.timezone); const end = localDayAndTime(endsAt, location.timezone);
  if (start.day !== end.day) throw new AppError(409, "OUTSIDE_WORKING_HOURS", "Appointments cannot cross a workday boundary.");
  const schedules = await scheduleRepository.listWeeklySchedules(database, organizationId, professionalId);
  if (!schedules.some((schedule) => schedule.locationId === locationId && schedule.weekday === start.weekday && schedule.startsAt <= start.time && schedule.endsAt >= end.time)) throw new AppError(409, "OUTSIDE_WORKING_HOURS", "The selected time is outside this professional's working hours.");
  const locationSchedules = await locationRepository.listSchedules(database, organizationId, locationId);
  if (!locationSchedules.some((schedule) => schedule.weekday === start.weekday && schedule.startsAt <= start.time && schedule.endsAt >= end.time)) throw new AppError(409, "OUTSIDE_LOCATION_HOURS", "The selected time is outside this location's working hours.");
}

async function assignLocks(connection: PoolConnection, appointmentId: string, professionalId: string, startsAt: Date, endsAt: Date): Promise<void> {
  try { await appointmentRepository.replaceSlotLocks(connection, appointmentId, professionalId, slotStartsBetween(startsAt, endsAt)); }
  catch (error) {
    if (error instanceof RangeError) throw new AppError(400, "INVALID_START_TIME", error.message);
    if (typeof error === "object" && error && "code" in error && error.code === "ER_DUP_ENTRY") throw new AppError(409, "SLOT_UNAVAILABLE", "The selected professional is no longer available at this time.");
    throw error;
  }
}

type CreateInput = { locationId: string; professionalId: string; serviceId: string; startsAt: Date; customerId?: string; customer?: Omit<customerRepository.Customer, "id" | "customerNumber" | "status">; notes?: string | null; bookingSource?: "staff" | "public"; initialStatus?: "confirmed" | "pending_confirmation" };

export async function createAppointment(organizationId: string, actorUserId: string | null, input: CreateInput): Promise<string> {
  const database = getDatabasePool();
  if (!(await locationRepository.belongsToOrganization(database, input.locationId, organizationId))) throw new AppError(400, "INVALID_LOCATION", "Location does not belong to this organization.");
  const service = await appointmentRepository.findEligibleService(database, organizationId, input.professionalId, input.serviceId);
  if (!service) throw new AppError(400, "INVALID_SERVICE_PROFESSIONAL", "This professional cannot perform the selected service.");
  const endsAt = new Date(input.startsAt.getTime() + service.durationMinutes * 60_000);
  const startsAtSql = sqlDate(input.startsAt); const endsAtSql = sqlDate(endsAt);
  await assertWithinWorkingHours(organizationId, input.professionalId, input.locationId, input.startsAt, endsAt);
  if (await appointmentRepository.hasBlock(database, organizationId, input.professionalId, input.locationId, startsAtSql, endsAtSql)) throw new AppError(409, "AVAILABILITY_BLOCKED", "The selected time is blocked.");
  const id = randomUUID();
  await withTransaction(database, async (connection) => {
    let customerId = input.customerId;
    if (customerId && !(await customerRepository.findCustomer(connection, organizationId, customerId))) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
    if (!customerId && input.customer) customerId = (await customerRepository.createCustomer(connection, organizationId, input.customer)).id;
    if (!customerId) throw new AppError(400, "CUSTOMER_REQUIRED", "A customer is required.");
    await appointmentRepository.insertAppointment(connection, { id, organizationId, locationId: input.locationId, customerId, professionalId: input.professionalId, serviceId: service.id, status: input.initialStatus ?? "pending_confirmation", startsAt: startsAtSql, endsAt: endsAtSql, serviceName: service.name, durationMinutes: service.durationMinutes, price: service.price, bookingSource: input.bookingSource ?? "staff", notes: input.notes ?? null, createdByUserId: actorUserId });
    await assignLocks(connection, id, input.professionalId, input.startsAt, endsAt);
    await appointmentRepository.insertEvent(connection, { id: randomUUID(), appointmentId: id, actorUserId, eventType: "APPOINTMENT_CREATED", payload: { startsAt: startsAtSql, endsAt: endsAtSql, source: input.bookingSource ?? "staff" } });
  });
  return id;
}

export async function moveAppointment(organizationId: string, actorUserId: string, appointmentId: string, startsAt: Date, professionalId?: string): Promise<void> {
  const database = getDatabasePool();
  await withTransaction(database, async (connection) => {
    const appointment = await appointmentRepository.findAppointmentForUpdate(connection, organizationId, appointmentId);
    if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found.");
    if (appointment.status === "cancelled") throw new AppError(409, "APPOINTMENT_CANCELLED", "A cancelled appointment cannot be moved.");
    const nextProfessionalId = professionalId ?? appointment.professionalId;
    if (nextProfessionalId !== appointment.professionalId && (!appointment.serviceId || !(await appointmentRepository.findEligibleService(connection, organizationId, nextProfessionalId, appointment.serviceId)))) throw new AppError(400, "INVALID_SERVICE_PROFESSIONAL", "This professional cannot perform the selected service.");
    const endsAt = new Date(startsAt.getTime() + appointment.durationMinutes * 60_000);
    const startsAtSql = sqlDate(startsAt); const endsAtSql = sqlDate(endsAt);
    await assertWithinWorkingHours(organizationId, nextProfessionalId, appointment.locationId, startsAt, endsAt);
    if (await appointmentRepository.hasBlock(connection, organizationId, nextProfessionalId, appointment.locationId, startsAtSql, endsAtSql)) throw new AppError(409, "AVAILABILITY_BLOCKED", "The selected time is blocked.");
    await assignLocks(connection, appointment.id, nextProfessionalId, startsAt, endsAt);
    await appointmentRepository.updateAppointmentSchedule(connection, appointment.id, nextProfessionalId, startsAtSql, endsAtSql);
    await appointmentRepository.insertEvent(connection, { id: randomUUID(), appointmentId, actorUserId, eventType: "APPOINTMENT_RESCHEDULED", payload: { from: appointment.startsAt, to: startsAtSql, professionalId: nextProfessionalId } });
  });
}

export async function changeAppointmentStatus(organizationId: string, actorUserId: string, appointmentId: string, status: appointmentRepository.AppointmentStatus): Promise<void> {
  const database = getDatabasePool();
  await withTransaction(database, async (connection) => {
    const appointment = await appointmentRepository.findAppointmentForUpdate(connection, organizationId, appointmentId);
    if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found.");
    await appointmentRepository.updateAppointmentStatus(connection, appointmentId, status);
    if (status === "cancelled") await appointmentRepository.replaceSlotLocks(connection, appointmentId, appointment.professionalId, []);
    await appointmentRepository.insertEvent(connection, { id: randomUUID(), appointmentId, actorUserId, eventType: `APPOINTMENT_${status.toUpperCase()}`, payload: { previousStatus: appointment.status, status } });
  });
}
