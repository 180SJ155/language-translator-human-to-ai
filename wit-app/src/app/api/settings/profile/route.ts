import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {users} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

/**
 * GET /api/settings/profile
 * Returns the current user's notification preferences and skills.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      skills: users.skills,
      notifyProvider: users.notifyProvider,
      notifyTargetId: users.notifyTargetId,
    })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  if (!row) {
    return NextResponse.json({error: "Not found"}, {status: 404});
  }

  return NextResponse.json(row);
}

/**
 * PUT /api/settings/profile
 * Update the current user's notification preferences and skills.
 */
export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const body = await request.json().catch(() => ({}));
  const {skills, notifyProvider, notifyTargetId} = body as {
    skills?: string[];
    notifyProvider?: string | null;
    notifyTargetId?: string | null;
  };

  const updateData: Record<string, unknown> = {updatedAt: new Date()};
  if (Array.isArray(skills)) {
    updateData.skills = skills
      .filter((s) => typeof s === "string" && s.trim() !== "")
      .map((s) => s.trim());
  }
  if (notifyProvider !== undefined) {
    updateData.notifyProvider = notifyProvider || null;
  }
  if (notifyTargetId !== undefined) {
    updateData.notifyTargetId = notifyTargetId || null;
  }

  await db.update(users).set(updateData).where(eq(users.id, session.user.id));

  return NextResponse.json({ok: true});
}
