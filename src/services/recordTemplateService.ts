import { randomUUID } from "node:crypto";
import { validateAnswers } from "@jafuve/forms-core";
import type { Pool } from "mysql2/promise";
import { withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import * as recordTemplateRepository from "../repositories/recordTemplateRepository.js";
import type { RecordTemplateSchemaSnapshot } from "../types/records.js";

export type DraftSchemaInput = { sections: Array<{ title: string; position: number; fields: Array<{ key: string; label: string; fieldType: "short_text" | "long_text" | "integer" | "decimal" | "boolean" | "date" | "single_select" | "multi_select"; required: boolean; options: Array<{ id: string; label: string; position: number }>; position: number; helpText: string | null; placeholder: string | null; columnSpan?: 3 | 4 | 6 | 8 | 9 | 12; unit?: string | null; sensitive?: boolean; defaultValue?: string | number | boolean | string[] | null; validation?: import("../types/records.js").RecordFieldValidation | null }> }> };

function notFound(): never { throw new AppError(404, "TEMPLATE_NOT_FOUND", "Record template not found."); }
function archived(): never { throw new AppError(409, "TEMPLATE_ARCHIVED", "Archived record templates cannot be edited or published."); }

function toSnapshot(templateId: string, templateName: string, versionId: string, versionNumber: number, input: DraftSchemaInput): RecordTemplateSchemaSnapshot {
  const snapshot: RecordTemplateSchemaSnapshot = {
    templateId,
    templateName,
    versionId,
    versionNumber,
    sections: input.sections.map((section) => ({
      id: randomUUID(), title: section.title, position: section.position,
      fields: section.fields.map((field) => ({ id: randomUUID(), columnSpan: 12 as const, unit: null, sensitive: false, defaultValue: null, validation: null, ...field }))
    }))
  };
  const defaults = Object.fromEntries(snapshot.sections.flatMap((section) => section.fields.filter((field) => field.defaultValue !== null).map((field) => [field.key, field.defaultValue])));
  const errors = validateAnswers(snapshot, defaults, false);
  if (errors.length) throw new AppError(400, "INVALID_TEMPLATE_DEFAULT", errors[0]!);
  return snapshot;
}

async function audit(database: Parameters<typeof recordTemplateRepository.insertRecordTemplateAuditEvent>[0], organizationId: string, templateId: string, versionId: string | null, actorUserId: string, eventType: Parameters<typeof recordTemplateRepository.insertRecordTemplateAuditEvent>[2]["eventType"], payload: Record<string, unknown>): Promise<void> {
  await recordTemplateRepository.insertRecordTemplateAuditEvent(database, organizationId, { id: randomUUID(), templateId, versionId, actorUserId, eventType, payload });
}

export async function createRecordTemplate(database: Pool, organizationId: string, actorUserId: string, name: string, mode: "single" | "repeatable" = "repeatable", bindings: Array<{ targetType: "customer" | "appointment"; requiredForSave: boolean; minResponses: number; maxResponses: number | null; active: boolean }> = []): Promise<string> {
  const templateId = randomUUID();
  const versionId = randomUUID();
  await withTransaction(database, async (connection) => {
    if (await recordTemplateRepository.recordTemplateNameExists(connection, organizationId, name)) throw new AppError(409, "TEMPLATE_NAME_EXISTS", "A template with this name already exists.");
    await recordTemplateRepository.insertRecordTemplate(connection, organizationId, { id: templateId, name, mode });
    await recordTemplateRepository.replaceRecordTemplateBindings(connection, organizationId, templateId, bindings);
    await recordTemplateRepository.insertRecordTemplateVersion(connection, organizationId, { id: versionId, templateId, versionNumber: 1 });
    await audit(connection, organizationId, templateId, versionId, actorUserId, "created", { name });
  });
  return templateId;
}

export async function setRecordTemplateBindings(database: Pool, organizationId: string, templateId: string, actorUserId: string, bindings: Parameters<typeof recordTemplateRepository.replaceRecordTemplateBindings>[3]): Promise<void> {
  await withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    if (template.status === "archived") return archived();
    await recordTemplateRepository.replaceRecordTemplateBindings(connection, organizationId, templateId, bindings);
    await audit(connection, organizationId, templateId, template.currentVersionId, actorUserId, "metadata_updated", { bindings });
  });
}

