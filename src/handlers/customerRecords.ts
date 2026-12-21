import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as customerRecordRepository from "../repositories/customerRecordRepository.js";
import * as appointmentRepository from "../repositories/appointmentRepository.js";
import * as customerRecordService from "../services/customerRecordService.js";
import * as recordTemplateRepository from "../repositories/recordTemplateRepository.js";
import * as customerRepository from "../repositories/customerRepository.js";
import * as organizationRepository from "../repositories/organizationRepository.js";
import type { UserRole } from "../repositories/authRepository.js";
import { renderAppointmentPdf, type PrintableRecord } from "../services/appointmentPdfService.js";
const id = z.string().uuid(); const answers = z.record(z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()])); const create = z.object({ templateId: id, appointmentId: id.nullable().optional(), professionalId: id.optional(), occurredAt: z.string().datetime(), answers }); const update = z.object({ occurredAt: z.string().datetime(), answers });
const actor = (request: { authentication?: { userId: string; organizationId: string; role: UserRole; professionalId: string | null } }) => request.authentication!;
const invalid = (error: unknown) => error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid record data.") : error;
const visibleRecord = (record: Awaited<ReturnType<typeof customerRecordRepository.findCustomerRecord>>) => {
  if (!record) return record;
  const answers = customerRecordService.redactSensitiveAnswers(record.schemaSnapshot, customerRecordService.decryptedAnswers(record.schemaSnapshot, record.answers));
  return { ...record, answers };
};
export const customerRecordsRouter = Router();
customerRecordsRouter.get("/record-templates/available", async (request, response, next) => { try { const context = actor(request); const templates = (await recordTemplateRepository.listRecordTemplates(getDatabasePool(), context.organizationId)).filter((template) => template.status === "active"); const allowed = []; for (const template of templates) { try { await customerRecordService.assertTemplatePermission(getDatabasePool(), context.organizationId, context, template.id, "canCreate"); allowed.push(template); } catch (error) { if (!(error instanceof AppError) || error.code !== "RECORD_PERMISSION_DENIED") throw error; } } response.json({ templates: allowed }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.get("/record-templates/:id/schema", async (request, response, next) => { try { const context = actor(request); const template = await recordTemplateRepository.findRecordTemplate(getDatabasePool(), context.organizationId, id.parse(request.params.id)); if (!template || template.status !== "active" || !template.currentVersionId) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Record template not found."); await customerRecordService.assertRecordAccess(getDatabasePool(), context.organizationId, context, template.id); const schema = await recordTemplateRepository.findRecordTemplateSchema(getDatabasePool(), context.organizationId, template.id, template.currentVersionId); response.json({ schema }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.get("/customers/:id/records", async (request, response, next) => { try { const context = actor(request); const records = await customerRecordRepository.listCustomerRecords(getDatabasePool(), context.organizationId, id.parse(request.params.id)); const visible = []; for (const record of records) { try { await customerRecordService.assertRecordAccess(getDatabasePool(), context.organizationId, context, record.templateId); visible.push(visibleRecord(record)); } catch (error) { if (!(error instanceof AppError) || error.code !== "RECORD_PERMISSION_DENIED") throw error; } } response.json({ records: visible }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.get("/appointments/:id/records", async (request, response, next) => { try { const context = actor(request); const appointment = await appointmentRepository.findAppointment(getDatabasePool(), context.organizationId, id.parse(request.params.id)); if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found."); if (context.role === "professional" && context.professionalId !== appointment.professionalId) throw new AppError(403, "RECORD_PERMISSION_DENIED", "This appointment belongs to another professional."); const records = await customerRecordRepository.listAppointmentRecords(getDatabasePool(), context.organizationId, appointment.id); const visible = []; for (const record of records) { try { await customerRecordService.assertRecordAccess(getDatabasePool(), context.organizationId, context, record.templateId); visible.push(visibleRecord(record)); } catch (error) { if (!(error instanceof AppError) || error.code !== "RECORD_PERMISSION_DENIED") throw error; } } response.json({ records: visible, count: visible.length }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.get("/appointments/:id/printable-record.pdf", async (request, response, next) => { try {
  const context = actor(request); const database = getDatabasePool(); const appointment = await appointmentRepository.findAppointment(database, context.organizationId, id.parse(request.params.id));
  if (!appointment) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found.");
  if (context.role === "professional" && context.professionalId !== appointment.professionalId) throw new AppError(403, "RECORD_PERMISSION_DENIED", "This appointment belongs to another professional.");
  const [customer, organization] = await Promise.all([customerRepository.findCustomer(database, context.organizationId, appointment.customerId), organizationRepository.findOrganization(database, context.organizationId)]);
  if (!customer || !organization) throw new AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment information not found.");
  const canPrint = async (templateId: string) => { try { await customerRecordService.assertRecordAccess(database, context.organizationId, context, templateId); return true; } catch (error) { if (error instanceof AppError && error.code === "RECORD_PERMISSION_DENIED") return false; throw error; } };
  const toPrintable = (record: Awaited<ReturnType<typeof customerRecordRepository.findCustomerRecord>>): PrintableRecord | undefined => {
    if (!record) return undefined;
    const decrypted = customerRecordService.decryptedAnswers(record.schemaSnapshot, record.answers);
    return { schema: record.schemaSnapshot, answers: context.role === "owner" ? decrypted : customerRecordService.redactSensitiveAnswers(record.schemaSnapshot, decrypted), status: record.status };
  };
  const [customerRecords, appointmentRecords, templates] = await Promise.all([
    customerRecordRepository.listCustomerRecords(database, context.organizationId, customer.id),
    customerRecordRepository.listAppointmentRecords(database, context.organizationId, appointment.id),
    recordTemplateRepository.listRecordTemplates(database, context.organizationId),
  ]);
  const profiles: PrintableRecord[] = [];
  for (const record of customerRecords.filter((item) => !item.appointmentId && item.isCurrent)) if (await canPrint(record.templateId)) { const printable = toPrintable(record); if (printable) profiles.push(printable); }
  const records: PrintableRecord[] = [];
  for (const record of appointmentRecords.slice().reverse()) if (await canPrint(record.templateId)) { const printable = toPrintable(record); if (printable) records.push(printable); }
  const existingTemplates = new Set(appointmentRecords.map((record) => record.templateId));
  for (const template of templates.filter((item) => item.status === "active" && item.currentVersionId && item.bindings.some((binding) => binding.active && binding.targetType === "appointment") && !existingTemplates.has(item.id))) {
    if (!await canPrint(template.id)) continue;
    const schema = await recordTemplateRepository.findRecordTemplateSchema(database, context.organizationId, template.id, template.currentVersionId!);
    if (schema) records.push({ schema, answers: {} });
  }
  const pdf = await renderAppointmentPdf({ organization, appointment, customer, profiles, records });
  response.setHeader("Content-Type", "application/pdf"); response.setHeader("Content-Disposition", `inline; filename="expediente-${customer.customerNumber}-${appointment.id}.pdf"`); response.setHeader("Cache-Control", "private, no-store"); response.send(pdf);
} catch (error) { next(invalid(error)); } });
customerRecordsRouter.post("/customers/:id/records", async (request, response, next) => { try { const input = create.parse(request.body); const context = actor(request); response.status(201).json({ id: await customerRecordService.createCustomerRecord(getDatabasePool(), context.organizationId, context, { customerId: id.parse(request.params.id), ...input, appointmentId: input.appointmentId ?? null }) }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.get("/customer-records/:id", async (request, response, next) => { try { const context = actor(request); const record = await customerRecordRepository.findCustomerRecord(getDatabasePool(), context.organizationId, id.parse(request.params.id)); if (!record) throw new AppError(404, "RECORD_NOT_FOUND", "Record not found."); await customerRecordService.assertRecordAccess(getDatabasePool(), context.organizationId, context, record.templateId); response.json({ record: visibleRecord(record) }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.get("/customer-records/:id/sensitive/:key", async (request, response, next) => { try { const context = actor(request); if (context.role !== "owner") throw new AppError(403, "RECORD_PERMISSION_DENIED", "Only owners can reveal sensitive record values."); const record = await customerRecordRepository.findCustomerRecord(getDatabasePool(), context.organizationId, id.parse(request.params.id)); if (!record) throw new AppError(404, "RECORD_NOT_FOUND", "Record not found."); const key = z.string().min(1).max(100).parse(request.params.key); const field = record.schemaSnapshot.sections.flatMap((section) => section.fields).find((item) => item.key === key && item.sensitive); if (!field) throw new AppError(404, "SENSITIVE_FIELD_NOT_FOUND", "Sensitive field not found."); await customerRecordRepository.insertCustomerRecordAuditEvent(getDatabasePool(), context.organizationId, { id: randomUUID(), recordId: record.id, actorUserId: context.userId, eventType: "sensitive_revealed", payload: { fieldKey: key } }); response.json({ value: customerRecordService.decryptedAnswers(record.schemaSnapshot, record.answers)[key] ?? null }); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.patch("/customer-records/:id", async (request, response, next) => { try { const context = actor(request); const input = update.parse(request.body); await customerRecordService.saveCustomerRecord(getDatabasePool(), context.organizationId, context, id.parse(request.params.id), input.answers, input.occurredAt); response.sendStatus(204); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.post("/customer-records/:id/finalize", async (request, response, next) => { try { const context = actor(request); await customerRecordService.finalizeCustomerRecord(getDatabasePool(), context.organizationId, context, id.parse(request.params.id)); response.sendStatus(204); } catch (error) { next(invalid(error)); } });
customerRecordsRouter.post("/customer-records/:id/corrections", async (request, response, next) => { try { const context = actor(request); response.status(201).json({ id: await customerRecordService.createCorrection(getDatabasePool(), context.organizationId, context, id.parse(request.params.id)) }); } catch (error) { next(invalid(error)); } });
