import { randomUUID } from "node:crypto";
import type { PoolConnection } from "mysql2/promise";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as appointmentRepository from "../repositories/appointmentRepository.js";
import * as customerRepository from "../repositories/customerRepository.js";
import * as locationRepository from "../repositories/locationRepository.js";
import * as scheduleRepository from "../repositories/scheduleRepository.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import * as serviceRepository from "../repositories/serviceRepository.js";
import * as customerRecordRepository from "../repositories/customerRecordRepository.js";
import * as recordTemplateRepository from "../repositories/recordTemplateRepository.js";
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

async function assertBookableEntities(organizationId: string, locationId: string, professionalId: string, serviceId: string): Promise<void> {
  const database = getDatabasePool();
  const [location, professional, service] = await Promise.all([
    locationRepository.findLocation(database, organizationId, locationId),
    professionalRepository.findProfessional(database, organizationId, professionalId),
    serviceRepository.findService(database, organizationId, serviceId)
  ]);
  if (!location) throw new AppError(400, "INVALID_LOCATION", "Location does not belong to this organization.");
  if (!location.active) throw new AppError(409, "LOCATION_INACTIVE", "Archived locations cannot be used for new appointments.");
  if (!professional) throw new AppError(400, "INVALID_PROFESSIONAL", "Professional does not belong to this organization.");
  if (!professional.active) throw new AppError(409, "PROFESSIONAL_INACTIVE", "Archived professionals cannot receive new appointments.");
  if (!service) throw new AppError(400, "INVALID_SERVICE", "Service does not belong to this organization.");
  if (!service.active) throw new AppError(409, "SERVICE_INACTIVE", "Archived services cannot be used for new appointments.");
}

async function priceAtAppointmentStart(organizationId: string, serviceId: string, startsAt: Date, timezone: string, fallbackPrice: number): Promise<number> {
  const local = localDayAndTime(startsAt, timezone);
  const rules = await serviceRepository.listPriceRules(getDatabasePool(), organizationId, serviceId);
  return rules.find((rule) => rule.weekday === local.weekday && rule.startsAt <= local.time && rule.endsAt > local.time)?.price ?? fallbackPrice;
}

async function assignLocks(connection: PoolConnection, appointmentId: string, professionalId: string, startsAt: Date, endsAt: Date): Promise<void> {
  try { await appointmentRepository.replaceSlotLocks(connection, appointmentId, professionalId, slotStartsBetween(startsAt, endsAt)); }
  catch (error) {
    if (error instanceof RangeError) throw new AppError(400, "INVALID_START_TIME", error.message);
    if (typeof error === "object" && error && "code" in error && error.code === "ER_DUP_ENTRY") throw new AppError(409, "SLOT_UNAVAILABLE", "The selected professional is no longer available at this time.");
    throw error;
  }
}

export type CreateInput = { locationId: string; professionalId: string; serviceId: string; startsAt: Date; customerId?: string; customer?: Omit<customerRepository.Customer, "id" | "customerNumber" | "status">; notes?: string | null; bookingSource?: "staff" | "public"; initialStatus?: "confirmed" | "pending_confirmation" };

export async function createAppointment(organizationId: string, actorUserId: string | null, input: CreateInput): Promise<string> {
  const database = getDatabasePool();
  return withTransaction(database, (connection) => createAppointmentInTransaction(connection, organizationId, actorUserId, input));
}

export async function createAppointmentInTransaction(connection: PoolConnection, organizationId: string, actorUserId: string | null, input: CreateInput): Promise<string> {
  const database = getDatabasePool();
  await assertBookableEntities(organizationId, input.locationId, input.professionalId, input.serviceId);
  const service = await appointmentRepository.findEligibleService(database, organizationId, input.professionalId, input.serviceId);
  if (!service) throw new AppError(400, "INVALID_SERVICE_PROFESSIONAL", "This professional cannot perform the selected service.");
  const location = await locationRepository.findLocation(database, organizationId, input.locationId);
  if (!location) throw new AppError(400, "INVALID_LOCATION", "Location does not belong to this organization.");
  const price = await priceAtAppointmentStart(organizationId, input.serviceId, input.startsAt, location.timezone, service.price);
  const endsAt = new Date(input.startsAt.getTime() + service.durationMinutes * 60_000);
  const startsAtSql = sqlDate(input.startsAt); const endsAtSql = sqlDate(endsAt);
  await assertWithinWorkingHours(organizationId, input.professionalId, input.locationId, input.startsAt, endsAt);
  if (await appointmentRepository.hasBlock(database, organizationId, input.professionalId, input.locationId, startsAtSql, endsAtSql)) throw new AppError(409, "AVAILABILITY_BLOCKED", "The selected time is blocked.");
  const id = randomUUID();
  let customerId = input.customerId;
  if (customerId && !(await customerRepository.findCustomer(connection, organizationId, customerId))) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
  if (!customerId && input.customer) customerId = (await customerRepository.createCustomer(connection, organizationId, input.customer)).id;
  if (!customerId) throw new AppError(400, "CUSTOMER_REQUIRED", "A customer is required.");
  await appointmentRepository.insertAppointment(connection, { id, organizationId, locationId: input.locationId, customerId, professionalId: input.professionalId, serviceId: service.id, status: input.initialStatus ?? "pending_confirmation", startsAt: startsAtSql, endsAt: endsAtSql, serviceName: service.name, durationMinutes: service.durationMinutes, price, bookingSource: input.bookingSource ?? "staff", notes: input.notes ?? null, createdByUserId: actorUserId });
  await assignLocks(connection, id, input.professionalId, input.startsAt, endsAt);
  await appointmentRepository.insertEvent(connection, { id: randomUUID(), appointmentId: id, actorUserId, eventType: "APPOINTMENT_CREATED", payload: { startsAt: startsAtSql, endsAt: endsAtSql, source: input.bookingSource ?? "staff" } });
  return id;
}

