"use client";

import {useEffect, useRef, useState, useCallback, Fragment} from "react";
import {useParams, useRouter} from "next/navigation";
import {
  ArrowLeft,
  Send,
  Loader2,
  AlertCircle,
  Trash2,
  FolderOpen,
} from "lucide-react";
import {cn} from "@/lib/utils";

interface ChatSession {
  id: string;
  title: string;
  projectId: string | null;
  requirementId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

interface ChatMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  tokensIn: number;
  tokensOut: number;
  error: string | null;
  createdAt: string;
}

interface ProjectLite {
  id: string;
  name: string;
}

// 简易 markdown 渲染：处理 ```code``` / `inline code` / **bold**
function renderMarkdown(text: string) {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  const codeBlock = /```([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = codeBlock.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(
        <Fragment key={key++}>
          {renderInline(text.slice(lastIdx, match.index))}
        </Fragment>,
      );
    }
    parts.push(
      <pre
        key={key++}
        className="my-2 overflow-x-auto rounded-lg bg-slate-900 p-3 text-[12px] leading-relaxed text-slate-100"
      >
        <code>{match[1].replace(/^\n/, "")}</code>
      </pre>,
    );
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    parts.push(
      <Fragment key={key++}>{renderInline(text.slice(lastIdx))}</Fragment>,
    );
  }
  return parts;
}

function renderInline(text: string) {
  // 处理 `inline code` 和 **bold**
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((t, i) => {
    if (t.startsWith("`") && t.endsWith("`")) {
      return (
        <code
          key={i}
          className="rounded bg-slate-100 px-1 py-0.5 text-[12px] font-mono text-rose-600"
        >
          {t.slice(1, -1)}
        </code>
      );
    }
    if (t.startsWith("**") && t.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold">
          {t.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={i}>{t}</Fragment>;
  });
}

export default function ChatSessionPage() {
  const params = useParams<{sessionId: string}>();
  const router = useRouter();
  const sessionId = params.sessionId;

  const [session, setSession] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [project, setProject] = useState<ProjectLite | null>(null);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/chat/sessions/${sessionId}`);
      if (!res.ok) {
        setErrorMsg(res.status === 404 ? "对话不存在" : `加载失败 ${res.status}`);
        return;
      }
      const data = await res.json();
      setSession(data.session);
      setMessages(data.messages);

      if (data.session.projectId) {
        const pj = await fetch(`/api/projects?lite=1`).then((r) => r.json());
        const found = (pj as ProjectLite[]).find(
          (p) => p.id === data.session.projectId,
        );
        setProject(found || null);
      }
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({behavior: "smooth"});
  }, [messages, streamingText]);

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 120) + "px";
    }
  }, [input]);

  async function send() {
    const content = input.trim();
    if (!content || streaming) return;

    setErrorMsg(null);
    setInput("");
    setStreaming(true);
    setStreamingText("");

    // 乐观插入 user 消息
    const tempUser: ChatMessage = {
      id: `temp-${Date.now()}`,
      sessionId,
      role: "user",
      content,
      tokensIn: 0,
      tokensOut: 0,
      error: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUser]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/api/chat/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({content}),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => "");
        throw new Error(errText || `请求失败 ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assistantId = "";

      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6).trim();
          if (!payload) continue;
          try {
            const evt = JSON.parse(payload);
            if (evt.type === "token") {
              setStreamingText((prev) => prev + evt.content);
            } else if (evt.type === "done") {
              assistantId = evt.messageId;
            } else if (evt.type === "error") {
              setErrorMsg(evt.message);
            }
          } catch {
            // ignore partial JSON
          }
        }
      }

      // 把累积的 streamingText 落到 messages 数组
      setStreamingText((cur) => {
        if (cur) {
          setMessages((prev) => [
            ...prev,
            {
              id: assistantId || `assistant-${Date.now()}`,
              sessionId,
              role: "assistant",
              content: cur,
              tokensIn: 0,
              tokensOut: 0,
              error: null,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        return "";
      });

      // 重新拉历史，让 token 计数等落库字段同步
      void load();
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        // 用户主动中断：通知后端 cancel
        void fetch(`/api/chat/sessions/${sessionId}/stop`, {method: "POST"});
        // 把乐观插入的 user 消息撤回
        setMessages((prev) => prev.filter((m) => m.id !== tempUser.id));
      } else {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  async function deleteSession() {
    if (!confirm("删除整个对话？所有消息将一并清除。")) return;
    await fetch(`/api/chat/sessions/${sessionId}`, {method: "DELETE"});
    router.push("/chat");
  }

  if (loading) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] flex-col items-center justify-center gap-3">
        <AlertCircle className="h-10 w-10 text-rose-400" />
        <div className="text-slate-600">{errorMsg || "对话不存在或无权访问"}</div>
        <button
          onClick={() => router.push("/chat")}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] text-white hover:bg-blue-700"
        >
          返回对话列表
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-5xl flex-col p-4">
      <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              onClick={() => router.push("/chat")}
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
              title="返回对话列表"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-slate-800">
                {session.title}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                {project ? (
                  <span className="inline-flex items-center gap-1">
                    <FolderOpen className="h-3 w-3" />
                    {project.name}
                  </span>
                ) : (
                  <span>全局对话</span>
                )}
              </div>
            </div>
          </div>
          <button
            onClick={deleteSession}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            title="删除对话"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        {/* Messages */}
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
          {messages.length === 0 && !streaming && (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-slate-400">
              <div className="mb-3 text-3xl">💬</div>
              <div className="text-[14px] font-medium text-slate-600">
                开始和 AI 对话吧
              </div>
              <div className="mt-1 text-[12px]">
                可以问任何问题。{project ? `AI 会基于 "${project.name}" 的项目基因回答` : "对话为全局模式"}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <MessageBubble key={m.id} msg={m} />
          ))}

          {streaming && (
            <div className="flex items-start gap-2.5 self-start" style={{maxWidth: "90%"}}>
              <Avatar role="assistant" />
              <div className="rounded-xl rounded-tl-sm border border-slate-200 bg-slate-50 px-4 py-3">
                {streamingText ? (
                  <div className="prose-chat text-[13px] leading-relaxed text-slate-700">
                    {renderMarkdown(streamingText)}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-[12px] text-slate-400">
                    <span className="italic">AI 正在思考中</span>
                    <span className="flex gap-0.5">
                      {[0, 0.2, 0.4].map((d) => (
                        <span
                          key={d}
                          className="inline-block h-1 w-1 animate-bounce rounded-full bg-slate-400"
                          style={{animationDelay: `${d}s`}}
                        />
                      ))}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 self-start rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="border-t border-slate-200 px-4 py-3">
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              className="flex-1 resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-[13px] outline-none transition-colors focus:border-blue-600"
              rows={1}
              placeholder={project ? `就 ${project.name} 提问...` : "提问任何问题..."}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={streaming}
            />
            {streaming ? (
              <button
                onClick={stop}
                className="flex h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-[13px] font-medium text-rose-600 hover:bg-rose-50"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                中断
              </button>
            ) : (
              <button
                onClick={send}
                disabled={!input.trim()}
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors",
                  input.trim()
                    ? "bg-blue-600 text-white hover:bg-blue-700"
                    : "cursor-not-allowed bg-blue-300 text-white",
                )}
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Avatar({role}: {role: "user" | "assistant"}) {
  if (role === "user") {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-[11px] font-semibold text-white">
        我
      </div>
    );
  }
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-[11px] font-semibold text-violet-700">
      AI
    </div>
  );
}

function MessageBubble({msg}: {msg: ChatMessage}) {
  const isUser = msg.role === "user";
  return (
    <div
      className={cn("flex items-start gap-2.5", isUser ? "self-end flex-row-reverse" : "self-start")}
      style={{maxWidth: "90%"}}
    >
      <Avatar role={isUser ? "user" : "assistant"} />
      <div
        className={cn(
          "rounded-xl px-4 py-3 text-[13px] leading-relaxed",
          isUser
            ? "rounded-tr-sm bg-blue-600 text-white"
            : "rounded-tl-sm border border-slate-200 bg-slate-50 text-slate-700",
        )}
      >
        {msg.error ? (
          <div className="flex items-center gap-1.5 text-rose-600">
            <AlertCircle className="h-3.5 w-3.5" />
            <span>{msg.error}</span>
          </div>
        ) : isUser ? (
          <div className="whitespace-pre-wrap">{msg.content}</div>
        ) : (
          <div>{renderMarkdown(msg.content)}</div>
        )}
      </div>
    </div>
  );
}
