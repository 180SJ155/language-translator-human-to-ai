import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {notifications} from "@/lib/db/schema";
import {and, desc, eq, isNotNull} from "drizzle-orm";

/**
 * GET /api/notifications
 * Returns the current user's recent notifications (latest 30) plus the
 * unread count, for the top-bar bell dropdown.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const rows = await db
    .select({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      link: notifications.link,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, session.user.id))
    .orderBy(desc(notifications.createdAt))
    .limit(30);

  const unreadCount = rows.filter((r) => !r.readAt).length;

  return NextResponse.json({notifications: rows, unreadCount});
}

/**
 * DELETE /api/notifications
 * Clears the current user's already-read notifications.
 */
export async function DELETE() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.userId, session.user.id),
        isNotNull(notifications.readAt),
      ),
    );

  return NextResponse.json({ok: true});
}
