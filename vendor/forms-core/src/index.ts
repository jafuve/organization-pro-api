export type FormMode = "single" | "repeatable";
export type FormTargetType = "customer" | "appointment" | "contract" | "ticket" | "public_booking";
export type FormFieldType = "short_text" | "long_text" | "integer" | "decimal" | "boolean" | "date" | "single_select" | "multi_select";
export type FormAnswer = string | number | boolean | string[] | null;
export type FormFieldValidation = { minLength?: number; maxLength?: number; textFormat?: "person_name" | "alphanumeric"; customPattern?: string; min?: number; max?: number; decimalPlaces?: number; minDate?: string; maxDate?: string; minSelections?: number; maxSelections?: number };
export type FormField = { key: string; fieldType: FormFieldType; required: boolean; sensitive?: boolean; options: Array<{ id: string }>; columnSpan?: 3 | 4 | 6 | 8 | 9 | 12; unit?: string | null; defaultValue?: FormAnswer; validation?: FormFieldValidation | null };
export type FormSchema = { sections: Array<{ fields: FormField[] }> };
export type FormBinding = { targetType: FormTargetType; requiredForSave?: boolean; minResponses?: number; maxResponses?: number | null };
export type FormTemplateContract = { id: string; name: string; mode: FormMode; bindings: FormBinding[] };

export const formFieldTypeInfo: Record<FormFieldType, { label: string; description: string; defaultMaxLength?: number; supportsDecimalPlaces?: boolean; supportsOptions?: boolean }> = {
  short_text: { label: "Texto corto", description: "Una respuesta breve de una sola línea.", defaultMaxLength: 255 },
  long_text: { label: "Texto largo", description: "Una respuesta de varias líneas para notas u observaciones.", defaultMaxLength: 5000 },
  integer: { label: "Número entero", description: "Un número sin decimales." },
  decimal: { label: "Número decimal", description: "Un número que puede incluir decimales.", supportsDecimalPlaces: true },
  boolean: { label: "Sí / no", description: "Una respuesta de tipo sí o no." },
  date: { label: "Fecha", description: "Una fecha dentro del rango que configures." },
  single_select: { label: "Selección única", description: "La persona elige una opción de una lista.", supportsOptions: true },
  multi_select: { label: "Selección múltiple", description: "La persona puede elegir varias opciones.", supportsOptions: true }
};

export const formFieldTypeOptions = (Object.entries(formFieldTypeInfo) as Array<[FormFieldType, typeof formFieldTypeInfo[FormFieldType]]>)
  .map(([value, info]) => ({ value, label: info.label }));

export const formFieldWidthOptions: Array<{ value: NonNullable<FormField["columnSpan"]>; label: string }> = [
  { value: 12, label: "Ancho completo · 100%" },
  { value: 9, label: "Tres cuartos · 75%" },
  { value: 8, label: "Dos tercios · 67%" },
  { value: 6, label: "Mitad de fila · 50%" },
  { value: 4, label: "Un tercio · 33%" },
  { value: 3, label: "Un cuarto · 25%" }
];

export function columnSpanPercent(columnSpan: NonNullable<FormField["columnSpan"]>): number {
  return Math.round((columnSpan / 12) * 100);
}

const empty = (value: FormAnswer | undefined) => value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
const validFormat = (value: string, format: FormFieldValidation["textFormat"]) => !format || (format === "person_name" ? /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u.test(value) : /^[\p{L}\p{M}\p{N} _.-]+$/u.test(value));

export function validateAnswers(schema: FormSchema, answers: Record<string, FormAnswer>, complete: boolean): string[] {
  const fields = schema.sections.flatMap((section) => section.fields), known = new Set(fields.map((field) => field.key)), errors: string[] = [];
  for (const key of Object.keys(answers)) if (!known.has(key)) errors.push(`Unknown field ${key}.`);
  for (const field of fields) {
    const value = answers[field.key], rules = field.validation ?? {};
    if (complete && field.required && empty(value)) { errors.push(`Required field ${field.key} is missing.`); continue; }
    if (empty(value)) continue;
    if (field.fieldType === "short_text" || field.fieldType === "long_text") {
      const max = field.fieldType === "short_text" ? 255 : 5000;
      if (typeof value !== "string" || value.length > max || (rules.minLength !== undefined && value.length < rules.minLength) || (rules.maxLength !== undefined && value.length > rules.maxLength) || !validFormat(value, rules.textFormat)) errors.push(`Invalid text for ${field.key}.`);
      else if (rules.customPattern) try { if (!(new RegExp(rules.customPattern, "u")).test(value)) errors.push(`Text does not match the required format for ${field.key}.`); } catch { errors.push(`Invalid validation pattern for ${field.key}.`); }
    } else if (field.fieldType === "integer" || field.fieldType === "decimal") {
      if (typeof value !== "number" || !Number.isFinite(value) || (field.fieldType === "integer" && !Number.isInteger(value)) || (rules.min !== undefined && value < rules.min) || (rules.max !== undefined && value > rules.max) || (rules.decimalPlaces !== undefined && field.fieldType === "decimal" && !Number.isInteger(value * 10 ** rules.decimalPlaces))) errors.push(`Invalid number for ${field.key}.`);
    } else if (field.fieldType === "boolean" && typeof value !== "boolean") errors.push(`Invalid boolean for ${field.key}.`);
    else if (field.fieldType === "date" && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || (rules.minDate !== undefined && value < rules.minDate) || (rules.maxDate !== undefined && value > rules.maxDate))) errors.push(`Invalid date for ${field.key}.`);
    else if (field.fieldType === "single_select" && (typeof value !== "string" || !field.options.some((option) => option.id === value))) errors.push(`Invalid selection for ${field.key}.`);
    else if (field.fieldType === "multi_select" && (!Array.isArray(value) || !value.every((item) => typeof item === "string" && field.options.some((option) => option.id === item)) || (rules.minSelections !== undefined && value.length < rules.minSelections) || (rules.maxSelections !== undefined && value.length > rules.maxSelections))) errors.push(`Invalid selections for ${field.key}.`);
  }
  return errors;
}
