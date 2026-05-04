import {NextResponse} from "next/server";
import {createClient as createSupabaseAnon} from "@/lib/supabase/server";
import {createClient as createSupabaseClient} from "@supabase/supabase-js";
import {db} from "@/lib/db";
import {requirementAttachments, requirements} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {analyzeImage, isImageMimeType, VisionError} from "@/lib/ai/vision";

const BUCKET = "requirement-attachments";
/** 单文件最大 20 MB */
const MAX_FILE_BYTES = 20 * 1024 * 1024;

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
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      {
        error: `文件大小超过限制（最大 20 MB），当前文件：${(file.size / 1024 / 1024).toFixed(1)} MB`,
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

  // ── 上传到 Supabase Storage ─────────────────────────
  // 使用 Service Role Key 绕过 RLS，仅在服务端 API 路由中使用
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    return NextResponse.json(
      {error: "SUPABASE_SERVICE_ROLE_KEY 未配置，无法上传文件", kind: "config"},
      {status: 500},
    );
  }
  const supabase = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceRoleKey,
  );
  void createSupabaseAnon; // suppress unused import warning
  const ext = file.name.split(".").pop() ?? "bin";
  const storagePath = `${requirementId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

  const arrayBuffer = await file.arrayBuffer();
  const {error: uploadError} = await supabase.storage
    .from(BUCKET)
    .upload(storagePath, arrayBuffer, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });

  if (uploadError) {
    const msg = uploadError.message ?? "";
    const msgLower = msg.toLowerCase();

    // 配置类错误：鉴权失败 或 Bucket 不存在（需要在 Supabase 控制台手动创建）
    const isConfigError =
      msgLower.includes("jwt") ||
      msgLower.includes("unauthorized") ||
      msgLower.includes("invalid api key") ||
      msgLower.includes("bucket not found") ||
      msgLower.includes("no such bucket") ||
      msgLower.includes("row-level security") ||
      msgLower.includes("violates row-level");

    if (isConfigError) {
      const hint = msgLower.includes("bucket")
        ? `Supabase Storage Bucket "${BUCKET}" 不存在，请在 Supabase 控制台 → Storage 中创建该 Bucket 并设为公开`
        : msgLower.includes("row-level security") ||
            msgLower.includes("violates row-level")
          ? `Supabase Storage RLS 策略拒绝写入，请在 Supabase 控制台 → Storage → Policies 中为 Bucket "${BUCKET}" 添加允许 service_role 上传的策略`
          : "Supabase Storage 鉴权失败：请检查 SUPABASE_SERVICE_ROLE_KEY 配置";
      return NextResponse.json(
        {error: hint, kind: "config", detail: msg},
        {status: 500},
      );
    }
    return NextResponse.json(
      {error: `文件上传失败：${msg}`, kind: "system"},
      {status: 500},
    );
  }

  // 获取公开 URL
  const {data: urlData} = supabase.storage
    .from(BUCKET)
    .getPublicUrl(storagePath);
  const publicUrl = urlData.publicUrl;

  // ── Qwen-VL 视觉分析（仅限图片）──────────────────────
  let visionAnalysis: Record<string, unknown> | null = null;
  let visionWarning: ReturnType<VisionError["toJSON"]> | null = null;

  if (isImageMimeType(file.type)) {
    try {
      const result = await analyzeImage(
        publicUrl,
        "这是一张产品需求相关的参考图片",
      );
      visionAnalysis = {description: result.description};
    } catch (err) {
      if (err instanceof VisionError) {
        // 不因视觉分析失败而阻断整个上传流程
        // 将错误信息返回给前端，让用户知晓具体原因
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

  return NextResponse.json(
    {
      id: attachment.id,
      publicUrl,
      fileType: file.type,
      fileName: file.name,
      visionAnalysis: visionAnalysis
        ? (visionAnalysis.description as string)
        : null,
      // visionWarning 仅在分析失败时存在，前端可据此显示提示
      ...(visionWarning && {visionWarning}),
    },
    {status: 201},
  );
}
