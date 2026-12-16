import { Router } from "express";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import { requireAuthentication } from "../middleware/authentication.js";
import { AppError } from "../middleware/errors.js";
import { changePassword, login, logout } from "../services/authService.js";

const credentialsSchema = z.object({
  organizationSlug: z.string().trim().min(3).max(80).regex(/^[a-z0-9-]+$/),
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256)
});
const securePasswordSchema = z.string().min(12).max(256).regex(/[a-z]/, "Password must include a lowercase letter.").regex(/[A-Z]/, "Password must include an uppercase letter.").regex(/\d/, "Password must include a number.").regex(/[^A-Za-z0-9]/, "Password must include a symbol.");

const cookieOptions = (environment: Environment, expires: Date) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: environment.NODE_ENV === "production",
  expires,
  path: "/"
});

export function createAuthRouter(environment: Environment): Router {
  const router = Router();
  router.post("/login", async (request, response, next) => {
    try {
      const input = credentialsSchema.parse(request.body);
      const result = await login(environment, input.organizationSlug, input.email, input.password);
      response.cookie(environment.SESSION_COOKIE_NAME, result.token, cookieOptions(environment, result.expiresAt));
      response.status(200).json({ user: result.user });
    } catch (error) {
      next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid login data.") : error);
    }
  });
  router.post("/logout", requireAuthentication(environment), async (request, response, next) => {
    try {
      const token = request.cookies?.[environment.SESSION_COOKIE_NAME] as string | undefined;
      if (token) await logout(token);
      response.clearCookie(environment.SESSION_COOKIE_NAME, { path: "/" });
      response.sendStatus(204);
    } catch (error) { next(error); }
  });
  router.post("/change-password", requireAuthentication(environment), async (request, response, next) => {
    try {
      const password = z.object({ password: securePasswordSchema }).parse(request.body).password;
      await changePassword(request.authentication!.userId, password);
      response.sendStatus(204);
    } catch (error) { next(error instanceof z.ZodError ? new AppError(400, "VALIDATION_ERROR", "Invalid password.") : error); }
  });
  router.get("/me", requireAuthentication(environment), (request, response) => response.json({ user: request.authentication }));
  return router;
}
