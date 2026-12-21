import { randomUUID } from "node:crypto";
import { validateAnswers } from "@jafuve/forms-core";
import type { Pool } from "mysql2/promise";
import { withTransaction, type Queryable } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as customerRecordRepository from "../repositories/customerRecordRepository.js";
import * as customerRepository from "../repositories/customerRepository.js";
import * as appointmentRepository from "../repositories/appointmentRepository.js";
import * as recordTemplateRepository from "../repositories/recordTemplateRepository.js";
import * as accessProfiles from "../repositories/accessProfileRepository.js";
import type {
  RecordAnswer,
  RecordTemplateSchemaSnapshot,
} from "../types/records.js";
import type { UserRole } from "../repositories/authRepository.js";
import { decryptRecordAnswer, encryptRecordAnswer } from "./recordAnswerCipher.js";

type Actor = {
  userId: string;
  role: UserRole;
  professionalId: string | null;
};
function fail(status: number, code: string, message: string): never {
  throw new AppError(status, code, message);
}
async function assertAppointmentRecordMutable(database: Queryable, organizationId: string, appointmentId: string | null): Promise<void> {
  if (!appointmentId) return;
  const appointment = await appointmentRepository.findAppointment(database, organizationId, appointmentId);
  if (!appointment) fail(404, "APPOINTMENT_NOT_FOUND", "Appointment not found.");
  if (["completed", "no_show", "cancelled"].includes(appointment.status))
    fail(409, "APPOINTMENT_CLOSED", "Las fichas vinculadas a una cita cerrada no se pueden modificar.");
}
function validate(
  snapshot: RecordTemplateSchemaSnapshot,
  answers: Record<string, RecordAnswer>,
  complete: boolean,
) {
  const errors = validateAnswers(snapshot, answers, complete);
  if (errors.length) fail(400, "INVALID_RECORD_ANSWERS", errors[0]!);
}

export function encryptedAnswers(
  snapshot: RecordTemplateSchemaSnapshot,
  answers: Record<string, RecordAnswer>,
): Record<string, RecordAnswer> {
  const sensitive = new Set(snapshot.sections.flatMap((section) => section.fields.filter((field) => field.sensitive).map((field) => field.key)));
  return Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, sensitive.has(key) && value !== null ? encryptRecordAnswer(value) : value]));
}

export function decryptedAnswers(
  snapshot: RecordTemplateSchemaSnapshot,
  answers: Record<string, RecordAnswer>,
): Record<string, RecordAnswer> {
  const sensitive = new Set(snapshot.sections.flatMap((section) => section.fields.filter((field) => field.sensitive).map((field) => field.key)));
  return Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, sensitive.has(key) ? decryptRecordAnswer(value) : value]));
}

export function redactSensitiveAnswers(
  snapshot: RecordTemplateSchemaSnapshot,
  answers: Record<string, RecordAnswer>,
): Record<string, RecordAnswer> {
  const sensitive = new Set(snapshot.sections.flatMap((section) => section.fields.filter((field) => field.sensitive).map((field) => field.key)));
  return Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, sensitive.has(key) && value !== null && value !== undefined ? "••••••" : value]));
}

