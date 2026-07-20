import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {getSkill} from "@/lib/skills/registry";

/**
 * POST /api/skills/[id]/test
 * body: { args?: Record<string, string|number|boolean>, projectId?, sessionId? }
 *
 * 直接调用 skill.execute 并返回字符串结果，用于后台调试。
 * 内置 skill 通过 registry 查；prompt skill 当前不支持 test（P1 阶段先空回）。
 */
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  let body: {
    args?: Record<string, string | number | boolean>;
    projectId?: string;
    sessionId?: string;
  };
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const skill = getSkill(id);
  if (!skill) {
    return NextResponse.json({error: "skill not found"}, {status: 404});
  }

  const startedAt = Date.now();
  try {
    const result = await skill.execute(body.args || {}, {
      projectId: body.projectId || null,
      sessionId: body.sessionId || "test-session",
      userId: session.user.id,
    });
    return NextResponse.json({
      ok: true,
      result,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - startedAt,
      },
      {status: 200},
    );
  }
}

export const dynamic = "force-dynamic";
