/**
 * AI 用量埋点（P5）。
 *
 * 把一次 AI 调用的事实写入 ai_usage_events 表（append-only）。
 * 不抛错——埋点失败只打日志，不影响业务流程。
 */

import {db} from "@/lib/db";
import {aiUsageEvents} from "@/lib/db/schema";
import type {AiUsageKind} from "@/lib/db/schema";

export interface TrackOptions {
  kind: AiUsageKind;
  userId?: string | null;
  projectId?: string | null;
  sessionId?: string | null;
  requirementId?: string | null;
  tokensIn?: number;
  tokensOut?: number;
  durationMs?: number;
  modelProvider?: string | null;
  modelName?: string | null;
  agentId?: string | null;
  skillName?: string | null;
  success?: boolean;
  error?: string | null;
  metadata?: Record<string, unknown>;
}

export async function trackAiUsage(opts: TrackOptions): Promise<void> {
  try {
    await db.insert(aiUsageEvents).values({
      kind: opts.kind,
      userId: opts.userId || null,
      projectId: opts.projectId || null,
      sessionId: opts.sessionId || null,
      requirementId: opts.requirementId || null,
      tokensIn: opts.tokensIn ?? 0,
      tokensOut: opts.tokensOut ?? 0,
      durationMs: opts.durationMs ?? null,
      modelProvider: opts.modelProvider || null,
      modelName: opts.modelName || null,
      agentId: opts.agentId || null,
      skillName: opts.skillName || null,
      success: opts.success ?? true,
      error: opts.error || null,
      metadata: opts.metadata || {},
    });
  } catch (err) {
    console.warn(
      `[kpi] trackAiUsage failed (kind=${opts.kind}):`,
      err instanceof Error ? err.message : err,
    );
  }
}
