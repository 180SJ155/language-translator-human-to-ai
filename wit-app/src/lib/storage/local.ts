import path from "path";
import fs from "fs/promises";

function getUploadsDir(): string {
  return process.env.UPLOADS_DIR ?? path.join(process.cwd(), "uploads");
}

/**
 * Save a file to the local uploads directory.
 * storagePath is a relative path like "req-id/timestamp-random.ext"
 */
export async function saveFile(
  storagePath: string,
  data: ArrayBuffer,
): Promise<void> {
  const fullPath = path.join(getUploadsDir(), storagePath);
  await fs.mkdir(path.dirname(fullPath), {recursive: true});
  await fs.writeFile(fullPath, Buffer.from(data));
}

/**
 * Read a file from the local uploads directory.
 */
export async function readFile(storagePath: string): Promise<Buffer> {
  const fullPath = path.join(getUploadsDir(), storagePath);
  return fs.readFile(fullPath);
}

/**
 * Delete a file from the local uploads directory. Ignores missing files.
 */
export async function deleteFile(storagePath: string): Promise<void> {
  try {
    await fs.unlink(path.join(getUploadsDir(), storagePath));
  } catch {
    // Ignore if file doesn't exist
  }
}

/**
 * Build the public URL for a stored file.
 * Uses NEXTAUTH_URL (already set in production .env) as the base.
 * Falls back to NEXT_PUBLIC_APP_URL or localhost for development.
 */
export function getPublicUrl(storagePath: string): string {
  const base =
    process.env.NEXTAUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/api/uploads/${storagePath}`;
}
