import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import { createProfessionalField, listProfessionalFields, updateProfessionalField } from "../repositories/professionalFieldRepository.js";

const fieldSchema = z.object({ label: z.string().trim().min(1).max(80), showInIndications: z.boolean() });
const fieldIdSchema = z.string().uuid();

function fieldError(error: unknown) {
  if (error instanceof z.ZodError) return new AppError(400, "VALIDATION_ERROR", "Revisá el nombre del campo.");
  if ((error as { code?: string } | null)?.code === "ER_DUP_ENTRY") {
    return new AppError(409, "PROFESSIONAL_FIELD_EXISTS", "Ya existe un campo con ese nombre.");
  }
  return error;
}

export const professionalFieldsRouter = Router();

professionalFieldsRouter.get("/organization/professional-fields", async (request, response, next) => {
  try {
    response.json({ fields: await listProfessionalFields(getDatabasePool(), request.authentication!.organizationId) });
  } catch (error) { next(error); }
});

professionalFieldsRouter.post("/organization/professional-fields", requireRole("owner"), async (request, response, next) => {
  try {
    const field = { id: randomUUID(), ...fieldSchema.parse(request.body) };
    await createProfessionalField(getDatabasePool(), request.authentication!.organizationId, field);
    response.status(201).json({ field });
  } catch (error) { next(fieldError(error)); }
});

professionalFieldsRouter.put("/organization/professional-fields/:id", requireRole("owner"), async (request, response, next) => {
  try {
    const field = { id: fieldIdSchema.parse(request.params.id), ...fieldSchema.parse(request.body) };
    if (!await updateProfessionalField(getDatabasePool(), request.authentication!.organizationId, field)) {
      throw new AppError(404, "PROFESSIONAL_FIELD_NOT_FOUND", "No se encontró el campo.");
    }
    response.json({ field });
  } catch (error) { next(fieldError(error)); }
});
