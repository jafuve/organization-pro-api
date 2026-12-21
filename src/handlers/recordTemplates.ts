import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as recordTemplateRepository from "../repositories/recordTemplateRepository.js";
import * as recordTemplateService from "../services/recordTemplateService.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";
import * as organizationRepository from "../repositories/organizationRepository.js";
import { renderBlankTemplatePdf } from "../services/appointmentPdfService.js";

const idSchema = z.string().uuid();
const fieldTypeSchema = z.enum(["short_text", "long_text", "integer", "decimal", "boolean", "date", "single_select", "multi_select"]);
const optionSchema = z.object({ id: z.string().trim().min(1).max(100), label: z.string().trim().min(1).max(255), position: z.number().int().min(0) });
const answerSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.array(z.string()), z.null()]);
const validationSchema = z.object({
  minLength: z.number().int().min(0).optional(), maxLength: z.number().int().min(0).optional(), textFormat: z.enum(["person_name", "alphanumeric"]).optional(), customPattern: z.string().min(1).max(500).optional(),
  min: z.number().finite().optional(), max: z.number().finite().optional(), decimalPlaces: z.number().int().min(0).max(12).optional(), minDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), maxDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), minSelections: z.number().int().min(0).optional(), maxSelections: z.number().int().min(0).optional()
}).strict().superRefine((value, context) => {
  for (const [min, max] of [[value.minLength, value.maxLength], [value.min, value.max], [value.minSelections, value.maxSelections], [value.minDate, value.maxDate]]) if (min !== undefined && max !== undefined && min > max) context.addIssue({ code: z.ZodIssueCode.custom, message: "Minimum cannot exceed maximum." });
  if (value.customPattern) try { new RegExp(value.customPattern, "u"); } catch { context.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid regular expression.", path: ["customPattern"] }); }
});
const fieldSchema = z.object({
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{0,99}$/), label: z.string().trim().min(1).max(255), fieldType: fieldTypeSchema,
  required: z.boolean(), options: z.array(optionSchema).max(100), position: z.number().int().min(0),
  helpText: z.string().trim().max(5000).nullable(), placeholder: z.string().trim().max(255).nullable(),
  columnSpan: z.union([z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(9), z.literal(12)]).default(12), unit: z.string().trim().min(1).max(24).nullable().default(null), sensitive: z.boolean().default(false), defaultValue: answerSchema.nullable().default(null), validation: validationSchema.nullable().default(null)
}).superRefine((field, context) => {
  const isSelect = field.fieldType === "single_select" || field.fieldType === "multi_select";
  if (isSelect && field.options.length === 0) context.addIssue({ code: z.ZodIssueCode.custom, message: "Select fields require options.", path: ["options"] });
  if (!isSelect && field.options.length > 0) context.addIssue({ code: z.ZodIssueCode.custom, message: "Only select fields can have options.", path: ["options"] });
  if (new Set(field.options.map((option) => option.id)).size !== field.options.length) context.addIssue({ code: z.ZodIssueCode.custom, message: "Option ids must be unique.", path: ["options"] });
  if (new Set(field.options.map((option) => option.position)).size !== field.options.length) context.addIssue({ code: z.ZodIssueCode.custom, message: "Option positions must be unique.", path: ["options"] });
  if (field.unit && field.fieldType !== "integer" && field.fieldType !== "decimal") context.addIssue({ code: z.ZodIssueCode.custom, message: "Units are only supported by numeric fields.", path: ["unit"] });
});
const draftSchema = z.object({
  changeKind: z.enum(["structural", "cosmetic"]).default("structural"),
  sections: z.array(z.object({ title: z.string().trim().min(1).max(160), position: z.number().int().min(0), fields: z.array(fieldSchema).max(100) })).max(100)
}).superRefine((draft, context) => {
  if (new Set(draft.sections.map((section) => section.position)).size !== draft.sections.length) context.addIssue({ code: z.ZodIssueCode.custom, message: "Section positions must be unique.", path: ["sections"] });
  const keys = draft.sections.flatMap((section) => section.fields.map((field) => field.key));
  if (new Set(keys).size !== keys.length) context.addIssue({ code: z.ZodIssueCode.custom, message: "Field keys must be unique within a version.", path: ["sections"] });
  for (const [sectionIndex, section] of draft.sections.entries()) {
    if (new Set(section.fields.map((field) => field.position)).size !== section.fields.length) context.addIssue({ code: z.ZodIssueCode.custom, message: "Field positions must be unique within a section.", path: ["sections", sectionIndex, "fields"] });
  }
});
const bindingSchema = z.object({ targetType: z.enum(["customer", "appointment"]), requiredForSave: z.boolean().default(false), minResponses: z.number().int().min(0).default(0), maxResponses: z.number().int().min(0).nullable().default(null), active: z.boolean().default(true) }).refine((binding) => binding.maxResponses === null || binding.maxResponses >= binding.minResponses);
const createSchema = z.object({ name: z.string().trim().min(1).max(160), mode: z.enum(["single", "repeatable"]).default("repeatable"), bindings: z.array(bindingSchema).max(2).default([]) }).superRefine((input, context) => { if (new Set(input.bindings.map((binding) => binding.targetType)).size !== input.bindings.length) context.addIssue({ code: z.ZodIssueCode.custom, message: "Targets must be unique." }); if (input.mode === "single" && input.bindings.some((binding) => binding.targetType === "appointment")) context.addIssue({ code: z.ZodIssueCode.custom, message: "Single templates cannot target appointments." }); });
const updateSchema = z.object({ name: z.string().trim().min(1).max(160).optional(), status: z.literal("active").optional() }).refine((input) => Object.keys(input).length > 0);
const professionalIdsSchema = z.object({ professionalIds: z.array(z.string().uuid()).max(500) });
const bindingsSchema = z.object({ bindings: z.array(bindingSchema).min(1).max(2) });
const accessSchema = z.object({ rules: z.array(z.object({ profileId: z.string().uuid(), canView: z.boolean(), canCreate: z.boolean(), canEdit: z.boolean() })).max(50) });

