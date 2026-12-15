import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { decryptRecordAnswer, encryptRecordAnswer } from "./recordAnswerCipher.js";

const originalKey = process.env.RECORDS_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) delete process.env.RECORDS_ENCRYPTION_KEY;
  else process.env.RECORDS_ENCRYPTION_KEY = originalKey;
});

describe("record answer cipher", () => {
  it("round-trips sensitive answer values without retaining plaintext", () => {
    process.env.RECORDS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const encrypted = encryptRecordAnswer(["wifi", "router"]);

    expect(encrypted).toMatch(/^enc:v1:/);
    expect(encrypted).not.toContain("wifi");
    expect(decryptRecordAnswer(encrypted)).toEqual(["wifi", "router"]);
  });
});
