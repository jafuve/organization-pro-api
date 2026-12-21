import type { RowDataPacket } from "mysql2";
import type { Queryable } from "../db/pool.js";

export type AppointmentStatus = "pending_confirmation" | "confirmed" | "cancelled" | "completed" | "no_show";
export type Appointment = { id: string; locationId: string; customerId: string; customerName: string; professionalId: string; professionalName: string; serviceId: string | null; serviceName: string; durationMinutes: number; price: number; status: AppointmentStatus; startsAt: string; endsAt: string; bookingSource: "staff" | "public"; notes: string | null };
export type AppointmentService = { id: string; name: string; durationMinutes: number; price: number };
export type AppointmentOverview = { upcoming: number; needsClosure: number; completedToday: number; noShowToday: number };
export type AppointmentEvent = { id: string; eventType: string; payload: Record<string, unknown>; createdAt: string; actorName: string | null };
export type AppointmentPage = { appointments: Appointment[]; total: number };

export async function getAppointmentOverview(database: Queryable, organizationId: string, professionalId?: string): Promise<AppointmentOverview> {
  const [rows] = await database.execute<(RowDataPacket & AppointmentOverview)[]>(
    `SELECT
       SUM(CASE WHEN status IN ('confirmed', 'pending_confirmation') AND starts_at > UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS upcoming,
       SUM(CASE WHEN status IN ('confirmed', 'pending_confirmation') AND ends_at < UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS needsClosure,
       SUM(CASE WHEN status = 'completed' AND DATE(ends_at) = UTC_DATE() THEN 1 ELSE 0 END) AS completedToday,
       SUM(CASE WHEN status = 'no_show' AND DATE(ends_at) = UTC_DATE() THEN 1 ELSE 0 END) AS noShowToday
       FROM appointments WHERE organization_id = ? AND (? IS NULL OR professional_id = ?)`, [organizationId, professionalId ?? null, professionalId ?? null]
  );
  const row = rows[0];
  return { upcoming: Number(row?.upcoming ?? 0), needsClosure: Number(row?.needsClosure ?? 0), completedToday: Number(row?.completedToday ?? 0), noShowToday: Number(row?.noShowToday ?? 0) };
}

export async function listOpenAppointments(database: Queryable, organizationId: string, professionalId?: string): Promise<Appointment[]> {
  const [rows] = await database.execute<(RowDataPacket & Appointment)[]>(
    `SELECT a.id, a.location_id AS locationId, a.customer_id AS customerId, CONCAT(c.first_name, ' ', c.last_name) AS customerName,
            a.professional_id AS professionalId, p.display_name AS professionalName, a.service_id AS serviceId,
            a.service_name_snapshot AS serviceName, a.duration_minutes_snapshot AS durationMinutes,
            a.price_snapshot AS price, a.status, a.starts_at AS startsAt, a.ends_at AS endsAt,
            a.booking_source AS bookingSource, a.notes
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN professionals p ON p.id = a.professional_id
      WHERE a.organization_id = ? AND a.status IN ('pending_confirmation', 'confirmed')
        AND (? IS NULL OR a.professional_id = ?)
      ORDER BY a.starts_at ASC LIMIT 20`,
    [organizationId, professionalId ?? null, professionalId ?? null],
  );
  return rows;
}

