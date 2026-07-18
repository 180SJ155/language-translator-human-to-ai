import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {notifications} from "@/lib/db/schema";
import {and, eq, inArray} from "drizzle-orm";

/**
 * POST /api/notifications/read
 * Marks notifications as read for the current user.
 * Body: { ids?: string[] } — omit `ids` to mark all as read.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body?.ids) ? body.ids : [];
  const now = new Date();

  if (ids.length > 0) {
    await db
      .update(notifications)
      .set({readAt: now})
      .where(
        and(
          eq(notifications.userId, session.user.id),
          inArray(notifications.id, ids),
        ),
      );
  } else {
    // Mark all of the user's notifications as read.
    await db
      .update(notifications)
      .set({readAt: now})
      .where(eq(notifications.userId, session.user.id));
  }

  return NextResponse.json({ok: true});
}
