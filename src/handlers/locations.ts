import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as locationRepository from "../repositories/locationRepository.js";
import { replaceLocationSchedules } from "../services/scheduleService.js";

const createSchema = z.object({ name: z.string().trim().min(1).max(160), timezone: z.string().trim().min(1).max(64) });
const updateSchema = createSchema.partial().extend({ active: z.boolean().optional() }).refine((input) => Object.keys(input).length > 0);
const idSchema = z.string().uuid();
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const scheduleSchema = z.object({ weekday: z.number().int().min(0).max(6), startsAt: timeSchema, endsAt: timeSchema }).refine((value) => value.startsAt < value.endsAt, { message: "End time must be after start time." });
const replaceSchedulesSchema = z.object({ schedules: z.array(scheduleSchema).max(50) });

export const locationsRouter = Router();
locationsRouter.get("/locations", async (request, response, next) => {
  try { response.json({ locations: await locationRepository.listLocations(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
locationsRouter.post("/locations", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = createSchema.parse(request.body);
    const id = randomUUID();
    await locationRepository.createLocation(getDatabasePool(), { id, organizationId: request.authentication!.organizationId, active: true, ...input });
    response.status(201).json({ id });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid location data.") : error); }
});
locationsRouter.get("/locations/:id/schedules", async (request, response, next) => {
  try { response.json({ schedules: await locationRepository.listSchedules(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id)) }); }
  catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid location id.") : error); }
});
locationsRouter.put("/locations/:id/schedules", requireRole("owner", "manager"), async (request, response, next) => {
  try { await replaceLocationSchedules(request.authentication!.organizationId, idSchema.parse(request.params.id), replaceSchedulesSchema.parse(request.body).schedules); response.sendStatus(204); }
  catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid location schedule data.") : error); }
});
locationsRouter.patch("/locations/:id", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const updated = await locationRepository.updateLocation(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), updateSchema.parse(request.body));
    if (!updated) throw new AppError(404, "LOCATION_NOT_FOUND", "Location not found.");
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid location data.") : error); }
});
