import {config} from "./config.js";

interface NotifyPayload {
  title: string;
  branch: string;
  grade: string;
  summary: string;
  attempt: number;
  issues?: string;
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

  try {
    // const resp = await fetch(
    //   `https://sctapi.ftqq.com/${config.notify.serverChanKey}.send`,
    //   {
    //     method: "POST",
    //     headers: { "Content-Type": "application/json" },
    //     body: JSON.stringify({
    //       title: `[WIT] ${payload.title} (${payload.grade})`,
    //       desp: body,
    //     }),
    //   },
    // );
    // if (!resp.ok) {
    //   console.error(`[notify] Server酱返回 ${resp.status}:`, await resp.text());
    // } else {
    //   console.log("[notify] 微信通知发送成功");
    // }
  } catch (err) {
    console.error("[notify] 发送失败:", err);
  }
}
