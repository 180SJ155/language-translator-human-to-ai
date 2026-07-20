/**
 * 把指定日期的 ai_usage_events 汇总到 ai_kpi_daily。
 *
 *   - 按 (date, user_id, project_id) 分组
 *   - 计算 3 个复合 KPI：
 *       TER = tokens_out_total / tokens_in_total
 *       ACR = chat_message_total / active_session_count
 *       AOQ = success_count / (success_count + failure_count)
 *   - 用 ON CONFLICT 覆盖写（重跑同一天数据安全）
 */

import {db} from "@/lib/db";
import {aiKpiDaily} from "@/lib/db/schema";
import {and, eq, sql} from "drizzle-orm";

/**
 * 汇总指定日期（YYYY-MM-DD）的事件。
 * 如果不传 date，默认汇总昨天（UTC）。
 */
export async function rollupDailyKpi(
  dateStr?: string,
): Promise<{date: string; rows: number}> {
  const date = dateStr || utcYesterday();
  // 先删该日所有行，再重新汇总写入（幂等）
  await db.delete(aiKpiDaily).where(eq(aiKpiDaily.date, date));

  // 用原生 SQL 做 GROUP BY + 写入，drizzle 的 sql`` 块直接 INSERT ... SELECT
  await db.execute(sql`
    INSERT INTO ai_kpi_daily (
      id, date, user_id, project_id,
      chat_message_total, prototype_total, analysis_total, tool_call_total,
      tokens_in_total, tokens_out_total,
      active_session_count, success_count, failure_count,
      ter, acr, aoq, created_at
    )
    SELECT
      gen_random_uuid(),
      ${date}::date,
      user_id,
      project_id,
      COUNT(*) FILTER (WHERE kind = 'chat_message')::int,
      COUNT(*) FILTER (WHERE kind = 'prototype')::int,
      COUNT(*) FILTER (WHERE kind = 'analysis')::int,
      COUNT(*) FILTER (WHERE kind = 'tool_call')::int,
      COALESCE(SUM(tokens_in), 0),
      COALESCE(SUM(tokens_out), 0),
      COUNT(DISTINCT session_id) FILTER (WHERE kind = 'chat_message')::int,
      COUNT(*) FILTER (WHERE success = true)::int,
      COUNT(*) FILTER (WHERE success = false)::int,
      CASE WHEN SUM(tokens_in) > 0
        THEN (SUM(tokens_out)::real / SUM(tokens_in)::real)
        ELSE NULL END,
      CASE WHEN COUNT(DISTINCT session_id) FILTER (WHERE kind = 'chat_message') > 0
        THEN (COUNT(*) FILTER (WHERE kind = 'chat_message')::real /
              COUNT(DISTINCT session_id) FILTER (WHERE kind = 'chat_message')::real)
        ELSE NULL END,
      CASE WHEN COUNT(*) > 0
        THEN (COUNT(*) FILTER (WHERE success = true)::real / COUNT(*)::real)
        ELSE NULL END,
      now()
    FROM ai_usage_events
    WHERE created_at >= ${date}::date
      AND created_at < ${date}::date + interval '1 day'
    GROUP BY user_id, project_id
  `);


  const rows = await db
    .select({count: sql<number>`count(*)::int`})
    .from(aiKpiDaily)
    .where(eq(aiKpiDaily.date, date));

  return {date, rows: rows[0]?.count || 0};
}

function utcYesterday(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** 查询某日某用户的 KPI 行（用于 dashboard 直接读） */
export async function getUserDailyKpi(userId: string, dateStr?: string) {
  const date = dateStr || utcToday();
  return db
    .select()
    .from(aiKpiDaily)
    .where(and(eq(aiKpiDaily.date, date), eq(aiKpiDaily.userId, userId)));
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}
