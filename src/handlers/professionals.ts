import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import { createProfessional, setProfessionalServices } from "../services/professionalService.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";

const createSchema = z.object({ displayName: z.string().trim().min(1).max(160), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366F1"), serviceIds: z.array(z.string().uuid()).default([]), login: z.object({ email: z.string().trim().email().max(254), password: z.string().min(12).max(256) }).optional() });
const updateSchema = z.object({ displayName: z.string().trim().min(1).max(160).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), active: z.boolean().optional() }).refine((input) => Object.keys(input).length > 0);
const serviceIdsSchema = z.object({ serviceIds: z.array(z.string().uuid()) });
const idSchema = z.string().uuid();
const profileIdsSchema = z.object({ profileIds: z.array(z.string().uuid()).max(50) });

export const professionalsRouter = Router();
professionalsRouter.get("/professionals", async (request, response, next) => {
  try { response.json({ professionals: await professionalRepository.listProfessionals(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
professionalsRouter.get("/professionals/:id", async (request, response, next) => {
  try {
    const id = idSchema.parse(request.params.id);
    const professional = await professionalRepository.findProfessional(getDatabasePool(), request.authentication!.organizationId, id);
    if (!professional) throw new AppError(404, "PROFESSIONAL_NOT_FOUND", "Professional not found.");
    response.json({ professional, serviceIds: await professionalRepository.listServiceIds(getDatabasePool(), request.authentication!.organizationId, id), profileIds: await accessProfiles.listProfessionalAccessProfileIds(getDatabasePool(), request.authentication!.organizationId, id) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional id.") : error); }
});
professionalsRouter.post("/professionals", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = createSchema.parse(request.body);
    if (input.login && request.authentication!.role !== "owner") throw new AppError(403, "FORBIDDEN", "Only an owner can create a professional login.");
    response.status(201).json({ id: await createProfessional(request.authentication!.organizationId, input) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional data.") : error); }
});
professionalsRouter.patch("/professionals/:id", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const updated = await professionalRepository.updateProfessional(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), updateSchema.parse(request.body));
    if (!updated) throw new AppError(404, "PROFESSIONAL_NOT_FOUND", "Professional not found.");
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional data.") : error); }
});
professionalsRouter.put("/professionals/:id/services", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    await setProfessionalServices(request.authentication!.organizationId, idSchema.parse(request.params.id), serviceIdsSchema.parse(request.body).serviceIds);
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional service data.") : error); }
});
professionalsRouter.put("/professionals/:id/access-profiles", requireRole("owner", "manager"), async (request, response, next) => { try { await accessProfiles.replaceProfessionalAccessProfiles(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), profileIdsSchema.parse(request.body).profileIds); response.sendStatus(204); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid access profiles.") : error); } });
