import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import * as organizationRepository from "../repositories/organizationRepository.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";

const updateSchema = z.object({ name: z.string().trim().min(1).max(160).optional(), brandName: z.string().trim().min(1).max(160).nullable().optional(), publicBookingEnabled: z.boolean().optional(), bookingPolicies: z.object({ cancellationHours: z.number().int().min(0).max(24 * 365), rescheduleHours: z.number().int().min(0).max(24 * 365) }).optional() }).refine((input) => Object.keys(input).length > 0);

export const organizationRouter = Router();
organizationRouter.get("/organization", async (request, response, next) => {
  try {
    const organization = await organizationRepository.findOrganization(getDatabasePool(), request.authentication!.organizationId);
    if (!organization) throw new AppError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
    response.json({ organization });
  } catch (error) { next(error); }
});
organizationRouter.patch("/organization", requireRole("owner"), async (request, response, next) => {
  try {
    const input = updateSchema.parse(request.body);
    await organizationRepository.updateOrganization(getDatabasePool(), request.authentication!.organizationId, input);
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid organization data.") : error); }
});
