import type { RequestHandler } from "express";
import type { Environment } from "../config/env.js";
import { AppError } from "./errors.js";
import { authenticate } from "../services/authService.js";
import type { UserRole } from "../repositories/authRepository.js";

export function sessionToken(
  request: Parameters<RequestHandler>[0],
  cookieName: string,
): string | undefined {
  const bearer = request.header("authorization");
  if (bearer?.startsWith("Bearer ")) return bearer.slice("Bearer ".length);
  return request.cookies?.[cookieName] as string | undefined;
}

export function requireAuthentication(
  environment: Environment,
  scope: "business" | "account" | "session" = "business",
): RequestHandler {
  return async (request, _response, next) => {
    try {
      const token = sessionToken(request, environment.SESSION_COOKIE_NAME);
      if (!token)
        throw new AppError(
          401,
          "UNAUTHENTICATED",
          "Authentication is required.",
        );
      const user = await authenticate(token);
      if (!user)
        throw new AppError(
          401,
          "UNAUTHENTICATED",
          "Your session is invalid or expired.",
        );
      const expected = request.header("X-Membership-Id");
      if (expected && expected !== user.userId)
        throw new AppError(
          409,
          "SESSION_CHANGED",
          "Cambiaste de negocio en otra pestaña. Recarga la página.",
        );
      if (scope !== "session" && user.mustChangePassword)
        throw new AppError(
          403,
          "PASSWORD_REQUIRED",
          "Cambia la contraseña temporal.",
        );
      if (scope === "business" && user.selectionRequired)
        throw new AppError(403, "SELECTION_REQUIRED", "Selecciona un negocio.");
      request.authentication = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (request, _response, next) => {
    if (
      !request.authentication ||
      !roles.includes(request.authentication.role)
    ) {
      next(
        new AppError(
          403,
          "FORBIDDEN",
          "You do not have permission to perform this action.",
        ),
      );
      return;
    }
    next();
  };
}
