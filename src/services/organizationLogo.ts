import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { getDatabasePool, withTransaction } from "../db/pool.js";
import { AppError } from "../middleware/errors.js";
import {
  lockLogoVersion,
  updateOrganization,
} from "../repositories/organizationRepository.js";
import type { PrivateStorage } from "./privateStorage.js";

type Storage = () => PrivateStorage;
const filename = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/;
export function logoVersion(value: string | null) {
  return value && filename.test(value)
    ? value
    : value?.startsWith("data:image/")
      ? "legacy"
      : null;
}
function key(organizationId: string, version: string) {
  if (!filename.test(version) || !/^[a-f0-9-]{36}$/i.test(organizationId))
    throw new AppError(404, "LOGO_NOT_FOUND", "No se encontró el logo.");
  return `organizations/${organizationId}/logos/${version}`;
}

export async function normalizeLogo(buffer: Buffer) {
  try {
    const image = sharp(buffer, { limitInputPixels: 25_000_000 });
    const meta = await image.metadata();
    if (
      !["png", "jpeg", "webp"].includes(meta.format ?? "") ||
      (meta.pages ?? 1) > 1
    )
      throw new Error("Unsupported image");
    return await image
      .rotate()
      .resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    throw new AppError(
      422,
      "INVALID_LOGO",
      "Seleccioná una imagen PNG, JPG o WebP válida y sin animación.",
    );
  }
}

export async function readLogo(
  storage: Storage,
  organizationId: string,
  version: string,
) {
  // Old installations may still have a data URI until the next replacement.
  if (/^data:image\/(png|jpeg|webp);base64,/.test(version))
    return normalizeLogo(
      Buffer.from(version.slice(version.indexOf(",") + 1), "base64"),
    );
  const path = key(organizationId, version);
  try {
    return await storage().read(path);
  } catch (e) {
    throw storageError(e);
  }
}

function storageError(error: unknown) {
  return error instanceof AppError
    ? error
    : new AppError(
        502,
        "STORAGE_UNAVAILABLE",
        "No se pudo acceder al almacenamiento de imágenes.",
      );
}
async function cleanup(bucket: PrivateStorage, path: string) {
  await bucket
    .remove(path)
    .catch(() => console.warn("No se pudo eliminar el logo anterior.", path));
}

export async function replaceLogo(
  storage: Storage,
  organizationId: string,
  file: Buffer | null,
  settings: Omit<Parameters<typeof updateOrganization>[2], "logoVersion"> = {},
) {
  const version = file ? randomUUID() + ".png" : null;
  const path = version && key(organizationId, version);
  const bucket = storage();
  if (file && path) {
    const bytes = await normalizeLogo(file);
    try {
      await bucket.put(path, bytes, "image/png");
    } catch (e) {
      throw storageError(e);
    }
  }
  let previous: string | null;
  try {
    previous = await withTransaction(getDatabasePool(), async (db) => {
      const old = await lockLogoVersion(db, organizationId);
      if (old === undefined)
        throw new AppError(
          404,
          "ORGANIZATION_NOT_FOUND",
          "No se encontró la empresa.",
        );
      await updateOrganization(db, organizationId, {
        ...settings,
        logoVersion: version,
      });
      return old;
    });
  } catch (e) {
    if (path) await cleanup(bucket, path);
    throw e;
  }
  if (previous && filename.test(previous))
    await cleanup(bucket, key(organizationId, previous));
  return version;
}
