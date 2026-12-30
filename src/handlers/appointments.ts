import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as appointmentRepository from "../repositories/appointmentRepository.js";
import { findLocation } from "../repositories/locationRepository.js";
import { listProfessionalsForService } from "../repositories/publicBookingRepository.js";
import { findService } from "../repositories/serviceRepository.js";
import { availabilityForOrganization } from "../services/publicBookingService.js";
import { assertAppointmentCanMove, changeAppointmentStatus, createAppointment, moveAppointment } from "../services/appointmentService.js";

const customerSchema = z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), email: z.string().trim().email().max(254).nullable().optional(), phone: z.string().trim().max(40).nullable().optional(), notes: z.string().trim().max(5000).nullable().optional() });
const createSchema = z.object({ locationId: z.string().uuid(), professionalId: z.string().uuid(), serviceId: z.string().uuid(), startsAt: z.string().datetime({ offset: true }), customerId: z.string().uuid().optional(), customer: customerSchema.optional(), notes: z.string().trim().max(5000).nullable().optional() }).refine((input) => Boolean(input.customerId) !== Boolean(input.customer), { message: "Select an existing customer or provide a new customer, but not both." });
const scheduleSchema = z.object({ startsAt: z.string().datetime({ offset: true }), professionalId: z.string().uuid() });
const moveSchema = scheduleSchema.partial({ professionalId: true }).extend({ expectedSchedule: scheduleSchema.optional() });
const scheduleOptionsSchema = z.object({ date: z.string().date(), professionalId: z.string().uuid() });
const listSchema = z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }), locationId: z.string().uuid().optional() });
const dashboardAppointmentListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
  offset: z.coerce.number().int().min(0).default(0),
});
const statusSchema = z.object({ status: z.enum(["confirmed", "cancelled", "completed", "no_show"]) });