export async function listDashboardAppointments(
  database: Queryable,
  organizationId: string,
  pagination: { limit: number; offset: number },
  professionalId?: string,
): Promise<AppointmentPage> {
  const filter = "a.organization_id = ? AND (? IS NULL OR a.professional_id = ?)";
  const parameters = [organizationId, professionalId ?? null, professionalId ?? null];
  const [rows] = await database.execute<(RowDataPacket & Appointment)[]>(
    `SELECT a.id, a.location_id AS locationId, a.customer_id AS customerId, CONCAT(c.first_name, ' ', c.last_name) AS customerName,
            a.professional_id AS professionalId, p.display_name AS professionalName, a.service_id AS serviceId,
            a.service_name_snapshot AS serviceName, a.duration_minutes_snapshot AS durationMinutes,
            a.price_snapshot AS price, a.status, a.starts_at AS startsAt, a.ends_at AS endsAt,
            a.booking_source AS bookingSource, a.notes
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN professionals p ON p.id = a.professional_id
      WHERE ${filter}
      ORDER BY a.starts_at DESC
      LIMIT ? OFFSET ?`,
    [...parameters, pagination.limit, pagination.offset],
  );
  const [counts] = await database.execute<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM appointments a WHERE ${filter}`,
    parameters,
  );
  return { appointments: rows, total: Number(counts[0]?.total ?? 0) };
}

export async function findEligibleService(database: Queryable, organizationId: string, professionalId: string, serviceId: string): Promise<AppointmentService | undefined> {
  const [rows] = await database.execute<(RowDataPacket & AppointmentService)[]>(
    `SELECT s.id, s.name, COALESCE(ps.duration_minutes, s.duration_minutes) AS durationMinutes,
            COALESCE(ps.price, s.price) AS price
       FROM services s JOIN professional_services ps ON ps.service_id = s.id
       JOIN professionals p ON p.id = ps.professional_id
      WHERE s.id = ? AND p.id = ? AND s.organization_id = ? AND p.organization_id = ? AND s.active = TRUE AND p.active = TRUE`,
    [serviceId, professionalId, organizationId, organizationId]
  );
  return rows[0];
}

export async function listAppointments(database: Queryable, organizationId: string, from: string, to: string, locationId?: string, professionalId?: string): Promise<Appointment[]> {
  const [rows] = await database.execute<(RowDataPacket & Appointment)[]>(
    `SELECT a.id, a.location_id AS locationId, a.customer_id AS customerId, CONCAT(c.first_name, ' ', c.last_name) AS customerName,
            a.professional_id AS professionalId, p.display_name AS professionalName, a.service_id AS serviceId,
            a.service_name_snapshot AS serviceName, a.duration_minutes_snapshot AS durationMinutes,
            a.price_snapshot AS price, a.status, a.starts_at AS startsAt, a.ends_at AS endsAt,
            a.booking_source AS bookingSource, a.notes
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN professionals p ON p.id = a.professional_id
      WHERE a.organization_id = ? AND a.starts_at < ? AND a.ends_at > ? AND (? IS NULL OR a.location_id = ?) AND (? IS NULL OR a.professional_id = ?)
      ORDER BY a.starts_at`, [organizationId, to, from, locationId ?? null, locationId ?? null, professionalId ?? null, professionalId ?? null]
  );
  return rows;
}

export async function findAppointmentForUpdate(database: Queryable, organizationId: string, id: string): Promise<Appointment | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Appointment)[]>(
    `SELECT a.id, a.location_id AS locationId, a.customer_id AS customerId, CONCAT(c.first_name, ' ', c.last_name) AS customerName,
            a.professional_id AS professionalId, p.display_name AS professionalName, a.service_id AS serviceId,
            a.service_name_snapshot AS serviceName, a.duration_minutes_snapshot AS durationMinutes,
            a.price_snapshot AS price, a.status, a.starts_at AS startsAt, a.ends_at AS endsAt,
            a.booking_source AS bookingSource, a.notes
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN professionals p ON p.id = a.professional_id
      WHERE a.organization_id = ? AND a.id = ? FOR UPDATE`, [organizationId, id]
  );
  return rows[0];
}

export async function findAppointment(database: Queryable, organizationId: string, id: string): Promise<Appointment | undefined> {
  const [rows] = await database.execute<(RowDataPacket & Appointment)[]>(
    `SELECT a.id, a.location_id AS locationId, a.customer_id AS customerId, CONCAT(c.first_name, ' ', c.last_name) AS customerName,
            a.professional_id AS professionalId, p.display_name AS professionalName, a.service_id AS serviceId,
            a.service_name_snapshot AS serviceName, a.duration_minutes_snapshot AS durationMinutes,
            a.price_snapshot AS price, a.status, a.starts_at AS startsAt, a.ends_at AS endsAt,
            a.booking_source AS bookingSource, a.notes
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN professionals p ON p.id = a.professional_id
      WHERE a.organization_id = ? AND a.id = ?`, [organizationId, id]
  );
  return rows[0];
}

export async function listAppointmentsForCustomer(database: Queryable, organizationId: string, customerId: string): Promise<Appointment[]> {
  const [rows] = await database.execute<(RowDataPacket & Appointment)[]>(
    `SELECT a.id, a.location_id AS locationId, a.customer_id AS customerId, CONCAT(c.first_name, ' ', c.last_name) AS customerName,
            a.professional_id AS professionalId, p.display_name AS professionalName, a.service_id AS serviceId,
            a.service_name_snapshot AS serviceName, a.duration_minutes_snapshot AS durationMinutes,
            a.price_snapshot AS price, a.status, a.starts_at AS startsAt, a.ends_at AS endsAt,
            a.booking_source AS bookingSource, a.notes
       FROM appointments a JOIN customers c ON c.id = a.customer_id JOIN professionals p ON p.id = a.professional_id
      WHERE a.organization_id = ? AND a.customer_id = ? ORDER BY a.starts_at DESC`, [organizationId, customerId]
  );
  return rows;
}

export async function insertAppointment(database: Queryable, input: Omit<Appointment, "customerName" | "professionalName"> & { organizationId: string; createdByUserId: string | null }): Promise<void> {
  await database.execute(
    `INSERT INTO appointments (id, organization_id, location_id, customer_id, professional_id, service_id, status, starts_at, ends_at,
       service_name_snapshot, duration_minutes_snapshot, price_snapshot, booking_source, notes, created_by_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.id, input.organizationId, input.locationId, input.customerId, input.professionalId, input.serviceId, input.status, input.startsAt, input.endsAt, input.serviceName, input.durationMinutes, input.price, input.bookingSource, input.notes, input.createdByUserId]
  );
}

