import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks} from "@/lib/db/schema";
import {asc} from "drizzle-orm";

// GET /api/tasks — list all tasks
export async function GET() {
  const rows = await db.select().from(tasks).orderBy(asc(tasks.orderIndex));
  return NextResponse.json(rows);
}
