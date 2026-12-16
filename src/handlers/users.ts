import { Router } from "express";
import { randomInt, randomUUID } from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import * as userRepository from "../repositories/userRepository.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";
import { AppError } from "../middleware/errors.js";
import { createProfessional } from "../services/professionalService.js";

const securePasswordSchema = z.string().min(12).max(256).regex(/[a-z]/).regex(/[A-Z]/).regex(/\d/).regex(/[^A-Za-z0-9]/);
const syllables = ["ba", "be", "ca", "do", "fa", "ki", "la", "mi", "na", "pe", "ra", "so", "ta", "vi", "zo", "lu"];
const readableWord = () => `${syllables[randomInt(syllables.length)]}${syllables[randomInt(syllables.length)]}`;
const temporaryPassword = () => `${readableWord()}-${readableWord()}-${randomInt(10_000).toString().padStart(4, "0")}`;

export const usersRouter = Router();
usersRouter.get("/users", requireRole("owner", "manager"), async (request, response, next) => {
  try { response.json({ users: await userRepository.listOrganizationUsers(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
usersRouter.post("/users", requireRole("owner"), async (request, response, next) => { try { const input = z.object({ fullName: z.string().trim().min(1).max(160), email: z.string().trim().email().max(254), role: z.enum(["manager", "staff", "professional"]), profileIds: z.array(z.string().uuid()).max(50).default([]) }).parse(request.body); const organizationId = request.authentication!.organizationId; const initialPassword = temporaryPassword(); if (input.role === "professional") { const professionalId = await createProfessional(organizationId, { displayName: input.fullName, color: "#6366F1", serviceIds: [], login: { email: input.email, password: initialPassword } }); if (input.profileIds.length) await accessProfiles.replaceProfessionalAccessProfiles(getDatabasePool(), organizationId, professionalId, input.profileIds); response.status(201).json({ id: professionalId, professionalId, temporaryPassword: initialPassword }); return; } const id = randomUUID(); await userRepository.insertOrganizationUser(getDatabasePool(), { id, organizationId, fullName: input.fullName, email: input.email, passwordHash: await argon2.hash(initialPassword), role: input.role }); if (input.role === "staff") await accessProfiles.replaceUserAccessProfiles(getDatabasePool(), organizationId, id, input.profileIds); response.status(201).json({ id, temporaryPassword: initialPassword }); } catch (error) { next(error); } });

usersRouter.patch("/users/:id", requireRole("owner"), async (request, response, next) => {
  try {
    const id = z.string().uuid().parse(request.params.id);
    const input = z.object({ fullName: z.string().trim().min(1).max(160), email: z.string().trim().email().max(254), password: securePasswordSchema.optional(), profileIds: z.array(z.string().uuid()).max(50).optional() }).parse(request.body);
    const organizationId = request.authentication!.organizationId;
    if (!await userRepository.updateOrganizationUser(getDatabasePool(), organizationId, id, { ...input, passwordHash: input.password ? await argon2.hash(input.password) : undefined })) throw new AppError(404, "USER_NOT_FOUND", "User not found.");
    if (input.profileIds) await accessProfiles.replaceUserAccessProfiles(getDatabasePool(), organizationId, id, input.profileIds);
    response.sendStatus(204);
  } catch (error) { next(error); }
});

usersRouter.patch("/users/:id/status", requireRole("owner"), async (request, response, next) => {
  try {
    const id = z.string().uuid().parse(request.params.id);
    const status = z.object({ status: z.enum(["active", "inactive"]) }).parse(request.body).status;
    if (!await userRepository.updateOrganizationUserStatus(getDatabasePool(), request.authentication!.organizationId, id, status)) throw new AppError(404, "USER_NOT_FOUND_OR_PROTECTED", "User not found or cannot be archived.");
    response.sendStatus(204);
  } catch (error) { next(error); }
});
