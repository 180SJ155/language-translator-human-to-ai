import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {outputs, requirements, requirementAttachments} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";

// GET /api/requirements/[id]/output — fetch output data for display
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  // Fetch requirement
  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  // Fetch latest output
  const [output] = await db
    .select()
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt));

  if (!output) {
    return NextResponse.json({error: "no output yet"}, {status: 404});
  }

  // Parse risk hint
  let riskLevel = "low";
  let riskDescription = "";
  try {
    const risk = JSON.parse(output.riskHint || "{}");
    riskLevel = risk.level || "low";
    riskDescription = risk.description || "";
  } catch {
    // keep defaults
  }

  // Parse tasks from cursorInstructions
  let tasks: {
    id: string;
    title: string;
    tag?: string;
    tagColor?: string;
    content: string;
  }[] = [];
  let consistencyReport: unknown = null;
  if (output.cursorInstructions) {
    try {
      const parsed = JSON.parse(output.cursorInstructions);
      tasks = parsed.tasks || [];
      consistencyReport = parsed.consistencyReport ?? null;
    } catch {
      tasks = [];
    }
  }

  // Fetch attachments
  const attachments = await db
    .select()
    .from(requirementAttachments)
    .where(eq(requirementAttachments.requirementId, id))
    .orderBy(requirementAttachments.createdAt);

  return NextResponse.json({
    requirementTitle: requirement.title,
    riskLevel,
    riskDescription,
    businessSummary: output.businessSummary || "",
    tasks,
    consistencyReport,
    confirmed: !!output.confirmedAt,
    attachments: attachments.map((a) => ({
      id: a.id,
      fileName: a.fileName ?? a.filePath.split("/").pop() ?? "文件",
      publicUrl: a.filePath,
      fileType: a.fileType,
      visionAnalysis: a.visionAnalysis
        ? ((a.visionAnalysis as {description?: string}).description ?? null)
        : null,
    })),
  });
}
