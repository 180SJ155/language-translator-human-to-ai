import {config} from "./config.js";

interface NotifyPayload {
  title: string;
  branch: string;
  grade: string;
  summary: string;
  attempt: number;
  issues?: string;
}

export interface BatchResult {
  title: string;
  branch: string;
  status: "done" | "failed";
  grade?: string;
  summary?: string;
  error?: string;
}

export async function send(payload: NotifyPayload): Promise<void> {
  if (!config.notify.enabled || !config.notify.serverChanKey) {
    console.log("[notify] 通知未启用或缺少 SERVERCHAN_KEY，跳过");
    return;
  }

  const body = [
    `## ${payload.title}`,
    "",
    `**分支**: \`${payload.branch}\``,
    `**评级**: ${payload.grade}`,
    `**迭代次数**: ${payload.attempt}`,
    "",
    "### 审核摘要",
    payload.summary,
    "",
    ...(payload.issues ? ["### 遗留问题", payload.issues, ""] : []),
    "---",
    "_请 checkout 该分支进行人工审核和测试，通过后手动 push。_",
    "",
    "```bash",
    `git checkout ${payload.branch}`,
    "# review + test ...",
    `git push -u origin ${payload.branch}`,
    "```",
  ].join("\n");

  await sendToServerChan(`[WIT] ${payload.title} (${payload.grade})`, body);
}

export async function sendBatchSummary(
  results: BatchResult[],
  startTime: Date,
): Promise<void> {
  if (!config.notify.enabled || !config.notify.serverChanKey) {
    console.log("[notify] 通知未启用或缺少 SERVERCHAN_KEY，跳过");
    return;
  }

  const endTime = new Date();
  const total = results.length;
  const succeeded = results.filter((r) => r.status === "done" && r.grade !== "C");
  const failed = results.filter((r) => r.status === "failed");
  const needsAttention = results.filter((r) => r.status === "done" && r.grade === "C");

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  const lines: string[] = [
    "## WIT 夜间批量执行报告",
    "",
    `**时间**: ${fmt(startTime)} → ${fmt(endTime)}`,
    `**总计**: ${total} 个需求`,
    "",
  ];

  if (succeeded.length > 0) {
    lines.push(`### 成功 (${succeeded.length})`);
    for (const r of succeeded) {
      lines.push(`- [${r.grade || "?"}] ${r.title} → \`${r.branch}\``);
    }
    lines.push("");
  }

  if (failed.length > 0) {
    lines.push(`### 失败 (${failed.length})`);
    for (const r of failed) {
      const reason = r.error?.slice(0, 80) || "未知错误";
      lines.push(`- ${r.title} — ${reason}`);
    }
    lines.push("");
  }

  if (needsAttention.length > 0) {
    lines.push(`### 需人工关注 (${needsAttention.length})`);
    for (const r of needsAttention) {
      lines.push(`- [C] ${r.title} → \`${r.branch}\`（评级 C，建议审查）`);
    }
    lines.push("");
  }

  const title = `[WIT] 批量报告: ${succeeded.length}成功 / ${failed.length}失败 / ${needsAttention.length}关注`;
  await sendToServerChan(title, lines.join("\n"));
}

async function sendToServerChan(title: string, desp: string): Promise<void> {
  try {
    const resp = await fetch(
      `https://sctapi.ftqq.com/${config.notify.serverChanKey}.send`,
      {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({title, desp}),
      },
    );
    if (!resp.ok) {
      console.error(`[notify] Server酱返回 ${resp.status}:`, await resp.text());
    } else {
      console.log("[notify] 微信通知发送成功");
    }
  } catch (err) {
    console.error("[notify] 发送失败:", err);
  }
}
