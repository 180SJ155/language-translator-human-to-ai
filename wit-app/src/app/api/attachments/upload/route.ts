import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirementAttachments, requirements} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {analyzeImage, isImageMimeType, VisionError} from "@/lib/ai/vision";
import {
  extractDocumentText,
  isDocumentMimeType,
} from "@/lib/ai/document-extract";
import {saveFile, getPublicUrl} from "@/lib/storage/local";
import {indexFromDocument} from "@/lib/knowledge/auto-indexer";

/** 图片类文件最大 20 MB */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** 文档类文件最大 50 MB */
const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

/** 前端允许的 MIME 类型白名单（与前端 accept 保持一致） */
const ALLOWED_MIME_TYPES = new Set([
  // 图片
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/tiff",
  // PDF
  "application/pdf",
  // Word
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  // Excel
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  // HTML
  "text/html",
  // Markdown（浏览器端可能上报 text/plain 或 text/markdown）
  "text/markdown",
  "text/x-markdown",
  "text/plain", // md 文件在部分系统上报为 text/plain，用扩展名二次校验
]);

/** 允许的文件扩展名（兜底校验） */
const ALLOWED_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "bmp",
  "tiff",
  "pdf",
  "docx",
  "doc",
  "xlsx",
  "xls",
  "html",
  "htm",
  "md",
  "markdown",
]);

// POST /api/attachments/upload
export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {error: "请求格式错误，需要 multipart/form-data"},
      {status: 400},
    );
  }

  const requirementId = formData.get("requirementId");
  const file = formData.get("file");

  if (!requirementId || typeof requirementId !== "string") {
    return NextResponse.json({error: "缺少 requirementId 参数"}, {status: 400});
  }
  if (!(file instanceof File)) {
    return NextResponse.json(
      {error: "缺少 file 参数，或上传的不是文件"},
      {status: 400},
    );
  }

  // ── 格式校验 ─────────────────────────────────────────
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const isAllowedMime = ALLOWED_MIME_TYPES.has(file.type.toLowerCase());
  const isAllowedExt = ALLOWED_EXTENSIONS.has(ext);

  if (!isAllowedMime && !isAllowedExt) {
    return NextResponse.json(
      {
        error: `不支持的文件格式：${file.type || ext}。支持的格式：图片（JPG/PNG/GIF/WebP）、PDF、Word（.docx）、Excel（.xlsx/.xls）、HTML、Markdown（.md）`,
      },
      {status: 415},
    );
  }

  // ── 文件大小校验（图片 20MB，文档 50MB） ─────────────
  const isImage = isImageMimeType(file.type);
  const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
  if (file.size > maxBytes) {
    const limitMB = maxBytes / 1024 / 1024;
    return NextResponse.json(
      {
        error: `文件大小超过限制（${isImage ? "图片" : "文档"}最大 ${limitMB} MB），当前文件：${(file.size / 1024 / 1024).toFixed(1)} MB`,
      },
      {status: 413},
    );
  }

  // 校验需求是否存在
  const [requirement] = await db
    .select({id: requirements.id})
    .from(requirements)
    .where(eq(requirements.id, requirementId));

  if (!requirement) {
    return NextResponse.json(
      {error: "需求不存在，requirementId 无效"},
      {status: 404},
    );
  }

  // ── 保存到本地磁盘 ───────────────────────────────────
  const storagePath = `${requirementId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const arrayBuffer = await file.arrayBuffer();

  try {
    await saveFile(storagePath, arrayBuffer);
  } catch (err) {
    console.error("[upload] saveFile failed:", err);
    return NextResponse.json(
      {error: `文件保存失败：${String(err)}`, kind: "system"},
      {status: 500},
    );
  }

  const publicUrl = getPublicUrl(storagePath);

  // ── 内容解析（图片 → 视觉解析，文档 → 文本提取）────────
  let visionAnalysis: Record<string, unknown> | null = null;
  let visionWarning: ReturnType<VisionError["toJSON"]> | null = null;

  if (isImage) {
    // 图片：转为 base64 data URL 传给视觉模型（内网环境下 AI 无法直接访问本地 URL）
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const dataUrl = `data:${file.type || "image/jpeg"};base64,${base64}`;
    try {
      const result = await analyzeImage(
        dataUrl,
        "这是一张产品需求相关的参考图片",
      );
      visionAnalysis = {description: result.description};
    } catch (err) {
      if (err instanceof VisionError) {
        visionWarning = err.toJSON();
        console.warn(
          `[vision] analyzeImage failed (kind=${err.kind}):`,
          err.message,
        );
      } else {
        visionWarning = {
          error: "视觉分析发生未知错误",
          kind: "system" as const,
        };
        console.error("[vision] unexpected error:", err);
      }
    }
  } else if (isDocumentMimeType(file.type, file.name)) {
    // 文档类：服务端文本提取
    try {
      const text = await extractDocumentText(arrayBuffer, file.type, file.name);
      if (text) {
        visionAnalysis = {description: text};
      } else {
        visionWarning = {
          error: "文档内容为空，无法提取文本",
          kind: "system" as const,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // 文本提取失败不阻断上传，仅记录警告
      visionWarning = {
        error: `文档文本提取失败：${msg}`,
        kind: "system" as const,
      };
      console.warn("[document-extract] failed:", msg);
    }
  }

  // ── 写入 DB ──────────────────────────────────────────
  const [attachment] = await db
    .insert(requirementAttachments)
    .values({
      requirementId,
      fileName: file.name,
      filePath: publicUrl,
      fileType: file.type || "application/octet-stream",
      visionAnalysis: visionAnalysis ?? undefined,
    })
    .returning();

  // ── 异步向量化写入知识库（不阻塞上传响应）─────────────
  const extractedText = visionAnalysis?.description as string | undefined;
  if (extractedText) {
    // Resolve projectId from the requirement
    const [req] = await db
      .select({projectId: requirements.projectId})
      .from(requirements)
      .where(eq(requirements.id, requirementId));

    if (req?.projectId) {
      indexFromDocument(
        req.projectId,
        file.name,
        extractedText,
        file.type || "application/octet-stream",
        publicUrl,
      ).catch((err) =>
        console.warn("[upload] knowledge indexing failed (non-blocking):", err),
      );
    }
  }

  return NextResponse.json(
    {
      id: attachment.id,
      publicUrl,
      fileType: file.type,
      fileName: file.name,
      visionAnalysis: visionAnalysis
        ? (visionAnalysis.description as string)
        : null,
      ...(visionWarning && {visionWarning}),
    },
    {status: 201},
  );
}
