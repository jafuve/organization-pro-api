import { randomUUID } from "node:crypto";
import { fromZonedTime } from "date-fns-tz";
import { getDatabasePool } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as notificationRepository from "../repositories/notificationRepository.js";
import * as locationRepository from "../repositories/locationRepository.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import * as publicRepository from "../repositories/publicBookingRepository.js";
import * as scheduleRepository from "../repositories/scheduleRepository.js";
import * as serviceRepository from "../repositories/serviceRepository.js";
import { createAppointment } from "./appointmentService.js";
import { SLOT_MINUTES } from "./slotCalculator.js";

const sqlDate = (date: Date) => date.toISOString().slice(0, 19).replace("T", " ");
const asDate = (value: string | Date) => {
  if (value instanceof Date) return value;
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? new Date(value.replace(" ", "T") + "Z") : new Date(value);
};

export async function publicConfiguration(slug: string) {
  const database = getDatabasePool(); const organization = await publicRepository.findPublicOrganization(database, slug);
  if (!organization) throw new AppError(404, "BOOKING_NOT_AVAILABLE", "Online booking is not available for this business.");
  return { organization: { name: organization.brandName ?? organization.name, slug: organization.slug, timezone: organization.timezone, currencyCode: organization.currencyCode, policies: organization.bookingPolicies }, locations: await publicRepository.listPublicLocations(database, organization.id), services: await publicRepository.listPublicServices(database, organization.id) };
}

export async function publicAvailability(slug: string, input: { date: string; locationId: string; serviceId: string; professionalId?: string }) {
  const database = getDatabasePool(); const organization = await publicRepository.findPublicOrganization(database, slug);
  if (!organization) throw new AppError(404, "BOOKING_NOT_AVAILABLE", "Online booking is not available for this business.");
  return availabilityForOrganization(organization, input);
}

export async function availabilityForOrganization(
  organization: { id: string },
  input: { date: string; locationId: string; serviceId: string; professionalId?: string },
  appointmentDurationMinutes?: number,
) {
  const database = getDatabasePool();
  const location = await locationRepository.findLocation(database, organization.id, input.locationId);
  if (!location) throw new AppError(400, "INVALID_LOCATION", "Location is not available.");
  if (!location.active) throw new AppError(409, "LOCATION_INACTIVE", "Archived locations are not available for booking.");
  const requestedProfessional = input.professionalId ? await professionalRepository.findProfessional(database, organization.id, input.professionalId) : undefined;
  if (input.professionalId && !requestedProfessional) throw new AppError(400, "INVALID_PROFESSIONAL", "Professional is not available.");
  if (requestedProfessional && !requestedProfessional.active) throw new AppError(409, "PROFESSIONAL_INACTIVE", "Archived professionals are not available for booking.");
  const professionals = (await publicRepository.listProfessionalsForService(database, organization.id, input.serviceId)).filter((item) => !input.professionalId || item.id === input.professionalId);
  const service = await serviceRepository.findService(database, organization.id, input.serviceId);
  if (!service) throw new AppError(400, "INVALID_SERVICE", "Service is not available.");
  if (!service.active) throw new AppError(409, "SERVICE_INACTIVE", "Archived services are not available for booking.");
  const durationMinutes = appointmentDurationMinutes ?? service.durationMinutes;
  const step = (appointmentDurationMinutes === undefined ? service.durationMinutes : SLOT_MINUTES) * 60_000;
  const locationSchedules = await locationRepository.listSchedules(database, organization.id, input.locationId);
  const slots = new Map<string, string[]>();
  const weekday = new Date(`${input.date}T12:00:00Z`).getUTCDay();
  const dayStartsAt = fromZonedTime(`${input.date}T00:00:00`, location.timezone);
  const dayEndsAt = fromZonedTime(`${input.date}T23:59:59`, location.timezone);
  for (const professional of professionals) {
    const schedules = await scheduleRepository.listWeeklySchedules(database, organization.id, professional.id);
    const locked = new Set((await publicRepository.lockedSlots(database, professional.id, sqlDate(dayStartsAt), sqlDate(dayEndsAt))).map((value) => sqlDate(asDate(value))));
    const blocks = await publicRepository.blockedPeriods(database, organization.id, professional.id, input.locationId, sqlDate(dayStartsAt), sqlDate(dayEndsAt));
    const available = new Set<string>();
    for (const schedule of schedules.filter((item) => item.locationId === input.locationId && item.weekday === weekday)) {
      const start = fromZonedTime(`${input.date}T${schedule.startsAt}:00`, location.timezone).getTime();
      const end = fromZonedTime(`${input.date}T${schedule.endsAt}:00`, location.timezone).getTime();
      const firstSlot = appointmentDurationMinutes === undefined ? start : Math.ceil(start / step) * step;
      for (let candidate = firstSlot; candidate < end && candidate + durationMinutes * 60_000 <= end; candidate += step) {
        const point = new Date(candidate);
        const endsAt = new Date(candidate + durationMinutes * 60_000);
        // Compare local wall-clock values; UTC values are not valid for locations outside UTC.
        const localStart = new Intl.DateTimeFormat("en-CA", { timeZone: location.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(point);
        const localEnd = new Intl.DateTimeFormat("en-CA", { timeZone: location.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(endsAt);
        if (!locationSchedules.some((locationSchedule) => locationSchedule.weekday === weekday && locationSchedule.startsAt <= localStart && locationSchedule.endsAt >= localEnd)) continue;
        const needed = Array.from({ length: Math.ceil(durationMinutes / SLOT_MINUTES) }, (_, index) => sqlDate(new Date(candidate + index * SLOT_MINUTES * 60_000)));
        if (needed.some((slot) => locked.has(slot))) continue;
        if (blocks.some((block) => asDate(block.startsAt) < endsAt && asDate(block.endsAt) > point)) continue;
        available.add(point.toISOString());
      }
    }
    slots.set(professional.id, [...available].sort());
  }
  return { professionals, slots: Object.fromEntries(slots) };
}

export async function createPublicBooking(slug: string, input: { locationId: string; professionalId: string; serviceId: string; startsAt: Date; customer: { firstName: string; lastName: string; email: string; phone?: string | null } }) {
  const database = getDatabasePool(); const organization = await publicRepository.findPublicOrganization(database, slug);
  if (!organization) throw new AppError(404, "BOOKING_NOT_AVAILABLE", "Online booking is not available for this business.");
  const id = await createAppointment(organization.id, null, { ...input, customer: { firstName: input.customer.firstName, lastName: input.customer.lastName, birthDate: null, gender: null, email: input.customer.email, phone: input.customer.phone ?? null, address: null, notes: null }, bookingSource: "public", initialStatus: "pending_confirmation" });
  await notificationRepository.recordSimulatedNotification(database, { id: randomUUID(), organizationId: organization.id, appointmentId: id, recipient: input.customer.email, templateCode: "BOOKING_REQUEST_RECEIVED", payload: { appointmentId: id } });
  return id;
}
