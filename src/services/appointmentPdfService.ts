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

function dateTime(value: string): string {
  return new Intl.DateTimeFormat("es-GT", { dateStyle: "long", timeStyle: "short" }).format(new Date(value));
}

function answerValue(answer: RecordAnswer | undefined, field: RecordTemplateField): string | undefined {
  if (answer === null || answer === undefined || answer === "") return undefined;
  const label = (value: string) => field.options.find((option) => option.id === value)?.label ?? value;
  if (Array.isArray(answer)) return answer.map(label).join(", ");
  if (typeof answer === "boolean") return answer ? "Sí" : "No";
  return field.fieldType === "single_select" ? label(String(answer)) : String(answer);
}

function blankField(field: RecordTemplateField): string {
  if (field.fieldType === "boolean") return '<div class="choices"><span>□ Sí</span><span>□ No</span></div>';
  if (field.fieldType === "single_select" || field.fieldType === "multi_select") return `<div class="choices">${field.options.map((option) => `<span>□ ${escape(option.label)}</span>`).join("")}</div>`;
  if (field.fieldType === "long_text") return '<div class="writing-lines"><i></i><i></i><i></i><i></i></div>';
  return '<div class="writing-line"></div>';
}

function fieldHtml(field: RecordTemplateField, answers: Record<string, RecordAnswer>): string {
  const answer = answerValue(answers[field.key], field);
  return `<div class="field ${field.fieldType === "long_text" || field.columnSpan > 6 ? "wide" : ""}">
    <div class="label">${escape(field.label)}${field.required ? '<span class="required"> *</span>' : ""}</div>
    ${answer ? `<div class="answer">${escape(answer)}</div>` : blankField(field)}
  </div>`;
}

function recordHtml(record: PrintableRecord, index: number): string {
  return `<article class="record${index ? " page-break" : ""}">
    <div class="record-heading"><span>Ficha clínica</span><h2>${escape(record.schema.templateName)}</h2>${record.status === "draft" ? '<em>Borrador</em>' : ""}</div>
    ${record.schema.sections.map((section) => `<section class="record-section"><h3>${escape(section.title)}</h3><div class="fields">${section.fields.map((field) => fieldHtml(field, record.answers)).join("")}</div></section>`).join("")}
  </article>`;
}

export async function renderAppointmentPdf(
  input: { organization: Organization; appointment: Appointment; customer: Customer; profiles: PrintableRecord[]; records: PrintableRecord[] },
): Promise<Buffer> {
  const { organization, appointment, customer, profiles, records } = input;
  const patient = [
    ["Paciente", `${customer.firstName} ${customer.lastName}`], ["Código", customer.customerNumber],
    ["Fecha de nacimiento", customer.birthDate ?? ""], ["Género", customer.gender ?? ""],
    ["Teléfono", customer.phone ?? ""], ["Correo", customer.email ?? ""], ["Dirección", customer.address ?? ""],
  ];
  const allRecords = [...profiles, ...records];
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
    @page { size: Letter; margin: 16mm 14mm 18mm; }
    * { box-sizing: border-box; } body { color:#172033; font-family: Arial, Helvetica, sans-serif; font-size:10pt; line-height:1.4; }
    .document-header { border-bottom:2px solid #273c75; padding-bottom:12px; margin-bottom:16px; } .organization { color:#273c75; font-size:18pt; font-weight:700; } .document-title { margin:3px 0 0; color:#53637f; font-size:10pt; text-transform:uppercase; letter-spacing:.09em; }
    .appointment { display:grid; grid-template-columns:1fr 1fr; gap:6px 20px; border:1px solid #d6deea; background:#f7f9fc; padding:11px 13px; margin-bottom:16px; } .meta-label,.label { color:#566780; font-size:8.5pt; font-weight:700; } .meta-value { font-size:10pt; font-weight:600; }
    .patient { border:1px solid #d6deea; margin-bottom:18px; page-break-inside:avoid; } .patient h2,.record-heading h2 { margin:0; } .patient h2 { background:#f3f6fb; border-bottom:1px solid #d6deea; font-size:12pt; padding:9px 12px; } .patient-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px 22px; padding:12px; }
    .record { page-break-inside:avoid; } .page-break { break-before:page; page-break-before:always; } .record-heading { border-bottom:2px solid #273c75; margin:0 0 15px; padding:0 0 8px; position:relative; } .record-heading span { color:#566780; display:block; font-size:8.5pt; font-weight:700; text-transform:uppercase; letter-spacing:.08em; } .record-heading h2 { font-size:16pt; } .record-heading em { color:#9a5a05; font-size:9pt; font-style:normal; font-weight:700; position:absolute; right:0; top:6px; }
    .record-section { border:1px solid #d6deea; margin:0 0 12px; page-break-inside:avoid; } .record-section h3 { background:#f3f6fb; border-bottom:1px solid #d6deea; font-size:11pt; margin:0; padding:8px 10px; } .fields { display:grid; gap:12px 18px; grid-template-columns:1fr 1fr; padding:12px 10px; } .wide { grid-column:1 / -1; } .answer { border-bottom:1px solid #93a4bd; min-height:22px; padding:3px 1px; white-space:pre-wrap; } .writing-line { border-bottom:1px solid #93a4bd; height:22px; } .writing-lines i { border-bottom:1px solid #c0cada; display:block; height:22px; } .choices { display:flex; flex-wrap:wrap; gap:6px 18px; min-height:22px; padding-top:3px; } .required { color:#a12b2b; }
  </style></head><body>
    <header class="document-header"><div class="organization">${escape(organization.brandName ?? organization.name)}</div><p class="document-title">Expediente clínico de cita</p></header>
    <section class="appointment"><div><div class="meta-label">Servicio</div><div class="meta-value">${escape(appointment.serviceName)}</div></div><div><div class="meta-label">Profesional</div><div class="meta-value">${escape(appointment.professionalName)}</div></div><div><div class="meta-label">Fecha y hora</div><div class="meta-value">${escape(dateTime(appointment.startsAt))}</div></div><div><div class="meta-label">Duración</div><div class="meta-value">${appointment.durationMinutes} minutos</div></div></section>
    <section class="patient"><h2>Información del paciente</h2><div class="patient-grid">${patient.map(([label, value]) => `<div><div class="meta-label">${escape(label)}</div><div class="meta-value">${escape(value || "____________________________")}</div></div>`).join("")}</div></section>
    ${allRecords.length ? allRecords.map((record, index) => recordHtml(record, index)).join("") : '<p>No hay fichas configuradas para esta cita.</p>'}
  </body></html>`;
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    return Buffer.from(await page.pdf({ format: "Letter", printBackground: true, displayHeaderFooter: true, footerTemplate: '<div style="font-family:Arial;font-size:8px;color:#64748b;width:100%;padding:0 14mm;text-align:right">Expediente clínico · Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>', headerTemplate: "<div></div>", margin: { top: "16mm", right: "14mm", bottom: "18mm", left: "14mm" } }));
  } finally { await browser.close(); }
}
