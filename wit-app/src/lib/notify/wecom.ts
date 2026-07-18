import {db} from "@/lib/db";
import {tasks, users, notifications} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

/**
 * 企业微信自建应用消息推送。
 *
 * 集中式通知中心：本地 Scheduler 完成任务后仅回调 /api/scheduler/complete，
 * 由服务端根据任务的 assignee 通知偏好，将结果精准推送到对应员工。
 *
 * 需要的环境变量：
 *   WECOM_CORP_ID   — 企业 ID
 *   WECOM_AGENT_ID  — 自建应用 AgentId
 *   WECOM_SECRET    — 自建应用 Secret
 */

const WECOM_CORP_ID = process.env.WECOM_CORP_ID || "";
const WECOM_AGENT_ID = process.env.WECOM_AGENT_ID || "";
const WECOM_SECRET = process.env.WECOM_SECRET || "";

interface TokenCache {
  token: string;
  expiresAt: number;
}
let tokenCache: TokenCache | null = null;

function isWecomConfigured(): boolean {
  return !!(WECOM_CORP_ID && WECOM_AGENT_ID && WECOM_SECRET);
}

async function getAccessToken(): Promise<string | null> {
  if (!isWecomConfigured()) return null;

  const now = Date.now();
  if (tokenCache && tokenCache.expiresAt > now + 60_000) {
    return tokenCache.token;
  }

  const url = `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(
    WECOM_CORP_ID,
  )}&corpsecret=${encodeURIComponent(WECOM_SECRET)}`;

  const resp = await fetch(url);
  const data = (await resp.json()) as {
    errcode: number;
    errmsg: string;
    access_token?: string;
    expires_in?: number;
  };

  if (data.errcode !== 0 || !data.access_token) {
    console.error("[wecom] gettoken failed:", data.errmsg);
    return null;
  }

  tokenCache = {
    token: data.access_token,
    expiresAt: now + (data.expires_in ?? 7200) * 1000,
  };
  return tokenCache.token;
}

/**
 * Send a markdown message to a specific WeCom user.
 */
export async function sendWecomMarkdown(
  touser: string,
  content: string,
): Promise<boolean> {
  const token = await getAccessToken();
  if (!token) return false;

  const resp = await fetch(
    `https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${token}`,
    {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        touser,
        msgtype: "markdown",
        agentid: Number(WECOM_AGENT_ID),
        markdown: {content},
      }),
    },
  );

  const data = (await resp.json()) as {errcode: number; errmsg: string};
  if (data.errcode !== 0) {
    console.error("[wecom] message/send failed:", data.errmsg);
    return false;
  }
  return true;
}

export interface TaskCompletePayload {
  taskId: string;
  taskTitle: string;
  status: "done" | "failed";
  branch?: string;
  grade?: string;
  summary?: string;
  errorMessage?: string;
}

/**
 * Central dispatch: resolve the task's assignee and notify them according to
 * their notification preferences. Safe no-op when unconfigured/unassigned.
 */
export async function notifyTaskComplete(
  payload: TaskCompletePayload,
): Promise<void> {
  const {taskId, taskTitle, status, branch, grade, summary, errorMessage} =
    payload;

  // taskId → assigneeId → user notify preferences
  const [row] = await db
    .select({
      assigneeId: tasks.assigneeId,
      notifyProvider: users.notifyProvider,
      notifyTargetId: users.notifyTargetId,
      username: users.username,
    })
    .from(tasks)
    .innerJoin(users, eq(users.id, tasks.assigneeId))
    .where(eq(tasks.id, taskId))
    .limit(1);

  if (!row || !row.assigneeId) {
    // No assignee — nowhere to route the notification.
    return;
  }

  const statusText = status === "done" ? "✅ 已完成" : "❌ 执行失败";

  // 1) 站内通知：无论是否配置企业微信都写入，供顶部铃铛展示。
  try {
    await db.insert(notifications).values({
      userId: row.assigneeId,
      type: status === "done" ? "task_done" : "task_failed",
      title: `任务${statusText}：${taskTitle}`,
      body:
        status === "done"
          ? summary || (branch ? `分支 ${branch}` : "执行完成")
          : errorMessage || "未知错误",
      link: `/tasks/${taskId}`,
    });
  } catch (err) {
    console.warn("[notify] in-app notification insert failed:", err);
  }

  // 2) 企业微信推送：仅在配置了通知偏好时进行。
  if (!row.notifyProvider || !row.notifyTargetId) {
    return;
  }
  if (row.notifyProvider !== "wecom_app") {
    console.warn(
      `[notify] unsupported provider "${row.notifyProvider}", skipped`,
    );
    return;
  }

  const lines = [
    `## WIT 任务${statusText}`,
    `**任务**：${taskTitle}`,
    ...(branch ? [`**分支**：\`${branch}\``] : []),
    ...(grade ? [`**评级**：${grade}`] : []),
    "",
    status === "done"
      ? `### 审核摘要\n${summary || "执行完成"}`
      : `### 失败原因\n${errorMessage || "未知错误"}`,
  ];

  await sendWecomMarkdown(row.notifyTargetId, lines.join("\n"));
}
