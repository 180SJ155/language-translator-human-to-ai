"use client";

import {useEffect, useRef, useState, useCallback} from "react";
import {useParams, useRouter} from "next/navigation";
import {
  ArrowLeft,
  Send,
  Loader2,
  AlertCircle,
  Trash2,
  FolderOpen,
  Sparkles,
  Wrench,
  ChevronDown,
  X,
  Bot,
  LayoutTemplate,
  Pencil,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {MarkdownRenderer} from "@/components/chat/markdown-renderer";
import {PrototypeEditorDrawer} from "@/components/prototype/prototype-editor-drawer";
import {EditableText} from "@/components/ui/editable-text";

interface AgentSummary {
  id: string;
  name: string;
  description: string | null;
  isBuiltin: boolean;
  skillIds: string[] | null;
}

interface PrototypeMeta {
  id: string;
  title: string;
  description: string | null;
  status: "pending" | "generating" | "ready" | "error";
  framework: "html" | "react-standalone";
  previewToken: string;
  error: string | null;
  version: number;
  updatedAt: string;
}

interface SkillSummary {
  id: string;
  name: string;
  kind: "builtin" | "prompt" | "remote";
  description: string | null;
  isEnabled: boolean;
  isBuiltin: boolean;
}

interface ToolCallRecord {
  name: string;
  input: string;
  preview: string;
}

interface ChatSession {
  id: string;
  title: string;
  projectId: string | null;
  requirementId: string | null;
  agentId: string | null;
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
  toolCalls: ToolCallRecord[] | null;
  createdAt: string;
}

interface ProjectLite {
  id: string;
  name: string;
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
  const [streamingToolCalls, setStreamingToolCalls] = useState<ToolCallRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);
  const [availableSkills, setAvailableSkills] = useState<SkillSummary[]>([]);
  const [availableAgents, setAvailableAgents] = useState<AgentSummary[]>([]);
  const [prototypes, setPrototypes] = useState<PrototypeMeta[]>([]);
  const [protoMode, setProtoMode] = useState(false);
  const [protoSubmitting, setProtoSubmitting] = useState(false);
  const [editingProto, setEditingProto] = useState<PrototypeMeta | null>(null);

  const activeSkillIds: string[] = Array.isArray(
    (session?.metadata as {skillIds?: unknown} | null)?.skillIds,
  )
    ? ((session?.metadata as {skillIds?: string[]}).skillIds as string[])
    : [];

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

  const refreshPrototypes = useCallback(() => {
    fetch(`/api/chat/sessions/${sessionId}/prototypes`)
      .then((r) => r.json())
      .then((rows: PrototypeMeta[]) => setPrototypes(rows))
      .catch(() => setPrototypes([]));
  }, [sessionId]);

  // 局部更新原型某字段（编辑后），避免触发整列轮询
  const patchPrototype = useCallback(
    (
      id: string,
      patch: Partial<Pick<PrototypeMeta, "title" | "description">>,
    ) => {
      setPrototypes((prev) =>
        prev.map((p) => (p.id === id ? {...p, ...patch} : p)),
      );
    },
    [],
  );

  useEffect(() => {
    // 拉取可用 skill 与 agent 列表
    fetch("/api/skills?enabled=true")
      .then((r) => r.json())
      .then((rows: SkillSummary[]) => setAvailableSkills(rows))
      .catch(() => setAvailableSkills([]));
    fetch("/api/agents")
      .then((r) => r.json())
      .then((rows: AgentSummary[]) => setAvailableAgents(rows))
      .catch(() => setAvailableAgents([]));
    refreshPrototypes();
  }, [sessionId, refreshPrototypes]);

  // 有 pending/generating 时轮询
  useEffect(() => {
    const hasPending = prototypes.some(
      (p) => p.status === "pending" || p.status === "generating",
    );
    if (!hasPending) return;
    const timer = setTimeout(() => {
      refreshPrototypes();
    }, 3000);
    return () => clearTimeout(timer);
  }, [prototypes, refreshPrototypes]);

  async function createPrototype(description: string, framework: "html" | "react-standalone") {
    const res = await fetch(`/api/chat/sessions/${sessionId}/prototypes`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({description, framework}),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `创建失败 (${res.status})`);
    }
    const created: PrototypeMeta = await res.json();
    setPrototypes((prev) => [created, ...prev]);
  }

  async function selectAgent(agentId: string | null) {
    if (!session) return;
    setSession({...session, agentId});
    setAgentMenuOpen(false);
    await fetch(`/api/chat/sessions/${sessionId}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({agentId}),
    });
  }

  const currentAgent = availableAgents.find(
    (a) => a.id === (session?.agentId as string | null),
  );

  async function toggleSkill(skillId: string) {
    if (!session) return;
    const current = new Set(activeSkillIds);
    if (current.has(skillId)) current.delete(skillId);
    else current.add(skillId);
    const newSkillIds = Array.from(current);
    const newMetadata = {...(session.metadata || {}), skillIds: newSkillIds};
    setSession({...session, metadata: newMetadata});
    await fetch(`/api/chat/sessions/${sessionId}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({metadata: {skillIds: newSkillIds}}),
    });
  }

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 120) + "px";
    }
  }, [input]);

  async function send() {
    const content = input.trim();
    if (!content || streaming || protoSubmitting) return;

    // 原型模式：直接走 createPrototype，不走 chat 消息流
    if (protoMode) {
      setProtoSubmitting(true);
      setErrorMsg(null);
      try {
        await createPrototype(content, "html");
        setInput("");
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "生成原型失败");
      } finally {
        setProtoSubmitting(false);
      }
      return;
    }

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
      toolCalls: null,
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
            } else if (evt.type === "tool_call") {
              setStreamingToolCalls((prev) => [
                ...prev,
                {name: evt.toolName, input: evt.toolInput, preview: ""},
              ]);
            } else if (evt.type === "tool_result") {
              setStreamingToolCalls((prev) => {
                const next = [...prev];
                // 找最后一个同名 call，把 preview 填上
                for (let i = next.length - 1; i >= 0; i--) {
                  if (next[i].name === evt.toolName && !next[i].preview) {
                    next[i] = {...next[i], preview: evt.preview};
                    break;
                  }
                }
                return next;
              });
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
        if (cur || streamingToolCalls.length > 0) {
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
              toolCalls: streamingToolCalls.length > 0 ? streamingToolCalls : null,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        return "";
      });
      setStreamingToolCalls([]);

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
    <div className="mx-auto flex h-[calc(100vh-3.5rem)] max-w-6xl flex-col p-4">
      <div className="flex flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-1 flex-col overflow-hidden">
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
                {activeSkillIds.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded bg-violet-50 px-1.5 py-0.5 text-violet-700">
                    <Sparkles className="h-3 w-3" />
                    {activeSkillIds.length} 个 skill
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <div className="relative">
              <button
                onClick={() => setAgentMenuOpen((v) => !v)}
                className="flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-slate-600 hover:bg-slate-100"
                title="切换 Agent"
              >
                <Bot className="h-3.5 w-3.5 text-violet-600" />
                {currentAgent ? (
                  <span className="max-w-32 truncate">{currentAgent.name}</span>
                ) : (
                  <span className="text-slate-500">默认</span>
                )}
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>
              {agentMenuOpen && (
                <div className="absolute right-0 top-8 z-30 max-h-80 w-56 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                  <button
                    onClick={() => selectAgent(null)}
                    className={cn(
                      "block w-full px-3 py-1.5 text-left text-[12px] hover:bg-slate-50",
                      !session.agentId && "bg-violet-50 text-violet-700",
                    )}
                  >
                    默认（无 Agent）
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  {availableAgents.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => selectAgent(a.id)}
                      className={cn(
                        "block w-full px-3 py-1.5 text-left text-[12px] hover:bg-slate-50",
                        session.agentId === a.id && "bg-violet-50 text-violet-700",
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="truncate">{a.name}</span>
                        {a.isBuiltin && (
                          <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                            内置
                          </span>
                        )}
                      </div>
                      {a.description && (
                        <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                          {a.description}
                        </div>
                      )}
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-100" />
                  <a
                    href="/agents"
                    target="_blank"
                    className="block px-3 py-1.5 text-[12px] text-blue-600 hover:bg-blue-50"
                  >
                    管理 Agent →
                  </a>
                </div>
              )}
            </div>
            <button
              onClick={() => setSkillsOpen((v) => !v)}
              className={cn(
                "flex h-7 items-center gap-1 rounded-md px-2 text-[12px]",
                skillsOpen
                  ? "bg-violet-50 text-violet-700"
                  : "text-slate-500 hover:bg-slate-100",
              )}
              title="工具与能力"
            >
              <Wrench className="h-3.5 w-3.5" />
              Skills
            </button>
            <button
              onClick={() => setProtoMode((v) => !v)}
              className={cn(
                "flex h-7 items-center gap-1 rounded-md px-2 text-[12px]",
                protoMode
                  ? "bg-violet-600 text-white hover:bg-violet-700"
                  : "text-slate-500 hover:bg-slate-100",
              )}
              title={protoMode ? "已开启原型模式：输入即生成原型（再次点击关闭）" : "开启原型模式：输入描述即生成原型"}
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              原型
            </button>
            <button
              onClick={deleteSession}
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
              title="删除对话"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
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
                  <MarkdownRenderer content={streamingText} />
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
          {activeSkillIds.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {activeSkillIds.map((sid) => {
                const def = availableSkills.find((s) => s.id === sid);
                return (
                  <span
                    key={sid}
                    className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] text-violet-700"
                  >
                    <Sparkles className="h-3 w-3" />
                    {def?.name || sid}
                  </span>
                );
              })}
            </div>
          )}
          {streamingToolCalls.length > 0 && streaming && (
            <div className="mb-2 space-y-1">
              {streamingToolCalls.map((tc, i) => (
                <ToolCallBubble key={i} tc={tc} streaming />
              ))}
            </div>
          )}
          {protoMode && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-[11px] text-violet-700">
              <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">
                <b>原型模式</b>：输入描述按 Enter 即生成原型（不进入对话）
              </span>
              <button
                onClick={() => setProtoMode(false)}
                className="rounded px-1 py-0.5 text-[10px] hover:bg-violet-100"
              >
                退出
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              className={cn(
                "flex-1 resize-none rounded-xl border px-3.5 py-2.5 text-[13px] outline-none transition-colors",
                protoMode
                  ? "border-violet-400 bg-violet-50/30 focus:border-violet-600"
                  : "border-slate-200 focus:border-blue-600",
              )}
              rows={1}
              placeholder={
                protoMode
                  ? "描述你想要的原型，比如「一个登录页，蓝色主题，含记住我」..."
                  : project
                    ? `就 ${project.name} 提问...`
                    : "提问任何问题..."
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={streaming || protoSubmitting}
            />
            {streaming ? (
              <button
                onClick={stop}
                className="flex h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-[13px] font-medium text-rose-600 hover:bg-rose-50"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                中断
              </button>
            ) : protoSubmitting ? (
              <button
                disabled
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-400 text-white"
              >
                <Loader2 className="h-4 w-4 animate-spin" />
              </button>
            ) : protoMode ? (
              <button
                onClick={send}
                disabled={!input.trim()}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-white transition-colors",
                  input.trim() ? "bg-violet-600 hover:bg-violet-700" : "cursor-not-allowed bg-violet-300",
                )}
              >
                <LayoutTemplate className="h-4 w-4" />
                生成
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
        {skillsOpen && (
          <aside className="flex w-72 shrink-0 flex-col border-l border-slate-200 bg-slate-50">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                <Wrench className="h-4 w-4 text-violet-600" />
                工具与能力
              </div>
              <button
                onClick={() => setSkillsOpen(false)}
                className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-3 text-[12px]">
              <div className="mb-2 px-1 text-[11px] text-slate-500">
                勾选后，AI 在需要时会自动调用对应工具（ReAct 模式）
              </div>
              {availableSkills.length === 0 && (
                <div className="px-2 py-4 text-center text-slate-400">
                  暂无可用 skill
                </div>
              )}
              {availableSkills.map((s) => {
                const active = activeSkillIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={cn(
                      "mb-1.5 flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 transition-colors",
                      active
                        ? "border-violet-200 bg-white"
                        : "border-transparent bg-white/60 hover:bg-white",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleSkill(s.id)}
                      className="mt-0.5 h-3.5 w-3.5 accent-violet-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[12px] text-slate-800">
                          {s.name}
                        </span>
                        {s.isBuiltin && (
                          <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                            内置
                          </span>
                        )}
                      </div>
                      {s.description && (
                        <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500">
                          {s.description}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {prototypes.length > 0 && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
          <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-slate-700">
            <LayoutTemplate className="h-3.5 w-3.5 text-violet-600" />
            本会话生成的原型（{prototypes.length}）
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {prototypes.map((p) => (
              <PrototypeCard
                key={p.id}
                proto={p}
                onEdit={() => setEditingProto(p)}
                onPatch={(patch) => patchPrototype(p.id, patch)}
              />
            ))}
          </div>
        </div>
      )}

      {editingProto && (
        <PrototypeEditorDrawer
          prototypeId={editingProto.id}
          title={editingProto.title}
          framework={editingProto.framework}
          previewToken={editingProto.previewToken}
          initialStatus={editingProto.status}
          initialVersion={editingProto.version || 1}
          onClose={() => setEditingProto(null)}
          onVersionChange={refreshPrototypes}
        />
      )}
    </div>
  );
}

function PrototypeCard({
  proto,
  onEdit,
  onPatch,
}: {
  proto: PrototypeMeta;
  onEdit: () => void;
  onPatch: (
    patch: Partial<Pick<PrototypeMeta, "title" | "description">>,
  ) => void;
}) {
  const previewUrl = `/preview/${proto.id}?token=${proto.previewToken}`;
  const ready = proto.status === "ready";
  const isBusy = proto.status === "pending" || proto.status === "generating";

  async function saveField(field: "title" | "description", next: string) {
    const res = await fetch(`/api/prototypes/${proto.id}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({[field]: next}),
    });
    if (!res.ok) throw new Error("保存失败");
    onPatch({[field]: next});
  }

  return (
    <div className="w-56 shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <EditableText
            value={proto.title}
            onSave={(next) => saveField("title", next)}
            multiline={false}
            maxLength={200}
            displayClassName="truncate text-[12px] font-medium text-slate-800"
            inputClassName="w-full rounded border border-blue-300 px-1.5 py-0.5 text-[12px] font-medium text-slate-800 outline-none focus:border-blue-600"
            disabled={isBusy}
          />
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-1.5 py-0.5 text-[10px]",
            proto.status === "ready" && "bg-emerald-50 text-emerald-700",
            proto.status === "generating" && "bg-amber-50 text-amber-700",
            proto.status === "pending" && "bg-slate-100 text-slate-500",
            proto.status === "error" && "bg-rose-50 text-rose-700",
          )}
        >
          {proto.status}
        </span>
      </div>
      {proto.description && (
        <div className="mt-0.5 line-clamp-2 text-[10px] text-slate-500">
          {proto.description}
        </div>
      )}
      {proto.error && (
        <div className="mt-1 line-clamp-2 text-[10px] text-rose-600">
          {proto.error}
        </div>
      )}
      <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500">
        <span>{proto.framework}</span>
        <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[9px]">
          v{proto.version || 1}
        </span>
        {ready && (
          <div className="ml-auto flex gap-1">
            <button
              onClick={onEdit}
              className="rounded bg-violet-600 px-2 py-0.5 text-white hover:bg-violet-700"
              title="在抽屉中编辑 / 修改原型"
            >
              <Pencil className="inline h-2.5 w-2.5" /> 编辑
            </button>
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded bg-blue-600 px-2 py-0.5 text-white hover:bg-blue-700"
            >
              预览
            </a>
          </div>
        )}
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
          <>
            {msg.toolCalls && msg.toolCalls.length > 0 && (
              <div className="mb-2 space-y-1">
                {msg.toolCalls.map((tc, i) => (
                  <ToolCallBubble key={i} tc={tc} />
                ))}
              </div>
            )}
            {msg.content ? (
              <MarkdownRenderer content={msg.content} />
            ) : (
              !msg.toolCalls && <div className="text-slate-400 italic">（无内容）</div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ToolCallBubble({
  tc,
  streaming,
}: {
  tc: ToolCallRecord;
  streaming?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/70 text-[12px]">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left"
      >
        <Wrench className="h-3 w-3 shrink-0 text-amber-700" />
        <span className="font-mono text-amber-800">{tc.name}</span>
        <ChevronDown
          className={cn(
            "ml-auto h-3 w-3 text-amber-700 transition-transform",
            expanded && "rotate-180",
          )}
        />
      </button>
      {expanded && (
        <div className="border-t border-amber-200 px-2 py-1.5 font-mono text-[11px] text-amber-900">
          <div className="mb-1">
            <span className="text-amber-700">args:</span>{" "}
            <span className="break-all">{tc.input || "(空)"}</span>
          </div>
          <div>
            <span className="text-amber-700">result:</span>{" "}
            {tc.preview ? (
              <span className="break-all">{tc.preview}</span>
            ) : streaming ? (
              <span className="italic">执行中...</span>
            ) : (
              <span className="italic">（无）</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
