import { Router } from "express";
import { getDatabasePool } from "../db/pool.js";

export const healthRouter = Router();

healthRouter.get("/health", async (_request, response, next) => {
  try {
    await getDatabasePool().query("SELECT 1");
    response.json({ status: "ok", service: "kronely-api" });
  } catch (error) {
    next(error);
  }
});
