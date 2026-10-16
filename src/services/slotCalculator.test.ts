import { describe, expect, it } from "vitest";
import { slotStartsBetween } from "./slotCalculator.js";

describe("slotStartsBetween", () => {
  it("creates every fifteen-minute lock for a one-hour appointment", () => {
    expect(slotStartsBetween(new Date("2026-10-01T15:00:00Z"), new Date("2026-10-01T16:00:00Z"))).toEqual([
      "2026-10-01 15:00:00", "2026-10-01 15:15:00", "2026-10-01 15:30:00", "2026-10-01 15:45:00"
    ]);
  });
  it("rejects a start time outside the booking grid", () => {
    expect(() => slotStartsBetween(new Date("2026-10-01T15:05:00Z"), new Date("2026-10-01T16:05:00Z"))).toThrow("15-minute boundary");
  });
  it("rejects inverted ranges", () => {
    expect(() => slotStartsBetween(new Date("2026-10-01T16:00:00Z"), new Date("2026-10-01T15:00:00Z"))).toThrow("End time");
  });
});