function validationError(error: unknown, message: string): unknown {
  return error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", message) : error;
}

export const recordTemplatesRouter = Router();
recordTemplatesRouter.use(requireRole("owner", "manager"));

recordTemplatesRouter.get("/record-templates", async (request, response, next) => {
  try { response.json({ templates: await recordTemplateRepository.listRecordTemplates(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
recordTemplatesRouter.post("/record-templates/preview.pdf", async (request, response, next) => {
  try {
    const name = z.string().trim().min(1).max(160).parse(request.body.name);
    const draft = draftSchema.parse(request.body);
    const organization = await organizationRepository.findOrganization(getDatabasePool(), request.authentication!.organizationId);
    if (!organization) throw new AppError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
    const schema = {
      templateId: "preview",
      templateName: name,
      versionId: "preview",
      versionNumber: 0,
      sections: draft.sections.map((section, sectionPosition) => ({
        id: `preview-section-${sectionPosition}`,
        ...section,
        fields: section.fields.map((field, position) => ({ id: `preview-${field.key}`, ...field, position }))
      }))
    };
    const pdf = await renderBlankTemplatePdf({ organization, name, schema });
    response.setHeader("Content-Type", "application/pdf"); response.setHeader("Content-Disposition", 'inline; filename="vista-previa-plantilla.pdf"'); response.setHeader("Cache-Control", "private, no-store"); response.send(pdf);
  } catch (error) { next(validationError(error, "Invalid record template preview.")); }
});

recordTemplatesRouter.post("/record-templates", async (request, response, next) => {
  try {
    const input = createSchema.parse(request.body);
    const id = await recordTemplateService.createRecordTemplate(getDatabasePool(), request.authentication!.organizationId, request.authentication!.userId, input.name, input.mode, input.bindings);
    response.status(201).json({ id });
  } catch (error) { next(validationError(error, "Invalid record template data.")); }
});

recordTemplatesRouter.put("/record-templates/:id/bindings", async (request, response, next) => {
  try { const input = bindingsSchema.parse(request.body); await recordTemplateService.setRecordTemplateBindings(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), request.authentication!.userId, input.bindings); response.sendStatus(204); }
  catch (error) { next(validationError(error, "Invalid record template bindings.")); }
});

recordTemplatesRouter.get("/record-templates/:id", async (request, response, next) => {
  try {
    const id = idSchema.parse(request.params.id);
    const organizationId = request.authentication!.organizationId;
    const template = await recordTemplateRepository.findRecordTemplate(getDatabasePool(), organizationId, id);
    if (!template) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Record template not found.");
    const versions = await recordTemplateRepository.listRecordTemplateVersions(getDatabasePool(), organizationId, id);
    const draft = versions.find((version) => version.status === "draft");
    const previewVersion = draft ?? versions.find((version) => version.id === template.currentVersionId);
    response.json({ template, versions, preview: previewVersion ? await recordTemplateRepository.findRecordTemplateSchema(getDatabasePool(), organizationId, id, previewVersion.id) : null });
  } catch (error) { next(validationError(error, "Invalid record template id.")); }
});

recordTemplatesRouter.patch("/record-templates/:id", async (request, response, next) => {
  try {
    const id = idSchema.parse(request.params.id);
    const input = updateSchema.parse(request.body);
    const context = request.authentication!;
    if (input.name) await recordTemplateService.renameRecordTemplate(getDatabasePool(), context.organizationId, id, context.userId, input.name);
    if (input.status === "active") await recordTemplateService.reactivateRecordTemplate(getDatabasePool(), context.organizationId, id, context.userId);
    response.sendStatus(204);
  } catch (error) { next(validationError(error, "Invalid record template update.")); }
});

recordTemplatesRouter.put("/record-templates/:id/draft", async (request, response, next) => {
  try {
    const id = idSchema.parse(request.params.id);
    const input = draftSchema.parse(request.body);
    const result = await recordTemplateService.saveRecordTemplateDraft(getDatabasePool(), request.authentication!.organizationId, id, request.authentication!.userId, { sections: input.sections }, input.changeKind);
    response.json(result);
  } catch (error) { next(validationError(error, "Invalid record template draft.")); }
});

recordTemplatesRouter.post("/record-templates/:id/publish", async (request, response, next) => {
  try {
    await recordTemplateService.publishRecordTemplate(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), request.authentication!.userId);
    response.sendStatus(204);
  } catch (error) { next(validationError(error, "Invalid record template id.")); }
});

recordTemplatesRouter.post("/record-templates/:id/archive", async (request, response, next) => {
  try {
    await recordTemplateService.archiveRecordTemplate(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), request.authentication!.userId);
    response.sendStatus(204);
  } catch (error) { next(validationError(error, "Invalid record template id.")); }
});

recordTemplatesRouter.put("/record-templates/:id/professionals", async (request, response, next) => {
  try {
    await recordTemplateService.setRecordTemplateProfessionals(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), request.authentication!.userId, professionalIdsSchema.parse(request.body).professionalIds);
    response.sendStatus(204);
  } catch (error) { next(validationError(error, "Invalid template professionals.")); }
});
recordTemplatesRouter.get("/record-templates/:id/access-profiles", async (request, response, next) => { try { response.json({ rules: await accessProfiles.listTemplateAccess(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id)) }); } catch (error) { next(validationError(error, "Invalid template access.")); } });
recordTemplatesRouter.put("/record-templates/:id/access-profiles", async (request, response, next) => { try { const template = await recordTemplateRepository.findRecordTemplate(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id)); if (!template) throw new AppError(404, "TEMPLATE_NOT_FOUND", "Record template not found."); if (template.status === "archived") throw new AppError(409, "TEMPLATE_ARCHIVED", "Archived templates cannot change access."); await accessProfiles.replaceTemplateAccess(getDatabasePool(), request.authentication!.organizationId, template.id, accessSchema.parse(request.body).rules); response.sendStatus(204); } catch (error) { next(validationError(error, "Invalid template access.")); } });
