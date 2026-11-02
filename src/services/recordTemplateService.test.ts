import { beforeEach, describe, expect, it, vi } from "vitest";

const repository = vi.hoisted(() => ({
  lockRecordTemplate: vi.fn(), findDraftRecordTemplateVersion: vi.fn(), listRecordTemplateVersions: vi.fn(), nextRecordTemplateVersionNumber: vi.fn(),
  insertRecordTemplateVersion: vi.fn(), replaceRecordTemplateSchema: vi.fn(), insertRecordTemplateAuditEvent: vi.fn()
}));

vi.mock("../db/pool.js", () => ({ withTransaction: async (_database: unknown, work: (connection: unknown) => Promise<unknown>) => work({}) }));
vi.mock("../repositories/recordTemplateRepository.js", () => repository);

import { saveRecordTemplateDraft } from "./recordTemplateService.js";

const schema = { sections: [{ title: "Evaluation", position: 0, fields: [{ key: "notes", label: "Notes", fieldType: "long_text" as const, required: false, options: [], position: 0, helpText: null, placeholder: null }] }] };

describe("recordTemplateService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    repository.lockRecordTemplate.mockResolvedValue({ id: "template-a", name: "Evaluation", status: "active", currentVersionId: "published-a", currentVersionNumber: 1, allowedProfessionalIds: [] });
    repository.nextRecordTemplateVersionNumber.mockResolvedValue(2);
    repository.insertRecordTemplateVersion.mockResolvedValue(undefined);
    repository.replaceRecordTemplateSchema.mockResolvedValue(undefined);
    repository.insertRecordTemplateAuditEvent.mockResolvedValue(undefined);
  });

  it("creates one draft version and reuses it for subsequent structural saves", async () => {
    repository.findDraftRecordTemplateVersion.mockResolvedValueOnce(undefined).mockResolvedValueOnce({ id: "draft-a", versionNumber: 2, status: "draft" });
    repository.insertRecordTemplateVersion.mockImplementation(async (_database: unknown, _organizationId: string, input: { id: string }) => { repository.findDraftRecordTemplateVersion.mockResolvedValue({ id: input.id, versionNumber: 2, status: "draft" }); });

    await saveRecordTemplateDraft({} as never, "organization-a", "template-a", "user-a", schema, "structural");
    await saveRecordTemplateDraft({} as never, "organization-a", "template-a", "user-a", schema, "structural");

    expect(repository.insertRecordTemplateVersion).toHaveBeenCalledTimes(1);
    expect(repository.replaceRecordTemplateSchema).toHaveBeenCalledTimes(2);
  });

  it("does not create a new version for a cosmetic save of the published schema", async () => {
    repository.findDraftRecordTemplateVersion.mockResolvedValue(undefined);
    repository.listRecordTemplateVersions.mockResolvedValue([{ id: "published-a", versionNumber: 1, status: "published" }]);

    await saveRecordTemplateDraft({} as never, "organization-a", "template-a", "user-a", schema, "cosmetic");

    expect(repository.nextRecordTemplateVersionNumber).not.toHaveBeenCalled();
    expect(repository.insertRecordTemplateVersion).not.toHaveBeenCalled();
  });
});
