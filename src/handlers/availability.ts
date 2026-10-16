import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as scheduleRepository from "../repositories/scheduleRepository.js";
import { createAvailabilityBlock, replaceSchedules } from "../services/scheduleService.js";

const idSchema = z.string().uuid();
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const scheduleSchema = z.object({ locationId: z.string().uuid(), weekday: z.number().int().min(0).max(6), startsAt: timeSchema, endsAt: timeSchema }).refine((value) => value.startsAt < value.endsAt, { message: "End time must be after start time." });
const replaceSchema = z.object({ schedules: z.array(scheduleSchema).max(50) });
const blockSchema = z.object({ professionalId: z.string().uuid().nullable().optional(), locationId: z.string().uuid().nullable().optional(), startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }), reason: z.string().trim().max(500).nullable().optional() }).refine((value) => new Date(value.startsAt) < new Date(value.endsAt), { message: "End time must be after start time." });
const rangeSchema = z.object({ from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() });

export const availabilityRouter = Router();
availabilityRouter.get("/professionals/:id/schedules", async (request, response, next) => {
  try {
    response.json({ schedules: await scheduleRepository.listWeeklySchedules(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id)) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional id.") : error); }
});
availabilityRouter.put("/professionals/:id/schedules", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    await replaceSchedules(request.authentication!.organizationId, idSchema.parse(request.params.id), replaceSchema.parse(request.body).schedules);
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid schedule data.") : error); }
});
availabilityRouter.get("/availability-blocks", async (request, response, next) => {
  try {
    const range = rangeSchema.parse(request.query);
    response.json({ blocks: await scheduleRepository.listBlocks(getDatabasePool(), request.authentication!.organizationId, range.from, range.to) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid range.") : error); }
});
availabilityRouter.post("/availability-blocks", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = blockSchema.parse(request.body);
    response.status(201).json({ id: await createAvailabilityBlock(request.authentication!.organizationId, request.authentication!.userId, { professionalId: input.professionalId ?? null, locationId: input.locationId ?? null, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason ?? null }) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid availability block.") : error); }
});
availabilityRouter.delete("/availability-blocks/:id", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const deleted = await scheduleRepository.deleteBlock(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id));
    if (!deleted) throw new AppError(404, "AVAILABILITY_BLOCK_NOT_FOUND", "Availability block not found.");
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid availability block id.") : error); }
});
