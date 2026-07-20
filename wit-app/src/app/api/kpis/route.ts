import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {aiKpiDaily, aiUsageEvents} from "@/lib/db/schema";
import {and, eq, sql} from "drizzle-orm";
import {rollupDailyKpi} from "@/lib/kpi/rollup";

/**
 * GET /api/kpis
 *   ?date=YYYY-MM-DD   指定日期（默认今天 UTC）
 *   ?range=7           最近 N 天汇总（覆盖 date 参数）
 *
 * 返回：
 *   - 当天/指定日期的当前用户 KPI 行（若有）
 *   - 当天原始事件累计（chat/prototype/analysis/tool_call + tokens）
 *   - 最近 N 天的折线数据（用于趋势图）
 *
 * 如果当天还没有 rollup 结果（凌晨 02:17 才跑），实时计算一次。
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const userId = session.user.id;

  const {searchParams} = new URL(request.url);
  const dateStr = searchParams.get("date") || utcToday();
  const rangeN = Math.min(
    30,
    Math.max(1, Number(searchParams.get("range")) || 0),
  );

  // 1. 当天 KPI（若有 rollup 直接读；没有则现算）
  const todayRow = await db
    .select()
    .from(aiKpiDaily)
    .where(
      and(eq(aiKpiDaily.date, dateStr), eq(aiKpiDaily.userId, userId)),
    )
    .limit(1);

  // 当天 rollup 还没跑：实时算一份给前台看（不落库）
  const today = todayRow[0] ?? (await rollupLiveForUser(userId, dateStr));

  // 2. 当天原始事件累计（按 kind 分桶）
  const rawByKind = await db
    .select({
      kind: aiUsageEvents.kind,
      total: sql<number>`count(*)::int`,
      tokensIn: sql<number>`coalesce(sum(${aiUsageEvents.tokensIn}), 0)::bigint::int`,
      tokensOut: sql<number>`coalesce(sum(${aiUsageEvents.tokensOut}), 0)::bigint::int`,
      success: sql<number>`count(*) filter (where ${aiUsageEvents.success} = true)::int`,
      failure: sql<number>`count(*) filter (where ${aiUsageEvents.success} = false)::int`,
    })
    .from(aiUsageEvents)
    .where(
      and(
        eq(aiUsageEvents.userId, userId),
        sql`${aiUsageEvents.createdAt} >= ${dateStr}::date`,
        sql`${aiUsageEvents.createdAt} < ${dateStr}::date + interval '1 day'`,
      ),
    )
    .groupBy(aiUsageEvents.kind);

  // 3. 最近 N 天趋势（仅在 range 参数存在时返回）
  let trend: Array<{
    date: string;
    chatMessageTotal: number;
    prototypeTotal: number;
    tokensInTotal: number;
    tokensOutTotal: number;
    ter: number | null;
    aoq: number | null;
  }> = [];
  if (rangeN > 0) {
    trend = await db
      .select({
        date: aiKpiDaily.date,
        chatMessageTotal: aiKpiDaily.chatMessageTotal,
        prototypeTotal: aiKpiDaily.prototypeTotal,
        tokensInTotal: aiKpiDaily.tokensInTotal,
        tokensOutTotal: aiKpiDaily.tokensOutTotal,
        ter: aiKpiDaily.ter,
        aoq: aiKpiDaily.aoq,
      })
      .from(aiKpiDaily)
      .where(eq(aiKpiDaily.userId, userId))
      .orderBy(sql`${aiKpiDaily.date} desc`)
      .limit(rangeN);
    trend.reverse();
  }

  return NextResponse.json({
    date: dateStr,
    today,
    rawByKind,
    trend,
  });
}

/**
 * POST /api/kpis
 *   { date?: "YYYY-MM-DD" | "yesterday" }
 * 手动触发某日 rollup（管理后台用）。默认 rollup 昨天。
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  let body: {date?: string} = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const date =
    body.date === "yesterday" ? utcYesterday() : body.date || utcYesterday();

  const result = await rollupDailyKpi(date);
  return NextResponse.json(result);
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function utcYesterday(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * 实时计算用户某日 KPI（不落库，只用于 API 返回当天未 rollup 时的占位）。
 * 复用 rollup.ts 的 SQL 形态，但 WHERE 限定 user_id。
 */
async function rollupLiveForUser(userId: string, dateStr: string) {
  const rows = await db
    .select({
      chatMessageTotal: sql<number>`count(*) filter (where ${aiUsageEvents.kind} = 'chat_message')::int`,
      prototypeTotal: sql<number>`count(*) filter (where ${aiUsageEvents.kind} = 'prototype')::int`,
      analysisTotal: sql<number>`count(*) filter (where ${aiUsageEvents.kind} = 'analysis')::int`,
      toolCallTotal: sql<number>`count(*) filter (where ${aiUsageEvents.kind} = 'tool_call')::int`,
      tokensInTotal: sql<number>`coalesce(sum(${aiUsageEvents.tokensIn}), 0)::bigint::int`,
      tokensOutTotal: sql<number>`coalesce(sum(${aiUsageEvents.tokensOut}), 0)::bigint::int`,
      activeSessionCount: sql<number>`count(distinct ${aiUsageEvents.sessionId}) filter (where ${aiUsageEvents.kind} = 'chat_message')::int`,
      successCount: sql<number>`count(*) filter (where ${aiUsageEvents.success} = true)::int`,
      failureCount: sql<number>`count(*) filter (where ${aiUsageEvents.success} = false)::int`,
    })
    .from(aiUsageEvents)
    .where(
      and(
        eq(aiUsageEvents.userId, userId),
        sql`${aiUsageEvents.createdAt} >= ${dateStr}::date`,
        sql`${aiUsageEvents.createdAt} < ${dateStr}::date + interval '1 day'`,
      ),
    );

  const r = rows[0] || {
    chatMessageTotal: 0,
    prototypeTotal: 0,
    analysisTotal: 0,
    toolCallTotal: 0,
    tokensInTotal: 0,
    tokensOutTotal: 0,
    activeSessionCount: 0,
    successCount: 0,
    failureCount: 0,
  };

  const tokensIn = Number(r.tokensInTotal || 0);
  const tokensOut = Number(r.tokensOutTotal || 0);
  const sessions = Number(r.activeSessionCount || 0);
  const total = Number(r.successCount || 0) + Number(r.failureCount || 0);

  return {
    date: dateStr,
    userId,
    ...r,
    tokensInTotal: tokensIn,
    tokensOutTotal: tokensOut,
    ter: tokensIn > 0 ? tokensOut / tokensIn : null,
    acr:
      sessions > 0
        ? Number(r.chatMessageTotal || 0) / sessions
        : null,
    aoq: total > 0 ? Number(r.successCount || 0) / total : null,
  };
}

export const dynamic = "force-dynamic";
