import type { AuthenticatedUser } from "../repositories/authRepository.js";

declare global {
  namespace Express {
    interface Request {
      authentication?: AuthenticatedUser;
    }
  }
}

export {};
