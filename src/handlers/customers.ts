import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as customerRepository from "../repositories/customerRepository.js";

const createSchema = z.object({ fullName: z.string().trim().min(1).max(160), email: z.string().trim().email().max(254).nullable().optional(), phone: z.string().trim().max(40).nullable().optional(), notes: z.string().trim().max(5000).nullable().optional() });
export const customersRouter = Router();
customersRouter.get("/customers", async (request, response, next) => { try { response.json({ customers: await customerRepository.listCustomers(getDatabasePool(), request.authentication!.organizationId, z.string().max(100).optional().parse(request.query.search)) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid search.") : error); } });
customersRouter.post("/customers", async (request, response, next) => { try { response.status(201).json({ customer: await customerRepository.createCustomer(getDatabasePool(), request.authentication!.organizationId, { email: null, phone: null, notes: null, ...createSchema.parse(request.body) }) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid customer data.") : error); } });
customersRouter.get("/customers/:id", async (request, response, next) => { try { const id = z.string().uuid().parse(request.params.id); const customer = await customerRepository.findCustomer(getDatabasePool(), request.authentication!.organizationId, id); if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found."); const { listAppointmentsForCustomer } = await import("../repositories/appointmentRepository.js"); response.json({ customer, appointments: await listAppointmentsForCustomer(getDatabasePool(), request.authentication!.organizationId, id) }); } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid customer id.") : error); } });
