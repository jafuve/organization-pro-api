import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Queryable } from "../db/pool.js";
import { countRecordsForBinding, findCustomerRecord, insertCustomerRecord } from "./customerRecordRepository.js";
import { insertRecordTemplateField, listActiveRecordTemplatesForProfessional, replaceRecordTemplateProfessionals } from "./recordTemplateRepository.js";

type ExecuteCall = { statement: string; values: readonly unknown[] };

function queryRecorder(rows: unknown[][] = []): { database: Queryable; calls: ExecuteCall[] } {
  const calls: ExecuteCall[] = [];
  const database = {
    execute: async (statement: string, values: readonly unknown[]) => {
      calls.push({ statement, values });
      return [rows.shift() ?? [], undefined];
    }
  } as unknown as Queryable;
  return { database, calls };
}

describe("record repositories", () => {
  it("scopes a record lookup to its organization", async () => {
    const { database, calls } = queryRecorder([[{
      id: "record-a", customerId: "customer-a", appointmentId: null, templateId: "template-a", templateVersionId: "version-a",
      professionalId: "professional-a", createdByUserId: "user-a", status: "draft", occurredAt: "2026-10-20 10:00:00",
      finalizedAt: null, answersJson: "{}", schemaSnapshot: "{}", parentRecordId: null, createdAt: "2026-10-20 10:00:00", updatedAt: "2026-10-20 10:00:00"
    }]]);

    const record = await findCustomerRecord(database, "organization-a", "record-a");

    expect(record?.id).toBe("record-a");
    expect(calls[0]?.statement).toContain("WHERE organization_id = ? AND id = ?");
    expect(calls[0]?.values).toEqual(["organization-a", "record-a"]);
  });

  it("passes the organization to every permission mutation", async () => {
    const { database, calls } = queryRecorder();

    await replaceRecordTemplateProfessionals(database, "organization-a", "template-a", ["professional-a", "professional-b"]);

    expect(calls).toHaveLength(3);
    expect(calls.map((call) => call.values)).toEqual([
      ["organization-a", "template-a"],
      ["organization-a", "template-a", "professional-a"],
      ["organization-a", "template-a", "professional-b"]
    ]);
  });

  it("excludes archived templates without restricting them by professional", async () => {
    const { database, calls } = queryRecorder([[]]);

    await listActiveRecordTemplatesForProfessional(database, "organization-a", "professional-a");

    expect(calls[0]?.statement).toContain("t.status = 'active'");
    expect(calls[0]?.values).toEqual(["organization-a"]);
  });

  it("binds a field to its section version and organization", async () => {
    const { database, calls } = queryRecorder();

    await insertRecordTemplateField(database, "organization-a", {
      id: "field-a", sectionId: "section-a", versionId: "version-a", key: "blood-pressure", label: "Blood pressure",
      fieldType: "short_text", required: false, options: [], position: 1, helpText: null, placeholder: null
    });

    expect(calls[0]?.statement).toContain("section_id, version_id");
    expect(calls[0]?.values.slice(0, 4)).toEqual(["field-a", "organization-a", "section-a", "version-a"]);
  });

  it("inserts customer records with a tenant value for database foreign-key validation", async () => {
    const { database, calls } = queryRecorder();

    await insertCustomerRecord(database, "organization-a", {
      id: "record-a", customerId: "customer-a", appointmentId: null, templateId: "template-a", templateVersionId: "version-a",
      professionalId: "professional-a", createdByUserId: "user-a", occurredAt: "2026-10-20 10:00:00",
      answers: {}, schemaSnapshot: { templateId: "template-a", templateName: "Initial", versionId: "version-a", versionNumber: 1, sections: [] }, parentRecordId: null
    });

    expect(calls[0]?.statement).toContain("organization_id");
    expect(calls[0]?.values[1]).toBe("organization-a");
  });

  it("converts ISO timestamps before persisting a customer record", async () => {
    const { database, calls } = queryRecorder();

    await insertCustomerRecord(database, "organization-a", {
      id: "record-a", customerId: "customer-a", appointmentId: null, templateId: "template-a", templateVersionId: "version-a",
      professionalId: "professional-a", createdByUserId: "user-a", occurredAt: "2026-10-23T03:00:00.000Z",
      answers: {}, schemaSnapshot: { templateId: "template-a", templateName: "Initial", versionId: "version-a", versionNumber: 1, sections: [] }, parentRecordId: null
    });

    expect(calls[0]?.values[9]).toBe("2026-10-23 03:00:00");
  });

  it("counts responses within the requested customer or appointment binding", async () => {
    const { database, calls } = queryRecorder([[{ count: 2 }]]);

    await expect(countRecordsForBinding(database, "organization-a", "customer-a", "template-a", "appointment-a")).resolves.toBe(2);

    expect(calls[0]?.statement).toContain("appointment_id");
    expect(calls[0]?.values).toEqual(["organization-a", "customer-a", "template-a", "appointment-a", "appointment-a"]);
  });
});

describe("record migration tenancy and constraint contract", () => {
  it("uses composite foreign keys and unique keys for cross-organization protection", async () => {
    const migrations = await Promise.all(["006_record_templates_and_customer_records.sql", "007_record_template_integrity_constraints.sql"].map((file) => readFile(fileURLToPath(new URL(`../../migrations/${file}`, import.meta.url)), "utf8")));
    const migration = migrations.join("\n");

    expect(migration).toContain("FOREIGN KEY (organization_id, customer_id) REFERENCES customers(organization_id, id)");
    expect(migration).toContain("FOREIGN KEY (organization_id, appointment_id, customer_id) REFERENCES appointments(organization_id, id, customer_id)");
    expect(migration).toContain("FOREIGN KEY (organization_id, professional_id) REFERENCES professionals(organization_id, id)");
    expect(migration).toContain("FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id)");
    expect(migration).toContain("UNIQUE KEY uq_record_template_versions_template_number (template_id, version_number)");
    expect(migration).toContain("UNIQUE KEY uq_record_template_versions_one_published (published_template_id)");
    expect(migration).toContain("UNIQUE KEY uq_record_template_sections_version_position (version_id, position)");
    expect(migration).toContain("UNIQUE KEY uq_record_template_fields_section_position (section_id, position)");
    expect(migration).toContain("UNIQUE KEY uq_record_template_fields_version_key (version_id, `key`)");
    expect(migration).toContain("FOREIGN KEY (organization_id, parent_record_id, customer_id, template_id) REFERENCES customer_records(organization_id, id, customer_id, template_id)");
    expect(migration).toContain("PRIMARY KEY (template_id, professional_id)");
  });

  it("creates an organization-scoped audit trail for template changes", async () => {
    const migration = await readFile(fileURLToPath(new URL("../../migrations/008_record_template_audit_events.sql", import.meta.url)), "utf8");

    expect(migration).toContain("CREATE TABLE record_template_audit_events");
    expect(migration).toContain("FOREIGN KEY (organization_id, template_id) REFERENCES record_templates(organization_id, id)");
    expect(migration).toContain("FOREIGN KEY (organization_id, actor_user_id) REFERENCES users(organization_id, id)");
  });
});
