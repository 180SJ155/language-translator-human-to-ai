import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirementAttachments, requirements} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// GET /api/requirements/[id]/attachments
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [requirement] = await db
    .select({id: requirements.id})
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const attachments = await db
    .select()
    .from(requirementAttachments)
    .where(eq(requirementAttachments.requirementId, id))
    .orderBy(requirementAttachments.createdAt);

  return NextResponse.json(
    attachments.map((a) => ({
      id: a.id,
      fileName: a.fileName ?? a.filePath.split("/").pop() ?? "文件",
      publicUrl: a.filePath,
      fileType: a.fileType,
      visionAnalysis: a.visionAnalysis
        ? ((a.visionAnalysis as {description?: string}).description ?? null)
        : null,
      createdAt: a.createdAt,
    })),
  );
}
