import puppeteer from "puppeteer";
import type { Appointment } from "../repositories/appointmentRepository.js";
import type { Customer } from "../repositories/customerRepository.js";
import type { Organization } from "../repositories/organizationRepository.js";
import type { CustomerRecord, RecordAnswer, RecordTemplateField, RecordTemplateSchemaSnapshot } from "../types/records.js";

export type PrintableRecord = {
  schema: RecordTemplateSchemaSnapshot;
  answers: Record<string, RecordAnswer>;
  status?: CustomerRecord["status"];
};

function escape(value: unknown): string {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]!);
}

function dateTime(value: string, timeZone?: string): string {
  return new Intl.DateTimeFormat("es-GT", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(value));
}

function dateOnly(value: unknown): string {
  if (!value) return "";
  const date = new Date(String(value));
  return Number.isNaN(date.valueOf()) ? String(value) : new Intl.DateTimeFormat("es-GT", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

function ageFromBirthDate(value: unknown, timeZone: string): string {
  if (!value) return "";
  const birthDate = new Date(String(value));
  if (Number.isNaN(birthDate.valueOf())) return "";
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(new Date());
  const today = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)])) as { year: number; month: number; day: number };
  let age = today.year - birthDate.getUTCFullYear();
  if (today.month < birthDate.getUTCMonth() + 1 || (today.month === birthDate.getUTCMonth() + 1 && today.day < birthDate.getUTCDate())) age -= 1;
  return age >= 0 ? `${age} años` : "";
}

function answerValue(answer: RecordAnswer | undefined, field: RecordTemplateField): string | undefined {
  if (answer === null || answer === undefined || answer === "") return undefined;
  const label = (value: string) => field.options.find((option) => option.id === value)?.label ?? value;
  if (Array.isArray(answer)) return answer.map(label).join(", ");
  if (typeof answer === "boolean") return answer ? "Sí" : "No";
  const value = field.fieldType === "single_select" ? label(String(answer)) : String(answer);
  return field.unit && (field.fieldType === "integer" || field.fieldType === "decimal") ? `${value} ${field.unit}` : value;
}

function blankField(field: RecordTemplateField): string {
  if (field.fieldType === "boolean") return '<div class="choices"><span>□ Sí</span><span>□ No</span></div>';
  if (field.fieldType === "single_select" || field.fieldType === "multi_select") return `<div class="choices">${field.options.map((option) => `<span>□ ${escape(option.label)}</span>`).join("")}</div>`;
  if (field.fieldType === "long_text") return '<div class="writing-lines"><i></i><i></i><i></i></div>';
  return '<div class="writing-line"></div>';
}

function fieldHtml(field: RecordTemplateField, answers: Record<string, RecordAnswer>): string {
  const answer = answerValue(answers[field.key], field);
  return `<div class="field" style="grid-column:span ${field.columnSpan}">
    <div class="label">${escape(field.label)}${field.unit ? ` (${escape(field.unit)})` : ""}${field.required ? '<span class="required"> *</span>' : ""}</div>
    ${answer ? `<div class="answer">${escape(answer)}</div>` : blankField(field)}
  </div>`;
}

function recordHtml(record: PrintableRecord): string {
  return `<article class="record">
    <div class="record-heading"><h2>${escape(record.schema.templateName)}</h2>${record.status === "draft" ? '<em>Borrador</em>' : ""}</div>
    ${record.schema.sections.map((section) => `<section class="record-section"><h3>${escape(section.title)}</h3><div class="fields">${section.fields.map((field) => fieldHtml(field, record.answers)).join("")}</div></section>`).join("")}
  </article>`;
}

