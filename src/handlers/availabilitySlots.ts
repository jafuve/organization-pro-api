import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import { findOrganization } from "../repositories/organizationRepository.js";
import { availabilityForOrganization } from "../services/publicBookingService.js";

const querySchema = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), locationId: z.string().uuid(), serviceId: z.string().uuid(), professionalId: z.string().uuid() });
export const availabilitySlotsRouter = Router();
availabilitySlotsRouter.get("/availability", async (request, response, next) => {
  try {
    const organization = await findOrganization(getDatabasePool(), request.authentication!.organizationId);
    if (!organization) throw new AppError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
    response.json(await availabilityForOrganization(organization, querySchema.parse(request.query)));
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid availability request.") : error); }
});
