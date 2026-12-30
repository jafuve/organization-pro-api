import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { AppError } from "../middleware/errors.js";
import type { Environment } from "../config/env.js";
export interface PrivateStorage {
  read(key: string): Promise<Buffer>;
  put(key: string, data: Buffer, mime: string): Promise<void>;
  remove(key: string): Promise<void>;
}
export function createPrivateStorage(env: Environment): PrivateStorage {
  if (
    !env.STORAGE_ENDPOINT ||
    !env.STORAGE_BUCKET ||
    !env.STORAGE_ACCESS_KEY ||
    !env.STORAGE_SECRET_KEY
  )
    throw new AppError(
      503,
      "STORAGE_NOT_CONFIGURED",
      "Falta configurar el almacenamiento privado de imágenes en la API.",
    );
  const client = new S3Client({
    endpoint: env.STORAGE_ENDPOINT,
    region: env.STORAGE_REGION ?? "auto",
    forcePathStyle: (env.STORAGE_REGION ?? "auto") !== "auto",
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 2,
    requestHandler: {
      connectionTimeout: 3000,
      requestTimeout: 8000,
      throwOnRequestTimeout: true,
    },
    credentials: {
      accessKeyId: env.STORAGE_ACCESS_KEY,
      secretAccessKey: env.STORAGE_SECRET_KEY,
    },
  });
  const Bucket = env.STORAGE_BUCKET;
  return {
    async read(Key) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket, Key }));
        if (!result.Body)
          throw new AppError(
            404,
            "FILE_NOT_FOUND",
            "No se encontró el archivo.",
          );
        return Buffer.from(await result.Body.transformToByteArray());
      } catch (error) {
        if (["NoSuchKey", "NotFound"].includes((error as Error).name))
          throw new AppError(
            404,
            "FILE_NOT_FOUND",
            "No se encontró el archivo.",
          );
        throw error;
      }
    },
    async put(Key, Body, ContentType) {
      await client.send(
        new PutObjectCommand({ Bucket, Key, Body, ContentType }),
      );
    },
    async remove(Key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key }));
    },
  };
}
