import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as serviceRepository from "../repositories/serviceRepository.js";

const durationSchema = z.number().int().min(15).max(24 * 60).refine((value) => value % 15 === 0, "Duration must be in 15-minute increments.");
const createSchema = z.object({ name: z.string().trim().min(1).max(160), description: z.string().trim().max(5000).nullable().optional(), durationMinutes: durationSchema, price: z.number().min(0).max(9_999_999) });
const updateSchema = createSchema.partial().extend({ active: z.boolean().optional() }).refine((input) => Object.keys(input).length > 0);
const idSchema = z.string().uuid();

export const servicesRouter = Router();
servicesRouter.get("/services", async (request, response, next) => {
  try { response.json({ services: await serviceRepository.listServices(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
servicesRouter.post("/services", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = createSchema.parse(request.body);
    const id = randomUUID();
    await serviceRepository.createService(getDatabasePool(), { id, organizationId: request.authentication!.organizationId, active: true, description: null, ...input });
    response.status(201).json({ id });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid service data.") : error); }
});
servicesRouter.patch("/services/:id", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const updated = await serviceRepository.updateService(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), updateSchema.parse(request.body));
    if (!updated) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found.");
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid service data.") : error); }
});
