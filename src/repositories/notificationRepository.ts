import type { Queryable } from "../db/pool.js";

export async function recordSimulatedNotification(database: Queryable, input: { id: string; organizationId: string; appointmentId: string; recipient: string; templateCode: string; payload: Record<string, unknown> }): Promise<void> {
  await database.execute("INSERT INTO notification_logs (id, organization_id, appointment_id, channel, recipient, template_code, payload, delivery_status) VALUES (?, ?, ?, 'email', ?, ?, ?, 'simulated')", [input.id, input.organizationId, input.appointmentId, input.recipient, input.templateCode, JSON.stringify(input.payload)]);
}
