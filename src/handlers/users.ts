import { Router } from "express";
import { getDatabasePool } from "../db/pool.js";
import { requireRole } from "../middleware/authentication.js";
import * as userRepository from "../repositories/userRepository.js";

export const usersRouter = Router();
usersRouter.get("/users", requireRole("owner", "manager"), async (request, response, next) => {
  try { response.json({ users: await userRepository.listOrganizationUsers(getDatabasePool(), request.authentication!.organizationId) }); } catch (error) { next(error); }
});
