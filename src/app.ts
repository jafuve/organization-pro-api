import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import type { Environment } from "./config/env.js";
import { healthRouter } from "./handlers/health.js";
import { createAuthRouter } from "./handlers/auth.js";
import { createPrivateStorage, type PrivateStorage } from "./services/privateStorage.js";
import { createOrganizationRouter } from "./handlers/organization.js";
import { locationsRouter } from "./handlers/locations.js";
import { professionalFieldsRouter } from "./handlers/professionalFields.js";
import { professionalsRouter } from "./handlers/professionals.js";
import { servicesRouter } from "./handlers/services.js";
import { availabilityRouter } from "./handlers/availability.js";
import { createAppointmentInstructionsRouter } from "./handlers/appointmentInstructions.js";
import { appointmentsRouter } from "./handlers/appointments.js";
import { customersRouter } from "./handlers/customers.js";
import { publicBookingRouter } from "./handlers/publicBooking.js";
import { availabilitySlotsRouter } from "./handlers/availabilitySlots.js";
import { usersRouter } from "./handlers/users.js";
import { recordTemplatesRouter } from "./handlers/recordTemplates.js";
import { customerRecordsRouter } from "./handlers/customerRecords.js";
import { accessProfilesRouter } from "./handlers/accessProfiles.js";
import { requireAuthentication } from "./middleware/authentication.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";

export function buildApp(environment: Environment) {
  const app = express();
  let bucket: PrivateStorage | undefined;
  const storage = () => bucket ??= createPrivateStorage(environment);
  const organizationRouter = createOrganizationRouter(storage);
  const appointmentInstructionsRouter = createAppointmentInstructionsRouter(storage);
  const configuredOrigins = new Set([environment.UI_ORIGIN, ...(environment.UI_ORIGINS?.split(",") ?? []).map((origin) => origin.trim()).filter(Boolean)]);
  const isLocalDevelopmentOrigin = (origin: string) => environment.NODE_ENV === "development" && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  app.disable("x-powered-by");
  app.use(cors({
    origin(origin, callback) {
      if (!origin || configuredOrigins.has(origin) || isLocalDevelopmentOrigin(origin)) return callback(null, true);
      return callback(new Error("Origin is not allowed by CORS."));
    },
    credentials: true
  }));
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/v1", healthRouter);
  app.use("/api/v1/public", publicBookingRouter);
  app.use("/api/v1/auth", createAuthRouter(environment));
  // customerRecordsRouter has the specific `/record-templates/available` route.
  // It must be registered before the generic `/record-templates/:id` route.
  app.use("/api/v1", requireAuthentication(environment), organizationRouter, professionalFieldsRouter, locationsRouter, professionalsRouter, servicesRouter, availabilityRouter, availabilitySlotsRouter, customersRouter, appointmentsRouter, appointmentInstructionsRouter, usersRouter, accessProfilesRouter, customerRecordsRouter, recordTemplatesRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
