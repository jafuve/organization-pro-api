import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { readLogo, replaceLogo, logoVersion } from "./organizationLogo.js";
import { createPrivateStorage } from "./privateStorage.js";
import type { Environment } from "../config/env.js";

vi.mock("../db/pool.js", () => ({
  getDatabasePool: () => ({}),
  withTransaction: async () => {
    throw new Error("database unavailable");
  },
}));

const id = randomUUID();
const image = () =>
  sharp({ create: { width: 4, height: 3, channels: 3, background: "#222" } })
    .webp()
    .toBuffer();

describe("organization logos", () => {
  it("returns a configuration error without bucket credentials", () => {
    expect(() => createPrivateStorage({} as Environment)).toThrow(
      expect.objectContaining({ code: "STORAGE_NOT_CONFIGURED" }),
    );
  });
  it("does not send arbitrary paths to object storage", async () => {
    const storage = vi.fn();
    await expect(readLogo(storage, id, "../other.png")).rejects.toMatchObject({
      code: "LOGO_NOT_FOUND",
    });
    expect(storage).not.toHaveBeenCalled();
  });
  it("can still display legacy data without including it in the version", async () => {
    const legacy =
      "data:image/webp;base64," + (await image()).toString("base64");
    expect(logoVersion(legacy)).toBe("legacy");
    const bytes = await readLogo(vi.fn(), id, legacy);
    expect((await sharp(bytes).metadata()).format).toBe("png");
  });
  it("cleans up a new upload when the database transaction fails", async () => {
    const bucket = {
      put: vi.fn().mockResolvedValue(undefined),
      read: vi.fn(),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    await expect(replaceLogo(() => bucket, id, await image())).rejects.toThrow(
      "database unavailable",
    );
    expect(bucket.remove).toHaveBeenCalledWith(bucket.put.mock.calls[0][0]);
  });
});
