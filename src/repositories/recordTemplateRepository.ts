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

type TemplateRow = RowDataPacket & Omit<RecordTemplate, "allowedProfessionalIds">;
type SectionRow = RowDataPacket & Omit<RecordTemplateSection, "fields">;
type FieldRow = RowDataPacket & Omit<RecordTemplateField, "options"> & { optionsJson: string | RecordTemplateField["options"] };

export type NewRecordTemplate = { id: string; name: string; status?: RecordTemplateStatus };
export type NewRecordTemplateVersion = { id: string; templateId: string; versionNumber: number; status?: RecordTemplateVersionStatus; publishedAt?: string | null; publishedByUserId?: string | null };
export type NewRecordTemplateSection = Omit<RecordTemplateSection, "fields"> & { versionId: string };
export type NewRecordTemplateField = RecordTemplateField & { sectionId: string; versionId: string };
export type TemplateSchemaInput = { sections: Array<{ title: string; position: number; fields: Array<Omit<RecordTemplateField, "id">> }> };
type VersionRow = RowDataPacket & RecordTemplateVersion;

function parseOptions(value: FieldRow["optionsJson"]): RecordTemplateField["options"] {
  if (Array.isArray(value)) return value;
  return JSON.parse(value) as RecordTemplateField["options"];
}

export async function listRecordTemplates(database: Queryable, organizationId: string): Promise<RecordTemplate[]> {
  const [templates] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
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
  return templates.map((template) => ({ ...template, allowedProfessionalIds: allowedByTemplate.get(template.id) ?? [] }));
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
  const [templates] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t
       JOIN record_template_professionals permission ON permission.template_id = t.id AND permission.organization_id = t.organization_id
       LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? AND permission.professional_id = ? AND t.status = 'active'
      ORDER BY t.name`,
    [organizationId, professionalId]
  );
  return templates.map((template) => ({ ...template, allowedProfessionalIds: [professionalId] }));
}

export async function findRecordTemplate(database: Queryable, organizationId: string, id: string): Promise<RecordTemplate | undefined> {
  const templates = await listRecordTemplatesById(database, organizationId, id);
  return templates[0];
}

async function listRecordTemplatesById(database: Queryable, organizationId: string, id: string): Promise<RecordTemplate[]> {
  const [templates] = await database.execute<TemplateRow[]>(
    `SELECT t.id, t.name, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? AND t.id = ?`, [organizationId, id]
  );
  if (templates.length === 0) return [];
  const [permissions] = await database.execute<(RowDataPacket & { professionalId: string })[]>(
    `SELECT professional_id AS professionalId FROM record_template_professionals
      WHERE organization_id = ? AND template_id = ?`, [organizationId, id]
  );
  return templates.map((template) => ({ ...template, allowedProfessionalIds: permissions.map((permission) => permission.professionalId) }));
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
            f.options_json AS optionsJson, f.position, f.help_text AS helpText, f.placeholder
       FROM record_template_fields f JOIN record_template_sections s ON s.id = f.section_id
      WHERE f.organization_id = ? AND f.version_id = ? AND s.organization_id = ? AND s.version_id = ? ORDER BY f.position`,
    [organizationId, versionId, organizationId, versionId]
  );
  const fieldsBySection = new Map<string, RecordTemplateField[]>();
  for (const field of fields) {
    const sectionFields = fieldsBySection.get(field.sectionId) ?? [];
    // mysql2 returns TINYINT booleans as 0/1. The editor later sends this
    // snapshot back to the API, whose validation contract requires booleans.
    sectionFields.push({ ...field, required: Boolean(field.required), options: parseOptions(field.optionsJson) });
    fieldsBySection.set(field.sectionId, sectionFields);
  }
  return { ...version, sections: sections.map((section) => ({ ...section, fields: fieldsBySection.get(section.id) ?? [] })) };
}

export async function insertRecordTemplate(database: Queryable, organizationId: string, input: NewRecordTemplate): Promise<void> {
  await database.execute("INSERT INTO record_templates (id, organization_id, name, status) VALUES (?, ?, ?, ?)", [input.id, organizationId, input.name, input.status ?? "draft"]);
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
    `INSERT INTO record_template_fields (id, organization_id, section_id, version_id, \`key\`, label, field_type, required, options_json, position, help_text, placeholder)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.id, organizationId, input.sectionId, input.versionId, input.key, input.label, input.fieldType, input.required, JSON.stringify(input.options), input.position, input.helpText, input.placeholder]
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
    `SELECT t.id, t.name, t.status, t.current_version_id AS currentVersionId, v.version_number AS currentVersionNumber
       FROM record_templates t LEFT JOIN record_template_versions v ON v.id = t.current_version_id
      WHERE t.organization_id = ? AND t.id = ? FOR UPDATE`,
    [organizationId, templateId]
  );
  const template = rows[0];
  return template ? { ...template, allowedProfessionalIds: [] } : undefined;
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
