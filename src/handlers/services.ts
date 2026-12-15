import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import * as serviceCategoryRepository from "../repositories/serviceCategoryRepository.js";
import * as serviceRepository from "../repositories/serviceRepository.js";

const durationSchema = z.number().int().min(15).max(24 * 60).refine((value) => value % 15 === 0, "Duration must be in 15-minute increments.");
const createSchema = z.object({ name: z.string().trim().min(1).max(160), description: z.string().trim().max(5000).nullable().optional(), durationMinutes: durationSchema, price: z.number().min(0).max(9_999_999), categoryId: z.string().uuid() });
const updateSchema = createSchema.partial().extend({ active: z.boolean().optional() }).refine((input) => Object.keys(input).length > 0);
const idSchema = z.string().uuid();
const categorySchema = z.object({ name: z.string().trim().min(1).max(100) });
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const priceRuleSchema = z.object({ weekday: z.number().int().min(0).max(6), startsAt: timeSchema, endsAt: timeSchema, price: z.number().min(0).max(9_999_999) }).refine((rule) => rule.startsAt < rule.endsAt, "End time must be after start time.");
const priceRulesSchema = z.object({ rules: z.array(priceRuleSchema).max(100) });

export const servicesRouter = Router();
servicesRouter.get("/service-categories", async (request, response, next) => {
  try { response.json({ categories: await serviceCategoryRepository.listServiceCategories(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
servicesRouter.post("/service-categories", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = categorySchema.parse(request.body);
    const categories = await serviceCategoryRepository.listServiceCategories(getDatabasePool(), request.authentication!.organizationId);
    if (categories.some((category) => category.name.localeCompare(input.name, undefined, { sensitivity: "accent" }) === 0)) throw new AppError(409, "CATEGORY_EXISTS", "A category with this name already exists.");
    const id = randomUUID();
    await serviceCategoryRepository.createServiceCategory(getDatabasePool(), { id, organizationId: request.authentication!.organizationId, ...input });
    response.status(201).json({ id, ...input });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid category data.") : error); }
});
servicesRouter.get("/services", async (request, response, next) => {
  try { response.json({ services: await serviceRepository.listServices(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
servicesRouter.post("/services", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = createSchema.parse(request.body);
    const id = randomUUID();
    if (!await serviceCategoryRepository.categoryBelongsToOrganization(getDatabasePool(), request.authentication!.organizationId, input.categoryId)) throw new AppError(400, "INVALID_CATEGORY", "Category does not belong to this organization.");
    await serviceRepository.createService(getDatabasePool(), { id, organizationId: request.authentication!.organizationId, active: true, description: null, ...input });
    response.status(201).json({ id });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid service data.") : error); }
});
servicesRouter.patch("/services/:id", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const input = updateSchema.parse(request.body);
    if (input.categoryId && !await serviceCategoryRepository.categoryBelongsToOrganization(getDatabasePool(), request.authentication!.organizationId, input.categoryId)) throw new AppError(400, "INVALID_CATEGORY", "Category does not belong to this organization.");
    const updated = await serviceRepository.updateService(getDatabasePool(), request.authentication!.organizationId, idSchema.parse(request.params.id), input);
    if (!updated) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found.");
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid service data.") : error); }
});
servicesRouter.get("/services/:id/price-rules", async (request, response, next) => {
  try {
    const id = idSchema.parse(request.params.id);
    if (!await serviceRepository.findService(getDatabasePool(), request.authentication!.organizationId, id)) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found.");
    response.json({ rules: await serviceRepository.listPriceRules(getDatabasePool(), request.authentication!.organizationId, id) });
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid service id.") : error); }
});
servicesRouter.put("/services/:id/price-rules", requireRole("owner", "manager"), async (request, response, next) => {
  try {
    const id = idSchema.parse(request.params.id); const rules = priceRulesSchema.parse(request.body).rules;
    const service = await serviceRepository.findService(getDatabasePool(), request.authentication!.organizationId, id);
    if (!service) throw new AppError(404, "SERVICE_NOT_FOUND", "Service not found.");
    if (!service.active) throw new AppError(409, "SERVICE_INACTIVE", "Archived services cannot be assigned price rules.");
    for (let index = 0; index < rules.length; index += 1) for (let comparison = index + 1; comparison < rules.length; comparison += 1) {
      const current = rules[index]; const other = rules[comparison];
      if (current.weekday === other.weekday && current.startsAt < other.endsAt && other.startsAt < current.endsAt) throw new AppError(409, "PRICE_RULE_OVERLAP", "Price rules cannot overlap on the same day.");
    }
    await serviceRepository.replacePriceRules(getDatabasePool(), id, rules);
    response.sendStatus(204);
  } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid price rules.") : error); }
});
