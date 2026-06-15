import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {projects, knowledgeEntries} from "@/lib/db/schema";
import {eq, desc, sql} from "drizzle-orm";
import {indexFromDocument} from "@/lib/knowledge/auto-indexer";
import {
  extractDocumentText,
  isDocumentMimeType,
} from "@/lib/ai/document-extract";
import {analyzeImage, isImageMimeType} from "@/lib/ai/vision";
import {saveFile, getPublicUrl} from "@/lib/storage/local";

// GET /api/projects/[id]/knowledge — get knowledge stats for a project
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [project] = await db
    .select({id: projects.id, name: projects.name})
    .from(projects)
    .where(eq(projects.id, id));

  if (!project) {
    return NextResponse.json({error: "project not found"}, {status: 404});
  }

  const stats = await db
    .select({
      sourceType: knowledgeEntries.sourceType,
      count: sql<number>`count(*)::int`,
    })
    .from(knowledgeEntries)
    .where(eq(knowledgeEntries.projectId, id))
    .groupBy(knowledgeEntries.sourceType);

  const total = stats.reduce((sum, s) => sum + s.count, 0);

  return NextResponse.json({projectId: id, projectName: project.name, total, stats});
}

// POST /api/projects/[id]/knowledge — upload a document directly to project knowledge base
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id: projectId} = await params;

  const [project] = await db
    .select({id: projects.id})
    .from(projects)
    .where(eq(projects.id, projectId));

  if (!project) {
    return NextResponse.json({error: "project not found"}, {status: 404});
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {error: "需要 multipart/form-data 格式"},
      {status: 400},
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({error: "缺少 file 参数"}, {status: 400});
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const arrayBuffer = await file.arrayBuffer();

  // Save file to disk
  const storagePath = `knowledge/${projectId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  try {
    await saveFile(storagePath, arrayBuffer);
  } catch (err) {
    return NextResponse.json(
      {error: `文件保存失败: ${String(err)}`},
      {status: 500},
    );
  }

  const publicUrl = getPublicUrl(storagePath);

  // Extract text content
  let extractedText = "";
  const isImage = isImageMimeType(file.type);

  if (isImage) {
    try {
      const base64 = Buffer.from(arrayBuffer).toString("base64");
      const dataUrl = `data:${file.type || "image/jpeg"};base64,${base64}`;
      const result = await analyzeImage(dataUrl, "项目知识库文档图片");
      extractedText = result.description || "";
    } catch (err) {
      console.warn("[project-knowledge] image analysis failed:", err);
    }
  } else if (isDocumentMimeType(file.type, file.name)) {
    try {
      extractedText = await extractDocumentText(
        arrayBuffer,
        file.type,
        file.name,
      );
    } catch (err) {
      console.warn("[project-knowledge] text extraction failed:", err);
    }
  }

  if (!extractedText || extractedText.trim().length < 10) {
    return NextResponse.json(
      {error: "无法从文件中提取有效文本内容"},
      {status: 422},
    );
  }

  // Index into knowledge base (async embedding, but wait for entry creation)
  const entryId = await indexFromDocument(
    projectId,
    file.name,
    extractedText,
    file.type || "application/octet-stream",
    publicUrl,
  );

  if (!entryId) {
    return NextResponse.json(
      {error: "知识条目创建失败"},
      {status: 500},
    );
  }

  const [entry] = await db
    .select()
    .from(knowledgeEntries)
    .where(eq(knowledgeEntries.id, entryId));

  return NextResponse.json(entry, {status: 201});
}
