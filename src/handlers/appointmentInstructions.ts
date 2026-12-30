import { Router } from "express";
import { z } from "zod";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import { findInstructions, saveInstructions } from "../repositories/appointmentInstructionsRepository.js";
import { findAppointment, findAppointmentForUpdate, type Appointment } from "../repositories/appointmentRepository.js";
import type { AuthenticatedUser } from "../repositories/authRepository.js";
import { listPrintableProfessionalFields } from "../repositories/professionalFieldRepository.js";
import { findProfessional } from "../repositories/professionalRepository.js";
import { findOrganization } from "../repositories/organizationRepository.js";
import type { PrivateStorage } from "../services/privateStorage.js";
import { renderAppointmentInstructionsPdf } from "../services/appointmentPdfService.js";

const appointmentIdSchema = z.string().uuid();
const instructionsSchema = z.object({
  version: z.number().int().min(1).max(4_294_967_295).nullable(),
  treatments: z.array(z.object({
    treatment: z.string().trim().min(1).max(240),
    quantity: z.string().trim().max(120).default(""),
    usage: z.string().trim().min(1).max(2000),
  })).min(1).max(50),
  notes: z.string().trim().max(3000).nullish().transform((value) => value || null),
});

function assertAppointmentAccess(appointment: Appointment | undefined, actor: AuthenticatedUser): asserts appointment is Appointment {
  if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "No se encontró la cita.");
  if (actor.role === "professional" && actor.professionalId !== appointment.professionalId) {
    throw new AppError(403, "FORBIDDEN", "Esta cita pertenece a otro profesional.");
  }
}

function validationError(error: unknown) {
  return error instanceof z.ZodError
    ? new AppError(400, "VALIDATION_ERROR", "Revisá el tratamiento, la cantidad y el uso de cada indicación.")
    : error;
}

export function createAppointmentInstructionsRouter(storage: () => PrivateStorage) {
  const appointmentInstructionsRouter = Router();

  appointmentInstructionsRouter.use("/appointments/:id/indications", requireRole("owner", "manager", "professional"));

  appointmentInstructionsRouter.get("/appointments/:id/indications", async (request, response, next) => {
    try {
      const actor = request.authentication!;
      const id = appointmentIdSchema.parse(request.params.id);
      const database = getDatabasePool();
      const appointment = await findAppointment(database, actor.organizationId, id);
      assertAppointmentAccess(appointment, actor);
      const instructions = await findInstructions(database, actor.organizationId, id);
      response.setHeader("Cache-Control", "private, no-store");
      response.json({ instructions });
    } catch (error) {
      next(validationError(error));
    }
  });

  appointmentInstructionsRouter.put("/appointments/:id/indications", async (request, response, next) => {
    try {
      const actor = request.authentication!;
      const id = appointmentIdSchema.parse(request.params.id);
      const { version, ...content } = instructionsSchema.parse(request.body);
      const instructions = await withTransaction(getDatabasePool(), async (connection) => {
        const appointment = await findAppointmentForUpdate(connection, actor.organizationId, id);
        assertAppointmentAccess(appointment, actor);
        if (appointment.status === "cancelled" || appointment.status === "no_show") {
          throw new AppError(409, "APPOINTMENT_UNAVAILABLE", "No se pueden editar las indicaciones de una cita cancelada o sin asistencia.");
        }

        const current = await findInstructions(connection, actor.organizationId, id);
        if (current && current.notes === content.notes && current.treatments.length === content.treatments.length &&
          current.treatments.every((item, index) => {
            const treatment = content.treatments[index];
            return item.treatment === treatment.treatment && item.quantity === treatment.quantity && item.usage === treatment.usage;
          })) {
          return current;
        }
        if (version !== (current?.version ?? null)) {
          throw new AppError(409, "INSTRUCTIONS_CHANGED", "Alguien guardó cambios en estas indicaciones. Volvé a abrirlas antes de guardar.");
        }
        await saveInstructions(connection, actor.organizationId, id, actor.userId, content);
        return findInstructions(connection, actor.organizationId, id);
      });
      response.setHeader("Cache-Control", "private, no-store");
      response.json({ instructions });
    } catch (error) {
      next(validationError(error));
    }
  });

  appointmentInstructionsRouter.get("/appointments/:id/indications/print.pdf", async (request, response, next) => {
    try {
      const actor = request.authentication!;
      const id = appointmentIdSchema.parse(request.params.id);
      const database = getDatabasePool();
      const appointment = await findAppointment(database, actor.organizationId, id);
      assertAppointmentAccess(appointment, actor);
      const instructions = await findInstructions(database, actor.organizationId, id);
      if (!instructions) throw new AppError(404, "INSTRUCTIONS_NOT_FOUND", "Esta cita todavía no tiene indicaciones.");
      const [organization, professional, professionalFields] = await Promise.all([
        findOrganization(database, actor.organizationId),
        findProfessional(database, actor.organizationId, appointment.professionalId),
        listPrintableProfessionalFields(database, actor.organizationId, appointment.professionalId),
      ]);
      if (!organization) throw new AppError(404, "ORGANIZATION_NOT_FOUND", "No se encontró la organización.");

      const pdf = await renderAppointmentInstructionsPdf({ storage, organization, appointment, instructions, namePrefix: professional?.namePrefix, professionalFields });
      response.setHeader("Content-Type", "application/pdf");
      response.setHeader("Content-Disposition", `inline; filename="indicaciones-${appointment.id}.pdf"`);
      response.setHeader("Cache-Control", "private, no-store");
      response.send(pdf);
    } catch (error) {
      next(validationError(error));
    }
  });
  return appointmentInstructionsRouter;
}
