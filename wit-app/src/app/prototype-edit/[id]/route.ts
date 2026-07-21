import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {prototypes} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";
import {EDIT_SCRIPT} from "@/lib/prototype/visual-editor";

/**
 * /prototype-edit/[id]
 *
 * 与 /preview/[id] 的差异：
 *   - 要求登录（不靠 token）；只有 creator 能访问
 *   - iframe 在父域同源 sandbox（allow-scripts allow-same-origin）下加载，
 *     因此给 AI 生成的源码加 CSP，硬阻断 fetch/XHR/websocket，防止它访问 /api/*
 *   - 在 </body> 前注入 EDIT_SCRIPT，让可视化编辑器能用
 *
 * 输出 text/html，供抽屉里的 iframe 加载。
 */
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    // 直接返回登录提示（不要走 NextResponse.json，本路由是给 iframe 用的）
    return new Response(renderForbidden("需要登录", "请关闭此抽屉并登录后重试。"), {
      status: 401,
      headers: {"Content-Type": "text/html; charset=utf-8"},
    });
  }
  const {id} = await params;

  const [proto] = await db
    .select()
    .from(prototypes)
    .where(and(eq(prototypes.id, id), eq(prototypes.creatorId, session.user.id)))
    .limit(1);

  if (!proto) {
    return new Response(renderForbidden("原型不存在", "可能已删除或无访问权限。"), {
      status: 404,
      headers: {"Content-Type": "text/html; charset=utf-8"},
    });
  }

  if (proto.status !== "ready" || !proto.source) {
    const msg =
      proto.status === "error"
        ? `原型生成失败：${proto.error || "未知错误"}`
        : proto.status === "generating"
          ? "正在生成中..."
          : "等待生成中...";
    return new Response(renderWaitPage(proto.title || "原型编辑", msg), {
      headers: {"Content-Type": "text/html; charset=utf-8"},
    });
  }

  // 把 EDIT_SCRIPT 嵌到 </body> 前；如果 source 没有 </body>，直接 append
  const inject = `<script>${EDIT_SCRIPT}</script>`;
  const sourceWithEditor = proto.source.includes("</body>")
    ? proto.source.replace("</body>", `${inject}</body>`)
    : proto.source + inject;

  return new Response(sourceWithEditor, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Frame-Options": "SAMEORIGIN",
      // 关键安全：硬阻断 AI 生成代码发起 fetch/XHR/WebSocket，即使 sandbox allow-same-origin 也无法访问 /api
      "Content-Security-Policy":
        "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src 'none'; frame-ancestors 'self'",
    },
  });
}

function renderWaitPage(title: string, msg: string): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#475569}
.card{padding:2rem 3rem;border-radius:12px;background:white;box-shadow:0 4px 12px rgba(0,0,0,0.05);text-align:center}
h1{margin:0 0 .5rem;font-size:1.25rem;color:#1e293b}
.spinner{display:inline-block;width:24px;height:24px;border:3px solid #e2e8f0;border-top-color:#8b5cf6;border-radius:50%;animation:spin 1s linear infinite;margin-bottom:1rem}
@keyframes spin{to{transform:rotate(360deg)}}</style></head>
<body><div class="card"><div class="spinner"></div><h1>${title}</h1><div>${msg}</div></div></body></html>`;
}

function renderForbidden(title: string, msg: string): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#fef2f2;color:#991b1b}
.card{padding:2rem 3rem;border-radius:12px;background:white;box-shadow:0 4px 12px rgba(0,0,0,0.05);text-align:center;color:#475569}
h1{margin:0 0 .5rem;font-size:1.25rem;color:#b91c1c}</style></head>
<body><div class="card"><h1>${title}</h1><div>${msg}</div></div></body></html>`;
}
