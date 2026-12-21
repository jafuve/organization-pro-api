export type RecordTemplateStatus = "draft" | "active" | "archived";
export type RecordTemplateMode = "single" | "repeatable";
export type RecordTemplateTarget = "customer" | "appointment";
export type RecordTemplateVersionStatus = "draft" | "published" | "superseded";
export type RecordFieldType =
  | "short_text"
  | "long_text"
  | "integer"
  | "decimal"
  | "boolean"
  | "date"
  | "single_select"
  | "multi_select";
export type CustomerRecordStatus = "draft" | "finalized" | "corrected";
export type CustomerRecordAuditEventType =
  "created" | "draft_saved" | "finalized" | "correction_created" | "sensitive_revealed";
export type RecordTemplateAuditEventType =
  | "created"
  | "metadata_updated"
  | "draft_saved"
  | "published"
  | "archived"
  | "reactivated"
  | "professionals_updated";

export type RecordFieldOption = { id: string; label: string; position: number };
export type RecordAnswer = string | number | boolean | string[] | null;
export type RecordFieldValidation = { minLength?: number; maxLength?: number; textFormat?: "person_name" | "alphanumeric"; customPattern?: string; min?: number; max?: number; decimalPlaces?: number; minDate?: string; maxDate?: string; minSelections?: number; maxSelections?: number };

export type RecordTemplateField = {
  id: string;
  key: string;
  label: string;
  fieldType: RecordFieldType;
  required: boolean;
  options: RecordFieldOption[];
  position: number;
  helpText: string | null;
  placeholder: string | null;
  columnSpan: 3 | 4 | 6 | 8 | 9 | 12;
  unit: string | null;
  sensitive: boolean;
  defaultValue: RecordAnswer;
  validation: RecordFieldValidation | null;
};

export type RecordTemplateSection = {
  id: string;
  title: string;
  position: number;
  fields: RecordTemplateField[];
};

export type RecordTemplateSchemaSnapshot = {
  templateId: string;
  templateName: string;
  versionId: string;
  versionNumber: number;
  sections: RecordTemplateSection[];
};

export type RecordTemplate = {
  id: string;
  name: string;
  mode: RecordTemplateMode;
  status: RecordTemplateStatus;
  currentVersionId: string | null;
  currentVersionNumber: number | null;
  allowedProfessionalIds: string[];
  bindings: Array<{
    targetType: RecordTemplateTarget;
    requiredForSave: boolean;
    minResponses: number;
    maxResponses: number | null;
    active: boolean;
  }>;
};

export type RecordTemplateVersion = {
  id: string;
  versionNumber: number;
  status: RecordTemplateVersionStatus;
  publishedAt: string | null;
  publishedByUserId: string | null;
  createdAt: string;
};

export type CustomerRecord = {
  id: string;
  customerId: string;
  appointmentId: string | null;
  templateId: string;
  templateVersionId: string;
  professionalId: string;
  createdByUserId: string;
  status: CustomerRecordStatus;
  occurredAt: string;
  finalizedAt: string | null;
  answers: Record<string, RecordAnswer>;
  schemaSnapshot: RecordTemplateSchemaSnapshot;
  parentRecordId: string | null;
  isCurrent: boolean | null;
  createdAt: string;
  updatedAt: string;
};

export type RecordErrorCode =
  | "TEMPLATE_NOT_FOUND"
  | "TEMPLATE_ARCHIVED"
  | "RECORD_NOT_FOUND"
  | "RECORD_FINALIZED"
  | "RECORD_PERMISSION_DENIED"
  | "INVALID_RECORD_ANSWERS";
