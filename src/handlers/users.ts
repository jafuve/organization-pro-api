import { Router } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import { z } from "zod";
import { teamAccount } from "../services/accountService.js";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import * as userRepository from "../repositories/userRepository.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";
import { AppError } from "../middleware/errors.js";
import { createProfessional } from "../services/professionalService.js";

export const usersRouter = Router();
usersRouter.get(
  "/users",
  requireRole("owner", "manager"),
  async (request, response, next) => {
    try {
      response.json({
        users: await userRepository.listOrganizationUsers(
          getDatabasePool(),
          request.authentication!.organizationId,
        ),
      });
    } catch (error) {
      next(error);
    }
  },
);
usersRouter.post(
  "/users",
  requireRole("owner"),
  async (request, response, next) => {
    try {
      const input = z
        .object({
          fullName: z.string().trim().min(1).max(160),
          email: z.string().trim().email().max(254),
          code: z.string().trim().max(64).optional(),
          role: z.enum(["manager", "staff", "professional"]),
          profileIds: z.array(z.string().uuid()).max(50).default([]),
        })
        .parse(request.body);
      const organizationId = request.authentication!.organizationId;
      const initialPassword = input.code
        ? null
        : randomBytes(15).toString("base64url");
      const hash = initialPassword ? await argon2.hash(initialPassword) : "";
      if (input.role === "professional") {
        const professionalId = await createProfessional(organizationId, {
          displayName: input.fullName,
          color: "#6366F1",
          serviceIds: [],
          profileIds: input.profileIds,
          login: { email: input.email, hash, code: input.code },
        });
        response.status(201).json({
          id: professionalId,
          professionalId,
          temporaryPassword: initialPassword,
        });
        return;
      }
      const id = randomUUID();
      const role = input.role;
      await withTransaction(getDatabasePool(), async (db) => {
        const accountId = await teamAccount(db, input.email, hash, input.code);
        await userRepository.insertOrganizationUser(db, {
          id,
          organizationId,
          fullName: input.fullName,
          accountId,
          role,
        });
        if (role === "staff")
          await accessProfiles.replaceUserAccessProfiles(
            db,
            organizationId,
            id,
            input.profileIds,
          );
      });
      response.status(201).json({ id, temporaryPassword: initialPassword });
    } catch (error) {
      next(
        (error as { code?: string }).code === "ER_DUP_ENTRY"
          ? new AppError(
              409,
              "MEMBER_EXISTS",
              "La persona ya pertenece a este negocio.",
            )
          : error,
      );
    }
  },
);

usersRouter.patch(
  "/users/:id",
  requireRole("owner"),
  async (request, response, next) => {
    try {
      const id = z.string().uuid().parse(request.params.id);
      const input = z
        .object({
          fullName: z.string().trim().min(1).max(160),
          profileIds: z.array(z.string().uuid()).max(50).optional(),
        })
        .strict()
        .parse(request.body);
      const organizationId = request.authentication!.organizationId;
      if (
        !(await userRepository.updateOrganizationUser(
          getDatabasePool(),
          organizationId,
          id,
          input,
        ))
      )
        throw new AppError(404, "USER_NOT_FOUND", "User not found.");
      if (input.profileIds)
        await accessProfiles.replaceUserAccessProfiles(
          getDatabasePool(),
          organizationId,
          id,
          input.profileIds,
        );
      response.sendStatus(204);
    } catch (error) {
      next(error);
    }
  },
);

usersRouter.patch(
  "/users/:id/status",
  requireRole("owner"),
  async (request, response, next) => {
    try {
      const id = z.string().uuid().parse(request.params.id);
      const status = z
        .object({ status: z.enum(["active", "inactive"]) })
        .parse(request.body).status;
      await withTransaction(getDatabasePool(), async (db) => {
        const updated = await userRepository.updateOrganizationUserStatus(
          db,
          request.authentication!.organizationId,
          id,
          status,
        );
        if (!updated)
          throw new AppError(
            404,
            "USER_NOT_FOUND_OR_PROTECTED",
            "Usuario inexistente o protegido.",
          );
        if (status === "inactive")
          await db.execute("DELETE FROM sessions WHERE user_id=?", [id]);
      });
      response.sendStatus(204);
    } catch (error) {
      next(error);
    }
  },
);

usersRouter.use(((error, _req, _res, next) =>
  next(
    error instanceof z.ZodError
      ? new AppError(400, "INVALID_MEMBER", "Revisa los datos del usuario.")
      : error,
  )) as import("express").ErrorRequestHandler);
