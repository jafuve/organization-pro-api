import { Router } from "express";
import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import * as userRepository from "../repositories/userRepository.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";

export const usersRouter = Router();
usersRouter.get("/users", requireRole("owner", "manager"), async (request, response, next) => {
  try { response.json({ users: await userRepository.listOrganizationUsers(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
usersRouter.post("/users", requireRole("owner"), async (request, response, next) => { try { const input = z.object({ fullName: z.string().trim().min(1).max(160), email: z.string().trim().email().max(254), password: z.string().min(12).max(256), role: z.enum(["manager", "staff"]), profileIds: z.array(z.string().uuid()).max(50).default([]) }).parse(request.body); const id = randomUUID(); const organizationId = request.authentication!.organizationId; await userRepository.insertOrganizationUser(getDatabasePool(), { id, organizationId, fullName: input.fullName, email: input.email, passwordHash: await argon2.hash(input.password), role: input.role }); if (input.role === "staff") await accessProfiles.replaceUserAccessProfiles(getDatabasePool(), organizationId, id, input.profileIds); response.status(201).json({ id }); } catch (error) { next(error); } });
