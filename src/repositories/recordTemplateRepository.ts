import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type {
  RecordTemplate,
  RecordTemplateField,
  RecordTemplateSchemaSnapshot,
  RecordTemplateSection,
  RecordTemplateStatus,
  RecordTemplateVersion,
  RecordTemplateAuditEventType,
  RecordTemplateVersionStatus
} from "../types/records.js";
import type { Queryable } from "../db/pool.js";

type TemplateRow = RowDataPacket & Omit<RecordTemplate, "allowedProfessionalIds" | "bindings">;
type SectionRow = RowDataPacket & Omit<RecordTemplateSection, "fields">;
type FieldRow = RowDataPacket & Omit<RecordTemplateField, "options" | "sensitive" | "defaultValue" | "validation"> & { optionsJson: string | RecordTemplateField["options"]; sensitiveFlag: boolean | number; defaultValueJson: string | RecordTemplateField["defaultValue"] | null; validationJson: string | RecordTemplateField["validation"] | null };

export type NewRecordTemplate = { id: string; name: string; status?: RecordTemplateStatus };
export type NewRecordTemplateVersion = { id: string; templateId: string; versionNumber: number; status?: RecordTemplateVersionStatus; publishedAt?: string | null; publishedByUserId?: string | null };
export type NewRecordTemplateSection = Omit<RecordTemplateSection, "fields"> & { versionId: string };
export type NewRecordTemplateField = Omit<RecordTemplateField, "columnSpan" | "unit" | "sensitive" | "defaultValue" | "validation"> & { sectionId: string; versionId: string; columnSpan?: RecordTemplateField["columnSpan"]; unit?: string | null; sensitive?: boolean; defaultValue?: RecordTemplateField["defaultValue"]; validation?: RecordTemplateField["validation"] };
export type TemplateSchemaInput = { sections: Array<{ title: string; position: number; fields: Array<Omit<RecordTemplateField, "id">> }> };
type VersionRow = RowDataPacket & RecordTemplateVersion;

function parseOptions(value: FieldRow["optionsJson"]): RecordTemplateField["options"] {
  if (Array.isArray(value)) return value;
  return JSON.parse(value) as RecordTemplateField["options"];
}
function parseJson<T>(value: string | T | null): T | null { return value === null ? null : typeof value === "string" ? JSON.parse(value) as T : value; }

export async function listRecordTemplates(database: Queryable, organizationId: string): Promise<RecordTemplate[]> {
  const [templates] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.mode, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? ORDER BY t.name`, [organizationId]
  );
  if (templates.length === 0) return [];
  const [permissions] = await database.execute<(RowDataPacket & { templateId: string; professionalId: string })[]>(
    `SELECT template_id AS templateId, professional_id AS professionalId
       FROM record_template_professionals WHERE organization_id = ?`, [organizationId]
  );
  const allowedByTemplate = new Map<string, string[]>();
  for (const permission of permissions) {
    const professionals = allowedByTemplate.get(permission.templateId) ?? [];
    professionals.push(permission.professionalId);
    allowedByTemplate.set(permission.templateId, professionals);
  }
  const bindings = await listTemplateBindings(database, organizationId);
  return templates.map((template) => ({ ...template, allowedProfessionalIds: allowedByTemplate.get(template.id) ?? [], bindings: bindings.get(template.id) ?? [] }));
}

async function listTemplateBindings(database: Queryable, organizationId: string, templateId?: string) {
  const [rows] = await database.execute<(RowDataPacket & { templateId: string; targetType: "customer" | "appointment"; requiredForSave: boolean; minResponses: number; maxResponses: number | null; active: boolean })[]>(
    `SELECT template_id AS templateId, target_type AS targetType, required_for_save AS requiredForSave, min_responses AS minResponses, max_responses AS maxResponses, active
       FROM record_template_bindings WHERE organization_id = ? AND (? IS NULL OR template_id = ?)`, [organizationId, templateId ?? null, templateId ?? null]
  );
  const result = new Map<string, RecordTemplate["bindings"]>();
  for (const row of rows) result.set(row.templateId, [...(result.get(row.templateId) ?? []), { ...row, requiredForSave: Boolean(row.requiredForSave), active: Boolean(row.active) }]);
  return result;
}

export async function listRequiredBindingsForTarget(
  database: Queryable,
  organizationId: string,
  targetType: "customer" | "appointment",
): Promise<Array<{ templateId: string; minResponses: number }>> {
  const [rows] = await database.execute<(RowDataPacket & { templateId: string; minResponses: number })[]>(
    `SELECT b.template_id AS templateId, b.min_responses AS minResponses
       FROM record_template_bindings b
       JOIN record_templates t ON t.id = b.template_id AND t.organization_id = b.organization_id
      WHERE b.organization_id = ? AND b.target_type = ? AND b.active = TRUE
        AND b.required_for_save = TRUE AND t.status = 'active'`,
    [organizationId, targetType],
  );
  return rows;
}

export async function recordTemplateNameExists(database: Queryable, organizationId: string, name: string, exceptId?: string): Promise<boolean> {
  const [rows] = await database.execute<RowDataPacket[]>(
    `SELECT id FROM record_templates
      WHERE organization_id = ? AND name = ? AND (? IS NULL OR id <> ?) LIMIT 1`,
    [organizationId, name, exceptId ?? null, exceptId ?? null]
  );
  return rows.length > 0;
}

export async function listActiveRecordTemplatesForProfessional(database: Queryable, organizationId: string, professionalId: string): Promise<RecordTemplate[]> {
  void professionalId;
  const [templates] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.mode, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? AND t.status = 'active' ORDER BY t.name`,
    [organizationId]
  );
  if (templates.length === 0) return [];
  const bindings = await listTemplateBindings(database, organizationId);
  return templates.map((template) => ({ ...template, allowedProfessionalIds: [], bindings: bindings.get(template.id) ?? [] }));
}