export async function replaceSlotLocks(database: Queryable, appointmentId: string, professionalId: string, slots: string[]): Promise<void> {
  await database.execute("DELETE FROM appointment_slot_locks WHERE appointment_id = ?", [appointmentId]);
  for (const slot of slots) await database.execute("INSERT INTO appointment_slot_locks (appointment_id, professional_id, slot_starts_at) VALUES (?, ?, ?)", [appointmentId, professionalId, slot]);
}

export async function updateAppointmentSchedule(database: Queryable, id: string, professionalId: string, startsAt: string, endsAt: string): Promise<void> {
  await database.execute("UPDATE appointments SET professional_id = ?, starts_at = ?, ends_at = ? WHERE id = ?", [professionalId, startsAt, endsAt, id]);
}

export async function updateAppointmentStatus(database: Queryable, id: string, status: AppointmentStatus): Promise<void> {
  await database.execute("UPDATE appointments SET status = ?, cancelled_at = CASE WHEN ? = 'cancelled' THEN UTC_TIMESTAMP() ELSE cancelled_at END WHERE id = ?", [status, status, id]);
}

export async function insertEvent(database: Queryable, input: { id: string; appointmentId: string; actorUserId: string | null; eventType: string; payload: Record<string, unknown> }): Promise<void> {
  await database.execute("INSERT INTO appointment_events (id, appointment_id, actor_user_id, event_type, payload) VALUES (?, ?, ?, ?, ?)", [input.id, input.appointmentId, input.actorUserId, input.eventType, JSON.stringify(input.payload)]);
}

export async function listAppointmentEvents(database: Queryable, organizationId: string, appointmentId: string): Promise<AppointmentEvent[]> {
  const [rows] = await database.execute<(RowDataPacket & Omit<AppointmentEvent, "payload"> & { payload: string | Record<string, unknown> })[]>(
    `SELECT e.id, e.event_type AS eventType, e.payload,
            DATE_FORMAT(e.created_at, '%Y-%m-%dT%H:%i:%s') AS createdAt, u.full_name AS actorName
       FROM appointment_events e JOIN appointments a ON a.id = e.appointment_id
       LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE a.organization_id = ? AND e.appointment_id = ? ORDER BY e.created_at DESC`, [organizationId, appointmentId]
  );
  return rows.map((row) => ({ ...row, payload: typeof row.payload === "string" ? JSON.parse(row.payload) as Record<string, unknown> : row.payload }));
}

export async function hasBlock(database: Queryable, organizationId: string, professionalId: string, locationId: string, startsAt: string, endsAt: string): Promise<boolean> {
  const [rows] = await database.execute<RowDataPacket[]>(
    `SELECT id FROM availability_blocks WHERE organization_id = ? AND starts_at < ? AND ends_at > ?
      AND (professional_id IS NULL OR professional_id = ?) AND (location_id IS NULL OR location_id = ?) LIMIT 1`,
    [organizationId, endsAt, startsAt, professionalId, locationId]
  );
  return rows.length > 0;
}
