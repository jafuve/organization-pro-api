export const SLOT_MINUTES = 15;

export function toSqlDate(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export function slotStartsBetween(startsAt: Date, endsAt: Date): string[] {
  if (startsAt >= endsAt) throw new RangeError("End time must be after start time.");
  if (startsAt.getUTCMinutes() % SLOT_MINUTES !== 0 || startsAt.getUTCSeconds() !== 0 || startsAt.getUTCMilliseconds() !== 0) throw new RangeError("Appointments must start on a 15-minute boundary.");
  const slots: string[] = [];
  for (let point = startsAt.getTime(); point < endsAt.getTime(); point += SLOT_MINUTES * 60_000) slots.push(toSqlDate(new Date(point)));
  return slots;
}
