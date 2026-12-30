import { Router } from "express";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import {
  requireAuthentication,
  sessionToken,
} from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import {
  changePassword,
  login,
  logout,
  register,
  selectBusiness,
} from "../services/authService.js";

import { getDatabasePool } from "../db/pool.js";
import { memberships } from "../repositories/authRepository.js";
import { issueLinkCode } from "../services/accountService.js";

const name = z.string().trim().min(1).max(160);
const credentialsSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
});
const securePasswordSchema = z
  .string()
  .min(12)
  .max(256)
  .regex(/[a-z]/, "Password must include a lowercase letter.")
  .regex(/[A-Z]/, "Password must include an uppercase letter.")
  .regex(/\d/, "Password must include a number.")
  .regex(/[^A-Za-z0-9]/, "Password must include a symbol.");

const cookieOptions = (environment: Environment, expires: Date) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: environment.NODE_ENV === "production",
  expires,
  path: "/",
});

export function createAuthRouter(environment: Environment): Router {
  const router = Router({ strict: true, caseSensitive: true });
  const session = requireAuthentication(environment, "session");
  const account = requireAuthentication(environment, "account");
  router.post(["/login", "/register"], async (request, response, next) => {
    try {
      const credentials = credentialsSchema.parse(request.body);
      const result =
        request.path === "/register"
          ? await register(
              environment,
              credentialsSchema
                .extend({
                  name,
                  fullName: name,
                  password: securePasswordSchema,
                })
                .parse(request.body),
            )
          : await login(environment, credentials.email, credentials.password);
      response.cookie(
        environment.SESSION_COOKIE_NAME,
        result.token,
        cookieOptions(environment, result.expiresAt),
      );
      response.json({ user: result.user });
    } catch (error) {
      next(error);
    }
  });
  router.get("/businesses", account, async (req, res, next) => {
    try {
      res.json({
        businesses: await memberships(
          getDatabasePool(),
          req.authentication!.userId,
        ),
      });
    } catch (error) {
      next(error);
    }
  });
  router.post(["/businesses", "/select"], account, async (req, res, next) => {
    try {
      const input =
        req.path === "/select"
          ? z.object({ organizationId: z.string().uuid() }).parse(req.body)
          : z.object({ name, fullName: name }).parse(req.body);
      res.json({
        user: await selectBusiness(
          sessionToken(req, environment.SESSION_COOKIE_NAME)!,
          req.authentication!.userId,
          input,
        ),
      });
    } catch (error) {
      next(error);
    }
  });
  router.post("/link-code", account, async (req, res, next) => {
    try {
      res.json({
        code: await issueLinkCode(
          getDatabasePool(),
          req.authentication!.userId,
        ),
      });
    } catch (error) {
      next(error);
    }
  });
  router.post("/logout", session, async (request, response, next) => {
    try {
      const token = sessionToken(request, environment.SESSION_COOKIE_NAME);
      if (token) await logout(token);
      response.clearCookie(environment.SESSION_COOKIE_NAME, { path: "/" });
      response.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });
  router.post("/change-password", session, async (request, response, next) => {
    try {
      const password = z
        .object({ password: securePasswordSchema })
        .parse(request.body).password;
      await changePassword(
        request.authentication!.userId,
        password,
        sessionToken(request, environment.SESSION_COOKIE_NAME)!,
      );
      response.sendStatus(204);
    } catch (error) {
      next(
        error instanceof z.ZodError
          ? new AppError(400, "VALIDATION_ERROR", "Invalid password.")
          : error,
      );
    }
  });
  router.get("/me", session, (request, response) =>
    response.json({ user: request.authentication }),
  );
  router.use(((error, _req, _res, next) =>
    next(
      error instanceof z.ZodError
        ? new AppError(400, "VALIDATION_ERROR", "Revisa los datos ingresados.")
        : error,
    )) as import("express").ErrorRequestHandler);
  return router;
}