export async function findRecordTemplate(database: Queryable, organizationId: string, id: string): Promise<RecordTemplate | undefined> {
  const templates = await listRecordTemplatesById(database, organizationId, id);
  return templates[0];
}

async function listRecordTemplatesById(database: Queryable, organizationId: string, id: string): Promise<RecordTemplate[]> {
  const [templates] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.mode, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? AND t.id = ?`, [organizationId, id]
  );
  if (templates.length === 0) return [];
  const [permissions] = await database.execute<(RowDataPacket & { professionalId: string })[]>(
    `SELECT professional_id AS professionalId FROM record_template_professionals
      WHERE organization_id = ? AND template_id = ?`, [organizationId, id]
  );
  const bindings = await listTemplateBindings(database, organizationId, id);
  return templates.map((template) => ({ ...template, allowedProfessionalIds: permissions.map((permission) => permission.professionalId), bindings: bindings.get(template.id) ?? [] }));
}

export async function findRecordTemplateSchema(database: Queryable, organizationId: string, templateId: string, versionId: string): Promise<RecordTemplateSchemaSnapshot | undefined> {
  const [versions] = await database.execute<(RowDataPacket & { templateId: string; templateName: string; versionId: string; versionNumber: number })[]>(
    `SELECT t.id AS templateId, t.name AS templateName, v.id AS versionId, v.version_number AS versionNumber
       FROM record_templates t JOIN record_template_versions v ON v.template_id = t.id
      WHERE t.organization_id = ? AND t.id = ? AND v.id = ? AND v.organization_id = ?`,
    [organizationId, templateId, versionId, organizationId]
  );
  const version = versions[0];
  if (!version) return undefined;
  const [sections] = await database.execute<SectionRow[]>(
    `SELECT id, title, position FROM record_template_sections
      WHERE organization_id = ? AND version_id = ? ORDER BY position`, [organizationId, versionId]
  );
  const [fields] = await database.execute<FieldRow[]>(
    `SELECT f.id, f.section_id AS sectionId, f.\`key\`, f.label, f.field_type AS fieldType, f.required,
            f.options_json AS optionsJson, f.position, f.help_text AS helpText, f.placeholder,
            f.column_span AS columnSpan, f.unit, f.\`sensitive\` AS sensitiveFlag, f.default_value_json AS defaultValueJson, f.validation_json AS validationJson
       FROM record_template_fields f JOIN record_template_sections s ON s.id = f.section_id
      WHERE f.organization_id = ? AND f.version_id = ? AND s.organization_id = ? AND s.version_id = ? ORDER BY f.position`,
    [organizationId, versionId, organizationId, versionId]
  );
  const fieldsBySection = new Map<string, RecordTemplateField[]>();
  for (const field of fields) {
    const sectionFields = fieldsBySection.get(field.sectionId) ?? [];
    // mysql2 returns TINYINT booleans as 0/1. The editor later sends this
    // snapshot back to the API, whose validation contract requires booleans.
    sectionFields.push({ ...field, required: Boolean(field.required), sensitive: Boolean(field.sensitiveFlag), options: parseOptions(field.optionsJson), defaultValue: parseJson<RecordTemplateField["defaultValue"]>(field.defaultValueJson), validation: parseJson<RecordTemplateField["validation"]>(field.validationJson) });
    fieldsBySection.set(field.sectionId, sectionFields);
  }
  return { ...version, sections: sections.map((section) => ({ ...section, fields: fieldsBySection.get(section.id) ?? [] })) };
}