function preserveUnchangedSensitiveAnswers(
  snapshot: RecordTemplateSchemaSnapshot,
  previous: Record<string, RecordAnswer>,
  next: Record<string, RecordAnswer>,
): Record<string, RecordAnswer> {
  const previousValues = decryptedAnswers(snapshot, previous);
  const sensitive = new Set(snapshot.sections.flatMap((section) => section.fields.filter((field) => field.sensitive).map((field) => field.key)));
  return Object.fromEntries(Object.entries(next).map(([key, value]) => [key, sensitive.has(key) && (value === "" || value === "••••••") ? previousValues[key] ?? null : value]));
}
export async function assertProfessionalTemplateAccess(
  database: Parameters<typeof customerRecordRepository.findCustomerRecord>[0],
  organizationId: string,
  professionalId: string,
  templateId: string,
) {
  const template = await recordTemplateRepository.findRecordTemplate(
    database,
    organizationId,
    templateId,
  );
  if (!template?.allowedProfessionalIds.includes(professionalId))
    fail(
      403,
      "RECORD_PERMISSION_DENIED",
      "Template is not authorized for this professional.",
    );
}
export async function assertRecordAccess(
  database: Parameters<typeof customerRecordRepository.findCustomerRecord>[0],
  organizationId: string,
  actor: Actor,
  templateId: string,
) {
  await assertTemplatePermission(database, organizationId, actor, templateId, "canView");
}
export async function assertTemplatePermission(database: Parameters<typeof customerRecordRepository.findCustomerRecord>[0], organizationId: string, actor: Actor, templateId: string, capability: "canView" | "canCreate" | "canEdit") {
  if (actor.role === "owner" || actor.role === "manager") return;
  const rules = await accessProfiles.listTemplateAccess(database, organizationId, templateId);
  if (!rules.length) return;
  const profileIds = actor.role === "professional"
    ? actor.professionalId
      ? await accessProfiles.listProfessionalAccessProfileIds(database, organizationId, actor.professionalId)
      : fail(403, "RECORD_PERMISSION_DENIED", "Professional profile is required.")
    : await accessProfiles.listUserAccessProfileIds(database, organizationId, actor.userId);
  if (!rules.some((rule) => profileIds.includes(rule.profileId) && rule[capability])) fail(403, "RECORD_PERMISSION_DENIED", "This template is not available for your team profile.");
}
export async function createCustomerRecordInTransaction(
  database: Queryable,
  organizationId: string,
  actor: Actor,
  input: {
    customerId: string;
    appointmentId: string | null;
    professionalId?: string;
    templateId: string;
    occurredAt: string;
    answers: Record<string, RecordAnswer>;
  },
): Promise<string> {
    if (
      !(await customerRepository.findCustomer(
        database,
        organizationId,
        input.customerId,
      ))
    )
      fail(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
    let professionalId = input.professionalId ?? actor.professionalId;
    if (input.appointmentId) {
      const appointment = await appointmentRepository.findAppointment(
        database,
        organizationId,
        input.appointmentId,
      );
      if (!appointment || appointment.customerId !== input.customerId)
        fail(
          400,
          "INVALID_APPOINTMENT_RECORD",
          "Appointment must belong to this customer.",
        );
      if (professionalId && professionalId !== appointment.professionalId)
        fail(
          400,
          "INVALID_APPOINTMENT_RECORD",
          "Record professional must match the appointment.",
        );
      professionalId = appointment.professionalId;
      await assertAppointmentRecordMutable(database, organizationId, input.appointmentId);
    }
    if (
      actor.role === "professional" &&
      (!actor.professionalId || professionalId !== actor.professionalId)
    )
      fail(
        403,
        "RECORD_PERMISSION_DENIED",
        "Professionals can only create their own records.",
      );
    if (!professionalId)
      fail(403, "RECORD_PERMISSION_DENIED", "A professional is required.");
    const template = await recordTemplateRepository.findRecordTemplate(
      database,
      organizationId,
      input.templateId,
    );
    if (!template)
      fail(404, "TEMPLATE_NOT_FOUND", "Record template not found.");
    if (template.status === "archived")
      fail(
        409,
        "TEMPLATE_ARCHIVED",
        "Archived templates cannot create records.",
      );
    if (!template.currentVersionId)
      fail(409, "TEMPLATE_NOT_PUBLISHED", "Template must be published.");
    const target = input.appointmentId ? "appointment" : "customer";
    if (
      template.bindings.length &&
      !template.bindings.some(
        (binding) => binding.active && binding.targetType === target,
      )
    )
      fail(
        409,
        "TEMPLATE_TARGET_NOT_ALLOWED",
        "This template is not available for the selected destination.",
      );
    const binding = template.bindings.find(
      (candidate) => candidate.active && candidate.targetType === target,
    );
    const maxResponses = binding?.maxResponses;
    // A single template always keeps one current response; older revisions are
    // history, not additional responses against a binding limit.
    if (template.mode === "repeatable" && maxResponses !== undefined && maxResponses !== null) {
      const responseCount = await customerRecordRepository.countRecordsForBinding(
        database,
        organizationId,
        input.customerId,
        input.templateId,
        input.appointmentId,
      );
      if (responseCount >= maxResponses)
        fail(
          409,
          "TEMPLATE_RESPONSE_LIMIT_REACHED",
          "The maximum number of responses for this template has been reached.",
        );
    }
    if (template.mode === "single" && input.appointmentId)
      fail(
        409,
        "TEMPLATE_TARGET_NOT_ALLOWED",
        "Single templates cannot be attached to appointments.",
      );
    await assertTemplatePermission(database, organizationId, actor, input.templateId, "canCreate");
    const snapshot = await recordTemplateRepository.findRecordTemplateSchema(
      database,
      organizationId,
      input.templateId,
      template.currentVersionId,
    );
    if (!snapshot)
      fail(404, "TEMPLATE_NOT_FOUND", "Template schema not found.");
    validate(snapshot, input.answers, false);
    const current = template.mode === "single"
      ? await customerRecordRepository.findCurrentProfileRecord(database, organizationId, input.customerId, input.templateId)
      : undefined;
    if (template.mode === "single")
      await customerRecordRepository.clearCurrentProfileRecordsForTemplate(
        database,
        organizationId,
        input.customerId,
        input.templateId,
      );
    const id = randomUUID();
    await customerRecordRepository.insertCustomerRecord(
      database,
      organizationId,
      {
        id,
        customerId: input.customerId,
        appointmentId: input.appointmentId,
        templateId: input.templateId,
        templateVersionId: snapshot.versionId,
        professionalId,
        createdByUserId: actor.userId,
        occurredAt: input.occurredAt,
        answers: encryptedAnswers(snapshot, input.answers),
        schemaSnapshot: snapshot,
        parentRecordId: current?.id ?? null,
        isCurrent: template.mode === "single",
      },
    );
    await customerRecordRepository.insertCustomerRecordAuditEvent(
      database,
      organizationId,
      {
        id: randomUUID(),
        recordId: id,
        actorUserId: actor.userId,
        eventType: "created",
        payload: { parentRecordId: current?.id ?? null },
      },
    );
    return id;
}

export async function createCustomerRecord(
  database: Pool,
  organizationId: string,
  actor: Actor,
  input: {
    customerId: string;
    appointmentId: string | null;
    professionalId?: string;
    templateId: string;
    occurredAt: string;
    answers: Record<string, RecordAnswer>;
  },
): Promise<string> {
  return withTransaction(database, (connection) =>
    createCustomerRecordInTransaction(connection, organizationId, actor, input),
  );
}
export async function saveCustomerRecord(
  database: Pool,
  organizationId: string,
  actor: Actor,
  id: string,
  answers: Record<string, RecordAnswer>,
  occurredAt: string,
) {
  return withTransaction(database, async (connection) => {
    const record = await customerRecordRepository.findCustomerRecord(
      connection,
      organizationId,
      id,
    );
    if (!record) fail(404, "RECORD_NOT_FOUND", "Record not found.");
    if (record.status !== "draft")
      fail(409, "RECORD_FINALIZED", "Finalized records cannot be edited.");
    await assertAppointmentRecordMutable(connection, organizationId, record.appointmentId);
    await assertTemplatePermission(
      connection,
      organizationId,
      actor,
      record.templateId,
      "canEdit",
    );
    const nextAnswers = preserveUnchangedSensitiveAnswers(record.schemaSnapshot, record.answers, answers);
    validate(record.schemaSnapshot, nextAnswers, false);
    await customerRecordRepository.updateCustomerRecordDraft(
      connection,
      organizationId,
      id,
      encryptedAnswers(record.schemaSnapshot, nextAnswers),
      occurredAt,
    );
    await customerRecordRepository.insertCustomerRecordAuditEvent(
      connection,
      organizationId,
      {
        id: randomUUID(),
        recordId: id,
        actorUserId: actor.userId,
        eventType: "draft_saved",
        payload: {},
      },
    );
  });
}
export async function finalizeCustomerRecordInTransaction(
  database: Queryable,
  organizationId: string,
  actor: Actor,
  id: string,
) {
    const record = await customerRecordRepository.findCustomerRecord(
      database,
      organizationId,
      id,
    );
    if (!record) fail(404, "RECORD_NOT_FOUND", "Record not found.");
    if (record.status !== "draft")
      fail(409, "RECORD_FINALIZED", "Record is already finalized.");
    await assertAppointmentRecordMutable(database, organizationId, record.appointmentId);
    await assertTemplatePermission(
      database,
      organizationId,
      actor,
      record.templateId,
      "canEdit",
    );
    validate(record.schemaSnapshot, decryptedAnswers(record.schemaSnapshot, record.answers), true);
    await customerRecordRepository.finalizeCustomerRecord(
      database,
      organizationId,
      id,
    );
    await customerRecordRepository.insertCustomerRecordAuditEvent(
      database,
      organizationId,
      {
        id: randomUUID(),
        recordId: id,
        actorUserId: actor.userId,
        eventType: "finalized",
        payload: {},
      },
    );
}

export async function finalizeCustomerRecord(
  database: Pool,
  organizationId: string,
  actor: Actor,
  id: string,
) {
  return withTransaction(database, (connection) =>
    finalizeCustomerRecordInTransaction(connection, organizationId, actor, id),
  );
}
export async function createCorrection(
  database: Pool,
  organizationId: string,
  actor: Actor,
  id: string,
): Promise<string> {
  if (actor.role !== "owner" && actor.role !== "manager")
    fail(
      403,
      "RECORD_PERMISSION_DENIED",
      "Only owners and managers can create corrections.",
    );
  return withTransaction(database, async (connection) => {
    const original = await customerRecordRepository.findCustomerRecord(
      connection,
      organizationId,
      id,
    );
    if (!original) fail(404, "RECORD_NOT_FOUND", "Record not found.");
    if (original.status !== "finalized")
      fail(409, "RECORD_FINALIZED", "Only finalized records can be corrected.");
    await assertAppointmentRecordMutable(connection, organizationId, original.appointmentId);
    if (original.isCurrent) await customerRecordRepository.clearCurrentProfileRecord(connection, organizationId, original.id);
    const correctionId = randomUUID();
    await customerRecordRepository.insertCustomerRecord(
      connection,
      organizationId,
      {
        ...original,
        id: correctionId,
        createdByUserId: actor.userId,
        status: "draft",
        finalizedAt: null,
        parentRecordId: original.id,
        isCurrent: original.isCurrent,
      },
    );
    await customerRecordRepository.insertCustomerRecordAuditEvent(
      connection,
      organizationId,
      {
        id: randomUUID(),
        recordId: correctionId,
        actorUserId: actor.userId,
        eventType: "correction_created",
        payload: { parentRecordId: original.id },
      },
    );
    return correctionId;
  });
}
