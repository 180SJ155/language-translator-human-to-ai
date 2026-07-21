import {db} from "@/lib/db";
import {prototypes} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

/**
 * /preview/[id]?token=...
 *
 * 公开访问：不要求登录，但必须带正确的 previewToken（防遍历）。
 * 直接返回 text/html（不走 React 渲染），让 iframe sandbox 加载。
 *
 * 安全：本路由只输出原型源码，不嵌入任何父域 cookie/session；
 * 原型源码本身在 iframe 内 sandbox="allow-scripts"（无 allow-same-origin）下运行，
 * 子框架 origin=null，无法读父域。
 *
 * 注意：这是 Route Handler（导出 GET），不是 React 页面。
 * 文件名必须是 route.ts，不能是 page.tsx，否则 Next.js 会按页面加载并报
 * "The default export is not a React Component"。
 */
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const {searchParams} = new URL(request.url);
  const token = searchParams.get("token");

  if (!token) {
    return new Response("forbidden: token required", {status: 403});
  }

  const [proto] = await db
    .select({
      source: prototypes.source,
      status: prototypes.status,
      error: prototypes.error,
      previewToken: prototypes.previewToken,
      title: prototypes.title,
    })
    .from(prototypes)
    .where(and(eq(prototypes.id, id), eq(prototypes.previewToken, token)))
    .limit(1);

  if (!proto) {
    return new Response("not found", {status: 404});
  }

  if (proto.status !== "ready") {
    const msg =
      proto.status === "error"
        ? `原型生成失败：${proto.error || "未知错误"}`
        : proto.status === "generating"
          ? "原型生成中，请稍候..."
          : "原型等待生成中...";
    return new Response(renderWaitPage(proto.title || "原型预览", msg), {
      headers: {"Content-Type": "text/html; charset=utf-8"},
    });
  }

  if (!proto.source) {
    return new Response("源码为空", {status: 500});
  }

  return new Response(proto.source, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      // 禁止被其它站点 iframe（防 clickjacking），但允许同源 embed
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}

function renderWaitPage(title: string, msg: string): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#475569}
.card{padding:2rem 3rem;border-radius:12px;background:white;box-shadow:0 4px 12px rgba(0,0,0,0.05);text-align:center}
h1{margin:0 0 .5rem;font-size:1.25rem;color:#1e293b}
.spinner{display:inline-block;width:24px;height:24px;border:3px solid #e2e8f0;border-top-color:#3b82f6;border-radius:50%;animation:spin 1s linear infinite;margin-bottom:1rem}
@keyframes spin{to{transform:rotate(360deg)}}</style></head>
<body><div class="card"><div class="spinner"></div><h1>${title}</h1><div>${msg}</div></div></body></html>`;
}
