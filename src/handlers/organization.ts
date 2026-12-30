import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import * as organizationRepository from "../repositories/organizationRepository.js";
import { requireRole } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";

import multer from "multer";
import type { PrivateStorage } from "../services/privateStorage.js";
import {
  logoVersion,
  readLogo,
  replaceLogo,
} from "../services/organizationLogo.js";

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    brandName: z.string().trim().min(1).max(160).nullable().optional(),
    address: z.string().trim().min(1).max(255).nullable().optional(),
    phone: z.string().trim().min(1).max(40).nullable().optional(),
    publicBookingEnabled: z.boolean().optional(),
    bookingPolicies: z
      .object({
        cancellationHours: z
          .number()
          .int()
          .min(0)
          .max(24 * 365),
        rescheduleHours: z
          .number()
          .int()
          .min(0)
          .max(24 * 365),
      })
      .optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0);

export function createOrganizationRouter(storage: () => PrivateStorage) {
  const organizationRouter = Router();
  organizationRouter.get("/organization", async (request, response, next) => {
    try {
      const organization = await organizationRepository.findOrganization(
        getDatabasePool(),
        request.authentication!.organizationId,
      );
      if (!organization)
        throw new AppError(
          404,
          "ORGANIZATION_NOT_FOUND",
          "Organization not found.",
        );
      response.json({
        organization: {
          ...organization,
          logoVersion: logoVersion(organization.logoVersion),
        },
      });
    } catch (error) {
      next(error);
    }
  });
  organizationRouter.patch(
    "/organization",
    requireRole("owner"),
    async (request, response, next) => {
      try {
        const input = updateSchema.parse(request.body);
        await organizationRepository.updateOrganization(
          getDatabasePool(),
          request.authentication!.organizationId,
          input,
        );
        response.sendStatus(204);
      } catch (error) {
        next(error);
      }
    },
  );
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, fieldSize: 8192 },
  });

  organizationRouter.get("/organization/logo", async (req, res, next) => {
    try {
      const id = req.authentication!.organizationId;
      const current = await organizationRepository.findOrganization(
        getDatabasePool(),
        id,
      );
      if (
        !current?.logoVersion ||
        (req.query.v && req.query.v !== logoVersion(current.logoVersion))
      )
        throw new AppError(404, "LOGO_NOT_FOUND", "No se encontró el logo.");
      const bytes = await readLogo(storage, id, current.logoVersion);
      res
        .set({
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        })
        .type("png")
        .send(bytes);
    } catch (error) {
      next(error);
    }
  });

  organizationRouter.post(
    "/organization/logo",
    requireRole("owner"),
    (req, _res, next) => {
      // Multipart forms can be submitted across origins. Require the app's CORS-preflighted header.
      if (!req.header("X-Membership-Id"))
        return next(
          new AppError(
            403,
            "MEMBERSHIP_REQUIRED",
            "Falta identificar la sesión activa.",
          ),
        );
      next();
    },
    upload.single("logo"),
    async (req, res, next) => {
      try {
        if (!req.file)
          throw new AppError(400, "LOGO_REQUIRED", "Seleccioná un logo.");
        let settings;
        if (req.body.settings !== undefined) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(req.body.settings);
          } catch {
            throw new AppError(
              400,
              "INVALID_SETTINGS",
              "Revisá los datos de la empresa.",
            );
          }
          settings = updateSchema.parse(parsed);
        }
        const version = await replaceLogo(
          storage,
          req.authentication!.organizationId,
          req.file.buffer,
          settings,
        );
        res.status(201).json({ logoVersion: version });
      } catch (error) {
        next(error);
      }
    },
  );
  organizationRouter.delete(
    "/organization/logo",
    requireRole("owner"),
    async (req, res, next) => {
      try {
        const settings =
          req.body?.settings === undefined
            ? undefined
            : updateSchema.parse(req.body.settings);
        await replaceLogo(
          storage,
          req.authentication!.organizationId,
          null,
          settings,
        );
        res.sendStatus(204);
      } catch (error) {
        next(error);
      }
    },
  );
  organizationRouter.use(((error, _req, _res, next) => {
    if (error instanceof multer.MulterError)
      return next(
        new AppError(
          400,
          "INVALID_UPLOAD",
          "Seleccioná un único logo de hasta 5 MB.",
        ),
      );
    if (error instanceof z.ZodError)
      return next(
        new AppError(
          400,
          "VALIDATION_ERROR",
          "Revisá los datos de la empresa.",
        ),
      );
    next(error);
  }) as import("express").ErrorRequestHandler);
  return organizationRouter;
}
