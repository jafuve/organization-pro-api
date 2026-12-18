import type { Pool } from "mysql2/promise";
import { withTransaction } from "../db/pool.js";
import * as customerRepository from "../repositories/customerRepository.js";
import * as recordTemplateRepository from "../repositories/recordTemplateRepository.js";
import * as professionalRepository from "../repositories/professionalRepository.js";
import * as organizationRepository from "../repositories/organizationRepository.js";
import type { UserRole } from "../repositories/authRepository.js";
import type { RecordAnswer } from "../types/records.js";
import { AppError } from "../middleware/errors.js";
import {
  createCustomerRecordInTransaction,
  finalizeCustomerRecordInTransaction,
} from "./customerRecordService.js";
import { createAppointmentInTransaction } from "./appointmentService.js";
import { availabilityForOrganization } from "./publicBookingService.js";

type Actor = {
  userId: string;
  role: UserRole;
  professionalId: string | null;
};

type RecordInput = {
  templateId: string;
  answers: Record<string, RecordAnswer>;
  status: "draft" | "finalized";
};

export async function onboardCustomer(
  database: Pool,
  organizationId: string,
  actor: Actor,
  input: {
    customer?: Omit<customerRepository.Customer, "id" | "customerNumber" | "status">;
    customerId?: string;
    additionalRecords: RecordInput[];
    initialRecord?: RecordInput;
    professionalId: string;
  },
) {
  return withTransaction(database, async (connection) => {
    let customer = input.customerId ? await customerRepository.findCustomer(connection, organizationId, input.customerId) : undefined;
    if (!customer && input.customer) customer = await customerRepository.createCustomer(connection, organizationId, { ...input.customer, status: "active" });
    if (!customer) throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
    const professional = await professionalRepository.findProfessional(connection, organizationId, input.professionalId);
    if (!professional?.active) throw new AppError(409, "PROFESSIONAL_INACTIVE", "The selected professional is not available.");
    const serviceId = (await professionalRepository.listServiceIds(connection, organizationId, professional.id))[0];
    const locationId = professional.locationIds[0];
    const organization = await organizationRepository.findOrganization(connection, organizationId);
    if (!serviceId || !locationId || !organization) throw new AppError(409, "NO_APPOINTMENT_AVAILABILITY", "The selected professional has no schedulable service or location.");
    let startsAt: string | undefined;
    for (let offset = 0; offset < 30 && !startsAt; offset += 1) {
      const date = new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
      const availability = await availabilityForOrganization(organization, { date, locationId, serviceId, professionalId: professional.id });
      startsAt = availability.slots[professional.id]?.find((slot) => new Date(slot) >= new Date(Date.now() + 5 * 60_000));
    }
    if (!startsAt) throw new AppError(409, "NO_APPOINTMENT_AVAILABILITY", "No availability was found for the selected professional.");
    const appointmentId = await createAppointmentInTransaction(connection, organizationId, actor.userId, { customerId: customer.id, professionalId: professional.id, locationId, serviceId, startsAt: new Date(startsAt), initialStatus: "confirmed" });
    const records = [
      ...input.additionalRecords.map((record) => ({ ...record, expectedMode: "single" as const })),
      ...(input.initialRecord ? [{ ...input.initialRecord, expectedMode: "repeatable" as const }] : []),
    ];
    for (const record of records) {
      const template = await recordTemplateRepository.findRecordTemplate(connection, organizationId, record.templateId);
      if (!template || template.mode !== record.expectedMode)
        throw new AppError(409, "TEMPLATE_TARGET_NOT_ALLOWED", "Template is not available for this onboarding step.");
      const id = await createCustomerRecordInTransaction(connection, organizationId, actor, {
        customerId: customer.id,
        appointmentId: record.expectedMode === "repeatable" ? appointmentId : null,
        professionalId: professional.id,
        templateId: record.templateId,
        occurredAt: new Date().toISOString(),
        answers: record.answers,
      });
      if (record.status === "finalized")
        await finalizeCustomerRecordInTransaction(connection, organizationId, actor, id);
    }
    return customer;
  });
}