export async function insertRecordTemplate(database: Queryable, organizationId: string, input: NewRecordTemplate & { mode?: RecordTemplate["mode"] }): Promise<void> {
  await database.execute("INSERT INTO record_templates (id, organization_id, name, mode, status) VALUES (?, ?, ?, ?, ?)", [input.id, organizationId, input.name, input.mode ?? "repeatable", input.status ?? "draft"]);
}

export async function replaceRecordTemplateBindings(database: Queryable, organizationId: string, templateId: string, bindings: RecordTemplate["bindings"]): Promise<void> {
  await database.execute("DELETE FROM record_template_bindings WHERE organization_id = ? AND template_id = ?", [organizationId, templateId]);
  for (const binding of bindings) await database.execute("INSERT INTO record_template_bindings (id, organization_id, template_id, target_type, required_for_save, min_responses, max_responses, active) VALUES (UUID(), ?, ?, ?, ?, ?, ?, ?)", [organizationId, templateId, binding.targetType, binding.requiredForSave, binding.minResponses, binding.maxResponses, binding.active]);
}

export async function insertRecordTemplateVersion(database: Queryable, organizationId: string, input: NewRecordTemplateVersion): Promise<void> {
  await database.execute(
    `INSERT INTO record_template_versions (id, organization_id, template_id, version_number, status, published_at, published_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.id, organizationId, input.templateId, input.versionNumber, input.status ?? "draft", input.publishedAt ?? null, input.publishedByUserId ?? null]
  );
}

export async function insertRecordTemplateSection(database: Queryable, organizationId: string, input: NewRecordTemplateSection): Promise<void> {
  await database.execute("INSERT INTO record_template_sections (id, organization_id, version_id, title, position) VALUES (?, ?, ?, ?, ?)", [input.id, organizationId, input.versionId, input.title, input.position]);
}

export async function insertRecordTemplateField(database: Queryable, organizationId: string, input: NewRecordTemplateField): Promise<void> {
  await database.execute(
    `INSERT INTO record_template_fields (id, organization_id, section_id, version_id, \`key\`, label, field_type, required, options_json, position, help_text, placeholder, column_span, unit, \`sensitive\`, default_value_json, validation_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.id, organizationId, input.sectionId, input.versionId, input.key, input.label, input.fieldType, input.required, JSON.stringify(input.options), input.position, input.helpText, input.placeholder, input.columnSpan ?? 12, input.unit ?? null, input.sensitive ?? false, input.defaultValue == null ? null : JSON.stringify(input.defaultValue), input.validation == null ? null : JSON.stringify(input.validation)]
  );
}

export async function replaceRecordTemplateProfessionals(database: Queryable, organizationId: string, templateId: string, professionalIds: string[]): Promise<void> {
  await database.execute("DELETE FROM record_template_professionals WHERE organization_id = ? AND template_id = ?", [organizationId, templateId]);
  for (const professionalId of professionalIds) {
    await database.execute("INSERT INTO record_template_professionals (organization_id, template_id, professional_id) VALUES (?, ?, ?)", [organizationId, templateId, professionalId]);
  }
}

export async function listRecordTemplateVersions(database: Queryable, organizationId: string, templateId: string): Promise<RecordTemplateVersion[]> {
  const [rows] = await database.execute<VersionRow[]>(
    `SELECT id, version_number AS versionNumber, status, published_at AS publishedAt,
            published_by_user_id AS publishedByUserId, created_at AS createdAt
       FROM record_template_versions WHERE organization_id = ? AND template_id = ?
      ORDER BY version_number DESC`,
    [organizationId, templateId]
  );
  return rows;
}

export async function findDraftRecordTemplateVersion(database: Queryable, organizationId: string, templateId: string): Promise<RecordTemplateVersion | undefined> {
  const [rows] = await database.execute<VersionRow[]>(
    `SELECT id, version_number AS versionNumber, status, published_at AS publishedAt,
            published_by_user_id AS publishedByUserId, created_at AS createdAt
       FROM record_template_versions
      WHERE organization_id = ? AND template_id = ? AND status = 'draft'
      ORDER BY version_number DESC LIMIT 1`,
    [organizationId, templateId]
  );
  return rows[0];
}

export async function lockRecordTemplate(database: Queryable, organizationId: string, templateId: string): Promise<RecordTemplate | undefined> {
  const [rows] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.mode, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? AND t.id = ? FOR UPDATE`,
    [organizationId, templateId]
  );
  const template = rows[0];
  return template ? { ...template, allowedProfessionalIds: [], bindings: [] } : undefined;
}

export async function nextRecordTemplateVersionNumber(database: Queryable, organizationId: string, templateId: string): Promise<number> {
  const [rows] = await database.execute<(RowDataPacket & { versionNumber: number })[]>(
    "SELECT COALESCE(MAX(version_number), 0) + 1 AS versionNumber FROM record_template_versions WHERE organization_id = ? AND template_id = ?",
    [organizationId, templateId]
  );
  return rows[0]!.versionNumber;
}

export async function replaceRecordTemplateSchema(database: Queryable, organizationId: string, versionId: string, schema: RecordTemplateSchemaSnapshot): Promise<void> {
  await database.execute(
    `DELETE f FROM record_template_fields f
      JOIN record_template_sections s ON s.id = f.section_id
     WHERE f.organization_id = ? AND f.version_id = ? AND s.organization_id = ?`,
    [organizationId, versionId, organizationId]
  );
  await database.execute("DELETE FROM record_template_sections WHERE organization_id = ? AND version_id = ?", [organizationId, versionId]);
  for (const section of schema.sections) {
    await insertRecordTemplateSection(database, organizationId, { id: section.id, versionId, title: section.title, position: section.position });
    for (const field of section.fields) await insertRecordTemplateField(database, organizationId, { ...field, sectionId: section.id, versionId });
  }
}

export async function updateRecordTemplateName(database: Queryable, organizationId: string, templateId: string, name: string): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>("UPDATE record_templates SET name = ? WHERE organization_id = ? AND id = ?", [name, organizationId, templateId]);
  return result.affectedRows > 0;
}