export async function renderAppointmentPdf(
  input: { organization: Organization; appointment: Appointment; customer: Customer; profiles: PrintableRecord[]; records: PrintableRecord[] },
): Promise<Buffer> {
  const { organization, appointment, customer, profiles, records } = input;
  const age = ageFromBirthDate(customer.birthDate, organization.timezone);
  const printedAt = dateTime(new Date().toISOString(), organization.timezone);
  const patient = [
    ["Paciente", `${customer.firstName} ${customer.lastName}`], ["Código", customer.customerNumber],
    ["Fecha de nacimiento", dateOnly(customer.birthDate)], ["Edad", age], ["Género", customer.gender ?? ""],
    ["Teléfono", customer.phone ?? ""], ["Correo", customer.email ?? ""], ["Dirección", customer.address ?? ""],
  ];
  const allRecords = [...profiles, ...records];
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
    @page { size: Letter; margin: 10mm 11mm 13mm; }
    * { box-sizing: border-box; } body { color:#172033; font-family: Arial, Helvetica, sans-serif; font-size:8pt; line-height:1.22; }
    .document-header { border-bottom:1px solid #617292; margin-bottom:7px; padding-bottom:4px; } .organization { color:#273c75; font-size:11pt; font-weight:700; }
    .appointment { display:grid; grid-template-columns:repeat(4,1fr); gap:4px 12px; margin-bottom:7px; } .meta-label,.label { color:#566780; font-size:6.8pt; font-weight:700; } .meta-value { font-size:8pt; font-weight:400; min-height:11px; }
    .patient { border-bottom:1px solid #c5cfdf; margin-bottom:8px; padding-bottom:5px; page-break-inside:avoid; } .patient h2,.record-heading h2 { margin:0; } .patient h2 { color:#273c75; font-size:9pt; margin-bottom:4px; } .patient-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:4px 12px; }
    .record { margin-bottom:7px; } .record-heading { border-bottom:1px solid #8190ab; margin:0 0 4px; padding:0 0 2px; position:relative; } .record-heading h2 { color:#273c75; font-size:10pt; } .record-heading em { color:#9a5a05; font-size:7pt; font-style:normal; font-weight:700; position:absolute; right:0; top:1px; }
    .record-section { margin:0 0 5px; page-break-inside:avoid; } .record-section h3 { color:#273c75; font-size:8.5pt; margin:0 0 3px; } .fields { display:grid; gap:5px 10px; grid-template-columns:repeat(12,minmax(0,1fr)); } .label { color:#566780; font-size:6.8pt; font-weight:700; line-height:1.2; } .answer { border-bottom:1px solid #93a4bd; min-height:15px; padding:1px 0; white-space:pre-wrap; } .writing-line { border-bottom:1px solid #93a4bd; height:15px; } .writing-lines i { border-bottom:1px solid #93a4bd; display:block; height:15px; } .choices { display:flex; flex-wrap:wrap; gap:2px 9px; min-height:15px; padding-top:1px; } .required { color:#a12b2b; }
  </style></head><body>
    <header class="document-header"><div class="organization">${escape(organization.brandName ?? organization.name)}</div></header>
    <section class="appointment"><div><div class="meta-label">Servicio</div><div class="meta-value">${escape(appointment.serviceName)}</div></div><div><div class="meta-label">Profesional</div><div class="meta-value">${escape(appointment.professionalName)}</div></div><div><div class="meta-label">Fecha y hora</div><div class="meta-value">${escape(dateTime(appointment.startsAt, organization.timezone))}</div></div><div><div class="meta-label">Duración</div><div class="meta-value">${appointment.durationMinutes} minutos</div></div></section>
    <section class="patient"><h2>Información del paciente</h2><div class="patient-grid">${patient.map(([label, value]) => `<div><div class="meta-label">${escape(label)}</div><div class="meta-value">${escape(value || "____________________________")}</div></div>`).join("")}</div></section>
    ${allRecords.length ? allRecords.map((record) => recordHtml(record)).join("") : '<p>No hay fichas configuradas para esta cita.</p>'}
  </body></html>`;
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    return Buffer.from(await page.pdf({ format: "Letter", printBackground: true, displayHeaderFooter: true, footerTemplate: `<div style="font-family:Arial;font-size:7px;color:#64748b;width:100%;padding:0 11mm;display:flex;justify-content:space-between"><span>Impreso: ${escape(printedAt)}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`, headerTemplate: "<div></div>", margin: { top: "10mm", right: "11mm", bottom: "13mm", left: "11mm" } }));
  } finally { await browser.close(); }
}

export async function renderBlankTemplatePdf(input: { organization: Organization; name: string; schema: RecordTemplateSchemaSnapshot }): Promise<Buffer> {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>@page{size:Letter;margin:10mm 11mm 13mm}*{box-sizing:border-box}body{color:#172033;font-family:Arial,Helvetica,sans-serif;font-size:8pt;line-height:1.22}.document-header{border-bottom:1px solid #617292;margin-bottom:7px;padding-bottom:4px}.organization{color:#273c75;font-size:11pt;font-weight:700}.record{margin-bottom:7px}.record-heading{border-bottom:1px solid #8190ab;margin:0 0 4px;padding:0 0 2px;position:relative}.record-heading h2{color:#273c75;font-size:10pt;margin:0}.record-section{margin:0 0 5px;page-break-inside:avoid}.record-section h3{color:#273c75;font-size:8.5pt;margin:0 0 3px}.fields{display:grid;gap:5px 10px;grid-template-columns:repeat(12,minmax(0,1fr))}.label{color:#566780;font-size:6.8pt;font-weight:700;line-height:1.2}.writing-line{border-bottom:1px solid #93a4bd;height:15px}.writing-lines i{border-bottom:1px solid #93a4bd;display:block;height:15px}.choices{display:flex;flex-wrap:wrap;gap:2px 9px;min-height:15px;padding-top:1px}.required{color:#a12b2b}</style></head><body><header class="document-header"><div class="organization">${escape(input.organization.brandName ?? input.organization.name)}</div></header>${recordHtml({ schema: input.schema, answers: {} })}</body></html>`;
  const browser = await puppeteer.launch({ headless: true });
  try { const page = await browser.newPage(); await page.setContent(html, { waitUntil: "networkidle0" }); return Buffer.from(await page.pdf({ format: "Letter", printBackground: true, displayHeaderFooter: true, footerTemplate: '<div style="font-family:Arial;font-size:7px;color:#64748b;width:100%;padding:0 11mm;text-align:right">Plantilla en blanco · Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>', headerTemplate: "<div></div>", margin: { top: "10mm", right: "11mm", bottom: "13mm", left: "11mm" } })); } finally { await browser.close(); }
}
