import {NextResponse} from "next/server";
import path from "path";
import fs from "fs/promises";

const UPLOADS_DIR =
  process.env.UPLOADS_DIR ?? path.join(process.cwd(), "uploads");

const MIME_MAP: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tiff: "image/tiff",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  doc: "application/msword",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  html: "text/html",
  htm: "text/html",
  md: "text/markdown",
};

// GET /api/uploads/[...path] — serve uploaded files from local disk
export async function GET(
  _request: Request,
  {params}: {params: Promise<{path: string[]}>},
) {
  const {path: segments} = await params;

  // Prevent directory traversal attacks
  const joined = segments.join("/");
  const normalized = path.normalize(joined).replace(/\\/g, "/");
  if (normalized.includes("..") || path.isAbsolute(normalized)) {
    return NextResponse.json({error: "Invalid path"}, {status: 400});
  }

  const fullPath = path.join(UPLOADS_DIR, normalized);
  const resolved = path.resolve(fullPath);
  const uploadsResolved = path.resolve(UPLOADS_DIR);

  // Double-check resolved path stays within the uploads directory
  if (!resolved.startsWith(uploadsResolved + path.sep)) {
    return NextResponse.json({error: "Access denied"}, {status: 403});
  }

  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved).slice(1).toLowerCase();
    const contentType = MIME_MAP[ext] ?? "application/octet-stream";

    return new Response(data, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({error: "File not found"}, {status: 404});
  }
}
