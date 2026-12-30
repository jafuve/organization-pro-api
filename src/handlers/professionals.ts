import { Router } from "express";
import { z } from "zod";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import { listProfessionalFields, listProfessionalFieldValues, saveProfessionalFieldValues } from "../repositories/professionalFieldRepository.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import { createProfessional, setProfessionalServices } from "../services/professionalService.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";

const namePrefix = z.string().trim().min(1).max(24).nullable().optional();
const createSchema = z.object({ namePrefix, displayName: z.string().trim().min(1).max(160), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366F1"), serviceIds: z.array(z.string().uuid()).default([]) });
const updateSchema = z.object({
  namePrefix,
  displayName: z.string().trim().min(1).max(160).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  active: z.boolean().optional(),
  fieldValues: z.array(z.object({ fieldId: z.string().uuid(), value: z.string().trim().max(240).nullable() }))
    .max(100).refine((values) => new Set(values.map(({ fieldId }) => fieldId)).size === values.length).optional(),
}).refine((input) => Object.keys(input).length > 0);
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
    const database = getDatabasePool();
    const organizationId = request.authentication!.organizationId;
    const [serviceIds, profileIds, fields, fieldValues] = await Promise.all([
      professionalRepository.listServiceIds(database, organizationId, id),
      accessProfiles.listProfessionalAccessProfileIds(database, organizationId, id),
      listProfessionalFields(database, organizationId),
      listProfessionalFieldValues(database, organizationId, id),
    ]);
    response.json({ professional, serviceIds, profileIds, fields, fieldValues });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional id.") : error); }
});
professionalsRouter.post("/professionals", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = createSchema.parse(request.body);
    response.status(201).json({ id: await createProfessional(request.authentication!.organizationId, input) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid professional data.") : error); }
});
professionalsRouter.patch("/professionals/:id", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const organizationId = request.authentication!.organizationId;
    const id = idSchema.parse(request.params.id);
    const { fieldValues, ...profile } = updateSchema.parse(request.body);
    await withTransaction(getDatabasePool(), async (connection) => {
      const updated = await professionalRepository.updateProfessional(connection, organizationId, id, profile);
      if (!updated) throw new AppError(404, "PROFESSIONAL_NOT_FOUND", "Professional not found.");
      if (fieldValues?.length) {
        const fields = await listProfessionalFields(connection, organizationId);
        const allowedIds = new Set(fields.map(({ id: fieldId }) => fieldId));
        if (fieldValues.some(({ fieldId }) => !allowedIds.has(fieldId))) {
          throw new AppError(400, "INVALID_PROFESSIONAL_FIELD", "Hay un campo que no pertenece a esta empresa.");
        }
        await saveProfessionalFieldValues(connection, organizationId, id, fieldValues.map(({ fieldId, value }) => ({
          fieldId, value: value || null,
        })));
      }
    });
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