export const appointmentsRouter = Router();
appointmentsRouter.get("/dashboard/overview", async (request, response, next) => { try { const context = request.authentication!; const professionalId = context.role === "professional" ? context.professionalId ?? undefined : undefined; if (context.role === "professional" && !professionalId) throw new AppError(403, "FORBIDDEN", "This account is not linked to a professional profile."); response.json({ overview: await appointmentRepository.getAppointmentOverview(getDatabasePool(), context.organizationId, professionalId) }); } catch (error) { next(error); } });
appointmentsRouter.get("/dashboard/open-appointments", async (request, response, next) => { try { const context = request.authentication!; const professionalId = context.role === "professional" ? context.professionalId ?? undefined : undefined; if (context.role === "professional" && !professionalId) throw new AppError(403, "FORBIDDEN", "This account is not linked to a professional profile."); response.json({ appointments: await appointmentRepository.listOpenAppointments(getDatabasePool(), context.organizationId, professionalId) }); } catch (error) { next(error); } });
appointmentsRouter.get("/dashboard/appointments", async (request, response, next) => { try { const context = request.authentication!; const input = dashboardAppointmentListSchema.parse(request.query); const professionalId = context.role === "professional" ? context.professionalId ?? undefined : undefined; if (context.role === "professional" && !professionalId) throw new AppError(403, "FORBIDDEN", "This account is not linked to a professional profile."); response.json(await appointmentRepository.listDashboardAppointments(getDatabasePool(), context.organizationId, input, professionalId)); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid appointment pagination.") : error); } });
appointmentsRouter.get("/appointments", async (request, response, next) => { try { const input = listSchema.parse(request.query); const professionalId = request.authentication!.role === "professional" ? request.authentication!.professionalId ?? undefined : undefined; if (request.authentication!.role === "professional" && !professionalId) throw new AppError(403, "FORBIDDEN", "This account is not linked to a professional profile."); response.json({ appointments: await appointmentRepository.listAppointments(getDatabasePool(), request.authentication!.organizationId, input.from, input.to, input.locationId, professionalId) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid calendar range.") : error); } });
appointmentsRouter.get("/appointments/:id", async (request, response, next) => { try { const context = request.authentication!; const appointment = await appointmentRepository.findAppointment(getDatabasePool(), context.organizationId, z.string().uuid().parse(request.params.id)); if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found."); if (context.role === "professional" && context.professionalId !== appointment.professionalId) throw new AppError(403, "FORBIDDEN", "This appointment belongs to another professional."); response.json({ appointment }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid appointment id.") : error); } });
appointmentsRouter.get("/appointments/:id/timeline", async (request, response, next) => { try { const appointment = await appointmentRepository.findAppointment(getDatabasePool(), request.authentication!.organizationId, z.string().uuid().parse(request.params.id)); if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found."); if (request.authentication!.role === "professional" && request.authentication!.professionalId !== appointment.professionalId) throw new AppError(403, "FORBIDDEN", "This appointment belongs to another professional."); response.json({ events: await appointmentRepository.listAppointmentEvents(getDatabasePool(), request.authentication!.organizationId, appointment.id) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid appointment id.") : error); } });
appointmentsRouter.post("/appointments", requireRole("owner", "manager"), async (request, response, next) => { try { const input = createSchema.parse(request.body); response.status(201).json({ id: await createAppointment(request.authentication!.organizationId, request.authentication!.userId, { ...input, startsAt: new Date(input.startsAt), customer: input.customer ? { birthDate: null, gender: null, email: null, phone: null, address: null, notes: null, ...input.customer } : undefined }) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid appointment data.") : error); } });
appointmentsRouter.get("/appointments/:id/schedule-options", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const { organizationId } = request.authentication!;
    const database = getDatabasePool();
    const appointment = await appointmentRepository.findAppointment(database, organizationId, z.string().uuid().parse(request.params.id));
    assertAppointmentCanMove(appointment);
    const { locationId, serviceId, professionalId, professionalName, startsAt } = appointment;

    if (request.query.date !== undefined || request.query.professionalId !== undefined) {
      const input = scheduleOptionsSchema.parse(request.query);
      if (input.professionalId === professionalId) {
        throw new AppError(409, "APPOINTMENT_SCHEDULE_CHANGED", "La cita ya está asignada a este profesional. Volvé a consultar su horario actual.");
      }
      const { slots } = await availabilityForOrganization({ id: organizationId }, {
        ...input, locationId, serviceId,
      }, appointment.durationMinutes);
      response.json({ slots: slots[input.professionalId] ?? [] });
      return;
    }

    const [location, service, professionals] = await Promise.all([
      findLocation(database, organizationId, locationId),
      findService(database, organizationId, serviceId),
      listProfessionalsForService(database, organizationId, serviceId),
    ]);
    if (!location?.active) throw new AppError(409, "LOCATION_INACTIVE", "La sucursal de esta cita ya no está activa.");
    if (!service?.active) throw new AppError(409, "SERVICE_INACTIVE", "El servicio de esta cita ya no está activo.");
    response.json({
      timezone: location.timezone,
      current: { professionalId, professionalName, startsAt },
      professionals: professionals.filter((professional) => professional.id !== professionalId),
    });
  } catch (error) {
    next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Revisá la fecha y el profesional elegido.") : error);
  }
});
appointmentsRouter.patch("/appointments/:id/schedule", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const { organizationId, userId } = request.authentication!;
    const input = moveSchema.parse(request.body);
    const expected = input.expectedSchedule;
    await moveAppointment(organizationId, userId, z.string().uuid().parse(request.params.id), new Date(input.startsAt), input.professionalId,
      expected && { professionalId: expected.professionalId, startsAt: new Date(expected.startsAt) });
    response.sendStatus(204);
  } catch (error) {
    next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid schedule data.") : error);
  }
});
appointmentsRouter.patch("/appointments/:id/status", requireRole("owner", "manager", "professional"), async (request, response, next) => { try { const context = request.authentication!; const appointmentId = z.string().uuid().parse(request.params.id); const appointment = await appointmentRepository.findAppointment(getDatabasePool(), context.organizationId, appointmentId); if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found."); if (context.role === "professional" && context.professionalId !== appointment.professionalId) throw new AppError(403, "FORBIDDEN", "This appointment belongs to another professional."); await changeAppointmentStatus(context.organizationId, context.userId, appointmentId, statusSchema.parse(request.body).status); response.sendStatus(204); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid status data.") : error); } });
