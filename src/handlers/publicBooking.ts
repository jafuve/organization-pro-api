import { Router } from "express";
import { z } from "zod";
import { AppError } from "../middleware/errors.js";
import { createPublicBooking, publicAvailability, publicConfiguration } from "../services/publicBookingService.js";

const slug = z.string().regex(/^[a-z0-9-]+$/).min(3).max(80);
const availability = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), locationId: z.string().uuid(), serviceId: z.string().uuid(), professionalId: z.string().uuid().optional() });
const booking = z.object({ locationId: z.string().uuid(), professionalId: z.string().uuid(), serviceId: z.string().uuid(), startsAt: z.string().datetime({ offset: true }), customer: z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), email: z.string().trim().email().max(254), phone: z.string().trim().max(40).nullable().optional() }) });

export const publicBookingRouter = Router();
publicBookingRouter.get("/:slug", async (request, response, next) => { try { response.json(await publicConfiguration(slug.parse(request.params.slug))); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid booking link.") : error); } });
publicBookingRouter.get("/:slug/availability", async (request, response, next) => { try { response.json(await publicAvailability(slug.parse(request.params.slug), availability.parse(request.query))); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid availability request.") : error); } });
publicBookingRouter.post("/:slug/bookings", async (request, response, next) => { try { response.status(201).json({ id: await createPublicBooking(slug.parse(request.params.slug), { ...booking.parse(request.body), startsAt: new Date(booking.parse(request.body).startsAt) }) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid booking data.") : error); } });