export async function saveRecordTemplateDraft(database: Pool, organizationId: string, templateId: string, actorUserId: string, input: DraftSchemaInput, changeKind: "structural" | "cosmetic"): Promise<{ versionId: string; versionNumber: number }> {
  return withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    if (template.status === "archived") return archived();
    let version = await recordTemplateRepository.findDraftRecordTemplateVersion(connection, organizationId, templateId);
    if (changeKind === "cosmetic" && template.currentVersionId) {
      const versions = await recordTemplateRepository.listRecordTemplateVersions(connection, organizationId, templateId);
      version = versions.find((candidate) => candidate.id === template.currentVersionId);
    }
    if (!version) {
      const versionNumber = await recordTemplateRepository.nextRecordTemplateVersionNumber(connection, organizationId, templateId);
      version = { id: randomUUID(), versionNumber, status: "draft", publishedAt: null, publishedByUserId: null, createdAt: "" };
      await recordTemplateRepository.insertRecordTemplateVersion(connection, organizationId, { id: version.id, templateId, versionNumber });
    }
    const snapshot = toSnapshot(templateId, template.name, version.id, version.versionNumber, input);
    await recordTemplateRepository.replaceRecordTemplateSchema(connection, organizationId, version.id, snapshot);
    await audit(connection, organizationId, templateId, version.id, actorUserId, "draft_saved", { changeKind, sectionCount: snapshot.sections.length });
    return { versionId: version.id, versionNumber: version.versionNumber };
  });
}

export async function publishRecordTemplate(database: Pool, organizationId: string, templateId: string, actorUserId: string): Promise<void> {
  await withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    if (template.status === "archived") return archived();
    const draft = await recordTemplateRepository.findDraftRecordTemplateVersion(connection, organizationId, templateId);
    if (!draft) throw new AppError(409, "TEMPLATE_DRAFT_NOT_FOUND", "A draft version is required before publishing.");
    await recordTemplateRepository.publishRecordTemplateVersion(connection, organizationId, templateId, draft.id, actorUserId);
    await audit(connection, organizationId, templateId, draft.id, actorUserId, "published", { versionNumber: draft.versionNumber });
  });
}

export async function archiveRecordTemplate(database: Pool, organizationId: string, templateId: string, actorUserId: string): Promise<void> {
  await withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    await recordTemplateRepository.updateRecordTemplateStatus(connection, organizationId, templateId, "archived");
    await audit(connection, organizationId, templateId, template.currentVersionId, actorUserId, "archived", {});
  });
}

export async function reactivateRecordTemplate(database: Pool, organizationId: string, templateId: string, actorUserId: string): Promise<void> {
  await withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    if (!template.currentVersionId) throw new AppError(409, "TEMPLATE_NOT_PUBLISHED", "A template needs a published version before it can be activated.");
    await recordTemplateRepository.updateRecordTemplateStatus(connection, organizationId, templateId, "active");
    await audit(connection, organizationId, templateId, template.currentVersionId, actorUserId, "reactivated", {});
  });
}

export async function renameRecordTemplate(database: Pool, organizationId: string, templateId: string, actorUserId: string, name: string): Promise<void> {
  await withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    if (template.status === "archived") return archived();
    if (await recordTemplateRepository.recordTemplateNameExists(connection, organizationId, name, templateId)) throw new AppError(409, "TEMPLATE_NAME_EXISTS", "A template with this name already exists.");
    await recordTemplateRepository.updateRecordTemplateName(connection, organizationId, templateId, name);
    await audit(connection, organizationId, templateId, template.currentVersionId, actorUserId, "metadata_updated", { name });
  });
}

export async function setRecordTemplateProfessionals(database: Pool, organizationId: string, templateId: string, actorUserId: string, professionalIds: string[]): Promise<void> {
  await withTransaction(database, async (connection) => {
    const template = await recordTemplateRepository.lockRecordTemplate(connection, organizationId, templateId);
    if (!template) return notFound();
    const uniqueIds = [...new Set(professionalIds)];
    const count = await recordTemplateRepository.countProfessionalsInOrganization(connection, organizationId, uniqueIds);
    if (count !== uniqueIds.length) throw new AppError(400, "INVALID_TEMPLATE_PROFESSIONAL", "Every professional must belong to this organization.");
    await recordTemplateRepository.replaceRecordTemplateProfessionals(connection, organizationId, templateId, uniqueIds);
    await audit(connection, organizationId, templateId, template.currentVersionId, actorUserId, "professionals_updated", { professionalIds: uniqueIds });
  });
}
