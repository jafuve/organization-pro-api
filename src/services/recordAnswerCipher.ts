import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "../middleware/errors.js";
import type { RecordAnswer } from "../types/records.js";

const prefix = "enc:v1:";

function key(): Buffer {
  const value = process.env.RECORDS_ENCRYPTION_KEY;
  if (!value) throw new AppError(500, "RECORD_ENCRYPTION_UNAVAILABLE", "Record encryption is not configured.");
  const result = Buffer.from(value, "base64");
  if (result.length !== 32) throw new AppError(500, "RECORD_ENCRYPTION_UNAVAILABLE", "Record encryption is not configured.");
  return result;
}

export function encryptRecordAnswer(value: RecordAnswer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return `${prefix}${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptRecordAnswer(value: RecordAnswer): RecordAnswer {
  if (typeof value !== "string" || !value.startsWith(prefix)) return value;
  const [, , ivValue, tagValue, encryptedValue] = value.split(":");
  if (!ivValue || !tagValue || !encryptedValue) throw new AppError(500, "RECORD_DECRYPTION_FAILED", "A sensitive record value cannot be decrypted.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(encryptedValue, "base64url")), decipher.final()]).toString("utf8")) as RecordAnswer;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(500, "RECORD_DECRYPTION_FAILED", "A sensitive record value cannot be decrypted.");
  }
}