export async function updateRecordTemplateStatus(database: Queryable, organizationId: string, templateId: string, status: RecordTemplateStatus): Promise<boolean> {
  const [result] = await database.execute<ResultSetHeader>("UPDATE record_templates SET status = ? WHERE organization_id = ? AND id = ?", [status, organizationId, templateId]);
  return result.affectedRows > 0;
}

export async function publishRecordTemplateVersion(database: Queryable, organizationId: string, templateId: string, versionId: string, actorUserId: string): Promise<void> {
  await database.execute("UPDATE record_template_versions SET status = 'superseded' WHERE organization_id = ? AND template_id = ? AND status = 'published'", [organizationId, templateId]);
  await database.execute("UPDATE record_template_versions SET status = 'published', published_at = UTC_TIMESTAMP(), published_by_user_id = ? WHERE organization_id = ? AND template_id = ? AND id = ? AND status = 'draft'", [actorUserId, organizationId, templateId, versionId]);
  await database.execute("UPDATE record_templates SET status = 'active', current_version_id = ? WHERE organization_id = ? AND id = ?", [versionId, organizationId, templateId]);
}

export async function countProfessionalsInOrganization(database: Queryable, organizationId: string, professionalIds: string[]): Promise<number> {
  if (professionalIds.length === 0) return 0;
  const placeholders = professionalIds.map(() => "?").join(", ");
  const [rows] = await database.execute<(RowDataPacket & { count: number })[]>(
    `SELECT COUNT(*) AS count FROM professionals WHERE organization_id = ? AND id IN (${placeholders})`,
    [organizationId, ...professionalIds]
  );
  return rows[0]!.count;
}

export async function insertRecordTemplateAuditEvent(database: Queryable, organizationId: string, input: { id: string; templateId: string; versionId: string | null; actorUserId: string; eventType: RecordTemplateAuditEventType; payload: Record<string, unknown> }): Promise<void> {
  await database.execute(
    `INSERT INTO record_template_audit_events (id, organization_id, template_id, version_id, actor_user_id, event_type, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.id, organizationId, input.templateId, input.versionId, input.actorUserId, input.eventType, JSON.stringify(input.payload)]
  );
}