export function assertAppointmentCanMove(appointment: appointmentRepository.Appointment | undefined): asserts appointment is appointmentRepository.Appointment & { serviceId: string } {
  if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "No se encontró la cita.");
  if (appointment.status !== "pending_confirmation" && appointment.status !== "confirmed") {
    throw new AppError(409, "APPOINTMENT_CLOSED", "Solo se pueden modificar citas pendientes o confirmadas.");
  }
  if (!appointment.serviceId) throw new AppError(409, "SERVICE_INACTIVE", "La cita debe tener un servicio activo para reprogramarse.");
}

export async function moveAppointment(
  organizationId: string,
  actorUserId: string,
  appointmentId: string,
  startsAt: Date,
  professionalId?: string,
  expectedSchedule?: { startsAt: Date; professionalId: string },
): Promise<void> {
  const database = getDatabasePool();
  await withTransaction(database, async (connection) => {
    const appointment = await appointmentRepository.findAppointmentForUpdate(connection, organizationId, appointmentId);
    assertAppointmentCanMove(appointment);
    const previousStart = new Date(appointment.startsAt).getTime();
    if (expectedSchedule && (expectedSchedule.startsAt.getTime() !== previousStart || expectedSchedule.professionalId !== appointment.professionalId)) {
      throw new AppError(409, "APPOINTMENT_SCHEDULE_CHANGED", "La cita cambió mientras la editabas. Volvé a consultar su horario actual.");
    }
    const nextProfessionalId = professionalId ?? appointment.professionalId;
    await assertBookableEntities(organizationId, appointment.locationId, nextProfessionalId, appointment.serviceId);
    const changedProfessional = nextProfessionalId !== appointment.professionalId;
    if (changedProfessional && !(await appointmentRepository.findEligibleService(connection, organizationId, nextProfessionalId, appointment.serviceId))) {
      throw new AppError(400, "INVALID_SERVICE_PROFESSIONAL", "El profesional no presta el servicio de esta cita.");
    }
    const endsAt = new Date(startsAt.getTime() + appointment.durationMinutes * 60_000);
    const startsAtSql = sqlDate(startsAt); const endsAtSql = sqlDate(endsAt);
    await assertWithinWorkingHours(organizationId, nextProfessionalId, appointment.locationId, startsAt, endsAt);
    if (await appointmentRepository.hasBlock(connection, organizationId, nextProfessionalId, appointment.locationId, startsAtSql, endsAtSql)) throw new AppError(409, "AVAILABILITY_BLOCKED", "The selected time is blocked.");
    await assignLocks(connection, appointment.id, nextProfessionalId, startsAt, endsAt);
    await appointmentRepository.updateAppointmentSchedule(connection, appointment.id, nextProfessionalId, startsAtSql, endsAtSql);
    await appointmentRepository.insertEvent(connection, {
      id: randomUUID(), appointmentId, actorUserId,
      eventType: changedProfessional && previousStart === startsAt.getTime() ? "APPOINTMENT_PROFESSIONAL_CHANGED" : "APPOINTMENT_RESCHEDULED",
      payload: { from: appointment.startsAt, to: startsAtSql, previousProfessionalId: appointment.professionalId, professionalId: nextProfessionalId },
    });
  });
}

export async function changeAppointmentStatus(organizationId: string, actorUserId: string, appointmentId: string, status: appointmentRepository.AppointmentStatus): Promise<void> {
  const database = getDatabasePool();
  await withTransaction(database, async (connection) => {
    const appointment = await appointmentRepository.findAppointmentForUpdate(connection, organizationId, appointmentId);
    if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found.");
    const closesAppointment = status === "completed" || status === "no_show" || status === "cancelled";
    if (["completed", "no_show", "cancelled"].includes(appointment.status)) throw new AppError(409, "APPOINTMENT_CLOSED", "Una cita cerrada no puede cambiar de estado.");
    if (closesAppointment) {
      const drafts = await customerRecordRepository.listAppointmentDraftRecords(connection, organizationId, appointment.id);
      if (drafts.length) {
        const names = Array.from(new Set(drafts.map((record) => record.schemaSnapshot.templateName))).join(", ");
        throw new AppError(409, "APPOINTMENT_DRAFT_RECORDS", `Finalizá todas las fichas en borrador antes de cerrar esta cita: ${names}.`);
      }
    }
    if (status === "completed") {
      const bindings = await recordTemplateRepository.listRequiredBindingsForTarget(connection, organizationId, "appointment");
      for (const binding of bindings) {
        const count = await customerRecordRepository.countFinalizedRecordsForBinding(connection, organizationId, appointment.customerId, binding.templateId, appointment.id);
        if (count < Math.max(1, binding.minResponses)) throw new AppError(409, "REQUIRED_RECORDS_MISSING", "Complete the required records before closing this appointment.");
      }
    }
    await appointmentRepository.updateAppointmentStatus(connection, appointmentId, status);
    if (status === "cancelled") await appointmentRepository.replaceSlotLocks(connection, appointmentId, appointment.professionalId, []);
    await appointmentRepository.insertEvent(connection, { id: randomUUID(), appointmentId, actorUserId, eventType: `APPOINTMENT_${status.toUpperCase()}`, payload: { previousStatus: appointment.status, status } });
  });
}
