"use client";

import {useState, useEffect, useCallback, useRef} from "react";
import {useParams, useRouter} from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  GitBranch,
  RefreshCw,
  Loader2,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Send,
  Code2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  FileText,
  LayoutGrid,
  Users,
  Sparkles,
  Info,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import type {AnalysisReport} from "@/lib/repo/analyzer";

interface Project {
  id: string;
  name: string;
  description: string | null;
  techStack: string[];
  fileTree: string | null;
  createdAt: string;
  repoUrl: string | null;
  repoBranch: string | null;
  repoUsername: string | null;
  hasRepoToken: boolean;
}

type AnalysisStatus = "idle" | "streaming" | "done" | "error";

type ProgressStep =
  | "checking"
  | "cloning"
  | "indexing"
  | "reading_files"
  | "ai_analyzing"
  | "analyzing"
  | "saving";

const STEP_LABELS: Record<ProgressStep, string> = {
  checking: "检查缓存",
  cloning: "克隆仓库",
  indexing: "扫描目录",
  reading_files: "读取关键文件",
  ai_analyzing: "AI 分析中",
  analyzing: "AI 分析中",
  saving: "保存结果",
};

interface ProgressItem {
  step: ProgressStep;
  message: string;
  done: boolean;
}

type ActiveTab = "overview" | "gene" | "chat";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  toolCalls?: Array<{name: string; input: string; result?: string}>;
  isLoading?: boolean;
}

interface RoleProgress {
  role: string;
  label: string;
  total: number;
  completed: number;
  inProgress: number;
  completionRate: number;
}

interface ProjectInsight {
  type: string;
  tone: "info" | "warning";
  message: string;
}

interface ProjectStats {
  completionRate: number;
  total: number;
  statusCounts: {
    pending: number;
    in_progress: number;
    ai_completed: number;
    to_test: number;
    testing: number;
    completed: number;
  };
  requirementCount: number;
  gaps: {type: string; severity: "warning" | "danger"; message: string}[];
  roleProgress: RoleProgress[];
  insights: ProjectInsight[];
}

export default function ProjectDetailPage() {
  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;

  // ── Project data ────────────────────────────────────
  const [project, setProject] = useState<Project | null>(null);

  // ── Analysis state ──────────────────────────────────
  const [repoUrl, setRepoUrl] = useState("");

  // ── Repo credentials (for private GitLab repos) ─────
  const [credUsername, setCredUsername] = useState("");
  const [credToken, setCredToken] = useState("");
  const [credBranch, setCredBranch] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState<AnalysisStatus>("idle");
  const [progressItems, setProgressItems] = useState<ProgressItem[]>([]);
  const [currentMessage, setCurrentMessage] = useState("");
  const [report, setReport] = useState<AnalysisReport | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [isCached, setIsCached] = useState(false);

  // ── Overview state ──────────────────────────────────
  const [stats, setStats] = useState<ProjectStats | null>(null);

  // ── Chat state ──────────────────────────────────────
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // ── Collapsible sections ────────────────────────────
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  // ── Load project and cached analysis ────────────────
  const loadProject = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`);
    if (res.ok) {
      const data = (await res.json()) as Project;
      setProject(data);
      // Pre-fill repoUrl and username from saved project data
      if (data.repoUrl) setRepoUrl(data.repoUrl);
      if (data.repoBranch) setCredBranch(data.repoBranch);
      if (data.repoUsername) setCredUsername(data.repoUsername);
    }
  }, [projectId]);

  const loadCachedAnalysis = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/repo-analysis`);
    if (res.ok) {
      const data = (await res.json()) as {
        analysis: {report: AnalysisReport; repoUrl: string} | null;
      };
      if (data.analysis?.report) {
        setReport(data.analysis.report);
        // Only set repoUrl from analysis if not already loaded from project
        setRepoUrl((prev) => prev || data.analysis?.repoUrl || "");
        setAnalysisStatus("done");
        setIsCached(true);
      }
    }
  }, [projectId]);

  const loadStats = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/stats`);
    if (res.ok) {
      setStats((await res.json()) as ProjectStats);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
    loadCachedAnalysis();
    loadStats();
  }, [loadProject, loadCachedAnalysis, loadStats]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({behavior: "smooth"});
  }, [chatMessages]);

  // ── Trigger analysis (POST + fetch ReadableStream SSE) ──
  async function startAnalysis(force = false) {
    if (!repoUrl.trim()) return;

    setAnalysisStatus("streaming");
    setProgressItems([]);
    setCurrentMessage("正在连接...");
    setErrorMessage("");
    setReport(null);
    setIsCached(false);

    const body: Record<string, unknown> = {
      repoUrl: repoUrl.trim(),
      force,
    };
    // Include branch if filled
    if (credBranch.trim()) {
      body.branch = credBranch.trim();
    }
    // Include credentials only if both fields are filled
    if (credUsername.trim() && credToken.trim()) {
      body.username = credUsername.trim();
      body.password = credToken.trim();
    }

    try {
      const res = await fetch(
        `/api/projects/${projectId}/repo-analysis/stream`,
        {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(body),
        },
      );

      if (!res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "message";

      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (line === "") {
            currentEvent = "message";
          } else if (line.startsWith("event: ")) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith("data: ")) {
            try {
              const data = JSON.parse(line.slice(6)) as Record<string, unknown>;

              if (currentEvent === "progress") {
                const step = data.step as ProgressStep;
                const message = data.message as string;
                setCurrentMessage(message);
                setProgressItems((prev) => {
                  const updated = prev.map((p) =>
                    p.step === step ? {...p, done: false} : {...p, done: true},
                  );
                  if (!updated.find((p) => p.step === step)) {
                    updated.push({step, message, done: false});
                  } else {
                    const idx = updated.findIndex((p) => p.step === step);
                    if (idx !== -1) updated[idx] = {step, message, done: false};
                  }
                  return updated;
                });
              } else if (currentEvent === "done") {
                const report = data.report as AnalysisReport;
                setReport(report);
                setIsCached((data.cached as boolean | undefined) ?? false);
                setProgressItems((prev) =>
                  prev.map((p) => ({...p, done: true})),
                );
                setAnalysisStatus("done");
                // Reload project to get updated hasRepoToken
                loadProject();
              } else if (currentEvent === "error") {
                setErrorMessage(
                  (data.message as string | undefined) ?? "分析失败，请重试",
                );
                setAnalysisStatus("error");
              }
            } catch {
              // ignore JSON parse errors
            }
          }
        }
      }
    } catch (err) {
      setErrorMessage(`连接失败：${String(err)}`);
      setAnalysisStatus("error");
    }
  }

  // ── Code Q&A ─────────────────────────────────────────
  async function handleChatSend() {
    if (!chatInput.trim() || isChatLoading) return;

    const question = chatInput.trim();
    setChatInput("");

    const userMsg: ChatMessage = {role: "user", content: question};
    const assistantMsg: ChatMessage = {
      role: "assistant",
      content: "",
      toolCalls: [],
      isLoading: true,
    };

    setChatMessages((prev) => [...prev, userMsg, assistantMsg]);
    setIsChatLoading(true);

    const history = chatMessages
      .filter((m) => !m.isLoading)
      .map((m) => ({role: m.role, content: m.content}));

    try {
      const res = await fetch(`/api/projects/${projectId}/repo-analysis/chat`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({question, history}),
      });

      if (!res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});

        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = JSON.parse(line.slice(6)) as {
            type: string;
            toolName?: string;
            toolInput?: string;
            preview?: string;
            content?: string;
            message?: string;
          };

          if (payload.type === "tool_call") {
            setChatMessages((prev) => {
              const lastIdx = prev.length - 1;
              const last = prev[lastIdx];
              if (last.role !== "assistant") return prev;
              return [
                ...prev.slice(0, lastIdx),
                {
                  ...last,
                  toolCalls: [
                    ...(last.toolCalls ?? []),
                    {
                      name: payload.toolName ?? "",
                      input: payload.toolInput ?? "",
                    },
                  ],
                },
              ];
            });
          } else if (payload.type === "tool_result") {
            setChatMessages((prev) => {
              const lastIdx = prev.length - 1;
              const last = prev[lastIdx];
              if (last.role !== "assistant" || !last.toolCalls?.length)
                return prev;
              const toolCalls = last.toolCalls.map((tc, i) =>
                i === last.toolCalls!.length - 1 && !tc.result
                  ? {...tc, result: payload.preview ?? ""}
                  : tc,
              );
              return [...prev.slice(0, lastIdx), {...last, toolCalls}];
            });
          } else if (payload.type === "token") {
            setChatMessages((prev) => {
              const lastIdx = prev.length - 1;
              const last = prev[lastIdx];
              if (last.role !== "assistant") return prev;
              return [
                ...prev.slice(0, lastIdx),
                {...last, content: last.content + (payload.content ?? "")},
              ];
            });
          } else if (payload.type === "done") {
            setChatMessages((prev) => {
              const lastIdx = prev.length - 1;
              const last = prev[lastIdx];
              if (last.role !== "assistant") return prev;
              return [...prev.slice(0, lastIdx), {...last, isLoading: false}];
            });
          } else if (payload.type === "error") {
            setChatMessages((prev) => {
              const lastIdx = prev.length - 1;
              const last = prev[lastIdx];
              if (last.role !== "assistant") return prev;
              return [
                ...prev.slice(0, lastIdx),
                {
                  ...last,
                  content: `错误：${payload.message}`,
                  isLoading: false,
                },
              ];
            });
          }
        }
      }
    } catch (err) {
      setChatMessages((prev) => {
        const lastIdx = prev.length - 1;
        const last = prev[lastIdx];
        if (last.role !== "assistant") return prev;
        return [
          ...prev.slice(0, lastIdx),
          {...last, content: `请求失败：${String(err)}`, isLoading: false},
        ];
      });
    } finally {
      setIsChatLoading(false);
    }
  }

  // ── Render ────────────────────────────────────────────

  const toggle = (key: string) =>
    setCollapsed((prev) => ({...prev, [key]: !prev[key]}));

  if (!project) {
    return (
      <div className="flex h-60 items-center justify-center text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        加载中...
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <button
          onClick={() => router.push("/projects")}
          className="mb-3 flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回项目列表
        </button>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold">{project.name}</h1>
            {project.description && (
              <p className="mt-1 text-sm text-slate-500">
                {project.description}
              </p>
            )}
          </div>
          {project.techStack?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {project.techStack.map((t, i) => (
                <span
                  key={i}
                  className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-600"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-5 flex gap-1 border-b border-slate-200">
        {(["overview", "gene", "chat"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            disabled={tab === "chat" && analysisStatus !== "done"}
            className={`px-4 py-2.5 text-[13px] font-medium transition-colors ${
              activeTab === tab
                ? "border-b-2 border-blue-600 text-blue-600"
                : "text-slate-500 hover:text-slate-700 disabled:cursor-not-allowed disabled:text-slate-300"
            }`}
          >
            {tab === "overview" ? (
              <>
                <LayoutDashboard className="mr-1.5 inline h-3.5 w-3.5" />
                概览
              </>
            ) : tab === "gene" ? (
              <>
                <Cpu className="mr-1.5 inline h-3.5 w-3.5" />
                项目基因
              </>
            ) : (
              <>
                <Code2 className="mr-1.5 inline h-3.5 w-3.5" />
                代码问答
                {analysisStatus !== "done" && (
                  <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">
                    完成分析后解锁
                  </span>
                )}
              </>
            )}
          </button>
        ))}
      </div>

      {/* ── Tab: 概览 ─────────────────────────────────── */}
      {activeTab === "overview" && (
        <OverviewTab
          stats={stats}
          projectId={projectId}
          report={report}
          onGoToGene={() => setActiveTab("gene")}
        />
      )}

      {/* ── Tab: 项目基因 ───────────────────────────── */}
      {activeTab === "gene" && (
        <div>
          {/* Repo URL input */}
          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
            {/* Header */}
            <div className="mb-3 flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-slate-600" />
              <span className="text-sm font-semibold">仓库分析</span>
              {isCached && analysisStatus === "done" && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                  已缓存
                </span>
              )}
              {project?.hasRepoToken && (
                <span className="flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-600">
                  <KeyRound className="h-2.5 w-2.5" />
                  已配置凭证
                </span>
              )}
            </div>

            {/* URL input row */}
            <div className="flex gap-2">
              <input
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-600"
                placeholder="https://github.com/owner/repo 或 https://gitlab.company.com/group/repo"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" &&
                  analysisStatus !== "streaming" &&
                  void startAnalysis()
                }
                disabled={analysisStatus === "streaming"}
              />
              <Button
                onClick={() => void startAnalysis(false)}
                disabled={!repoUrl.trim() || analysisStatus === "streaming"}
              >
                {analysisStatus === "streaming" ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    分析中...
                  </>
                ) : (
                  "开始分析"
                )}
              </Button>
              {analysisStatus === "done" && (
                <Button
                  variant="outline"
                  onClick={() => void startAnalysis(true)}
                  title="强制重新分析（忽略缓存）"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            {/* Branch input — always visible */}
            <div className="mt-2 flex items-center gap-2">
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                className="w-48 rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] outline-none focus:border-blue-600"
                placeholder="分支（留空使用默认分支）"
                value={credBranch}
                onChange={(e) => setCredBranch(e.target.value)}
                disabled={analysisStatus === "streaming"}
              />
            </div>

            {/* Credentials panel — shown for non-GitHub repos */}
            {repoUrl.trim() && !repoUrl.includes("github.com") && (
              <div className="mt-3 rounded-lg border border-amber-100 bg-amber-50 p-3">
                <p className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-amber-700">
                  <KeyRound className="h-3.5 w-3.5" />
                  检测到非 GitHub 仓库，请填写访问凭证（留空则匿名访问）
                </p>
                <div className="flex gap-2">
                  <input
                    className="w-36 rounded-md border border-amber-200 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-500"
                    placeholder="用户名"
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    disabled={analysisStatus === "streaming"}
                    autoComplete="username"
                  />
                  <div className="relative flex-1">
                    <input
                      className="w-full rounded-md border border-amber-200 bg-white px-2.5 py-1.5 pr-8 text-[12px] outline-none focus:border-blue-500"
                      placeholder="密码 或 Personal Access Token（推荐）"
                      type={showToken ? "text" : "password"}
                      value={credToken}
                      onChange={(e) => setCredToken(e.target.value)}
                      disabled={analysisStatus === "streaming"}
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      onClick={() => setShowToken((v) => !v)}
                      tabIndex={-1}
                    >
                      {showToken ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] text-amber-600">
                  凭证经 AES-256 加密后保存，下次分析自动使用 · 推荐使用 GitLab
                  Personal Access Token
                </p>
              </div>
            )}

            <p className="mt-2 text-xs text-slate-400">
              支持 GitHub 公开仓库 及 GitLab 私有仓库 ·
              分析后技术栈和目录结构将自动同步到项目信息
            </p>
          </div>

          {/* Progress */}
          {analysisStatus === "streaming" && (
            <div className="mb-6 rounded-xl border border-blue-100 bg-blue-50 p-5">
              <p className="mb-3 text-[13px] font-medium text-blue-700">
                {currentMessage}
              </p>
              <div className="space-y-2">
                {progressItems.map((item, i) => (
                  <div key={i} className="flex items-center gap-2">
                    {item.done ? (
                      <CheckCircle className="h-4 w-4 flex-shrink-0 text-emerald-500" />
                    ) : (
                      <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-blue-500" />
                    )}
                    <span
                      className={`text-[12px] ${item.done ? "text-slate-500" : "font-medium text-blue-700"}`}
                    >
                      {STEP_LABELS[item.step] ?? item.step} — {item.message}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Error */}
          {analysisStatus === "error" && (
            <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4">
              <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500" />
              <div>
                <p className="text-[13px] font-medium text-red-700">分析失败</p>
                <p className="mt-0.5 text-xs text-red-500">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* Report */}
          {report && analysisStatus === "done" && (
            <ReportView report={report} collapsed={collapsed} toggle={toggle} />
          )}

          {/* Empty state */}
          {analysisStatus === "idle" && (
            <div className="rounded-xl border border-dashed border-slate-200 py-16 text-center">
              <GitBranch className="mx-auto mb-3 h-10 w-10 text-slate-200" />
              <p className="text-sm text-slate-400">
                输入 GitHub 仓库地址，自动分析项目源码
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── Tab: 代码问答 ────────────────────────────── */}
      {activeTab === "chat" && (
        <div className="flex h-[65vh] flex-col rounded-xl border border-slate-200 bg-white">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4">
            {chatMessages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Code2 className="mb-3 h-10 w-10 text-slate-200" />
                <p className="text-sm text-slate-400">
                  针对源码提问，AI 会主动查找代码来回答
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {[
                    "数据库连接在哪里配置？",
                    "认证逻辑是怎么实现的？",
                    "项目的入口文件是什么？",
                  ].map((q) => (
                    <button
                      key={q}
                      onClick={() => setChatInput(q)}
                      className="rounded-full border border-slate-200 px-3 py-1.5 text-xs text-slate-500 hover:border-blue-300 hover:text-blue-600"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chatMessages.map((msg, i) => (
              <div
                key={i}
                className={`mb-4 ${msg.role === "user" ? "flex justify-end" : ""}`}
              >
                {msg.role === "user" ? (
                  <div className="max-w-[70%] rounded-2xl rounded-tr-sm bg-blue-600 px-4 py-2.5 text-[13px] text-white">
                    {msg.content}
                  </div>
                ) : (
                  <div className="max-w-[90%]">
                    {/* Tool calls */}
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="mb-2 space-y-1">
                        {msg.toolCalls.map((tc, ti) => (
                          <div
                            key={ti}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                              <Code2 className="h-3 w-3" />
                              {tc.name}(
                              {(() => {
                                try {
                                  const a = JSON.parse(tc.input) as Record<
                                    string,
                                    string
                                  >;
                                  return Object.values(a)[0] ?? "";
                                } catch {
                                  return tc.input;
                                }
                              })()}
                              )
                            </div>
                            {tc.result && (
                              <p className="mt-1 line-clamp-2 text-[10px] text-slate-400">
                                {tc.result}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {/* Answer */}
                    <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2.5 text-[13px] text-slate-700">
                      {msg.isLoading && !msg.content ? (
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          思考中...
                        </div>
                      ) : (
                        <pre className="whitespace-pre-wrap font-sans">
                          {msg.content}
                        </pre>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* Input */}
          <div className="flex gap-2 border-t border-slate-200 p-3">
            <input
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-600"
              placeholder="问关于代码的问题，如：认证逻辑在哪里？"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) =>
                e.key === "Enter" && !e.shiftKey && handleChatSend()
              }
              disabled={isChatLoading}
            />
            <Button
              onClick={handleChatSend}
              disabled={!chatInput.trim() || isChatLoading}
            >
              {isChatLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Overview tab ────────────────────────────────────────

function OverviewTab({
  stats,
  projectId,
  report,
  onGoToGene,
}: {
  stats: ProjectStats | null;
  projectId: string;
  report: AnalysisReport | null;
  onGoToGene: () => void;
}) {
  if (!stats) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        加载概览...
      </div>
    );
  }

  const cards = [
    {label: "需求总数", value: stats.requirementCount, cls: "text-slate-800"},
    {label: "任务总数", value: stats.total, cls: "text-slate-800"},
    {
      label: "AI执行中",
      value: stats.statusCounts.in_progress,
      cls: "text-blue-600",
    },
    {
      label: "待审核",
      value: stats.statusCounts.ai_completed,
      cls: "text-amber-600",
    },
  ];

  return (
    <div className="space-y-5">
      {/* Completion progress */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[13px] font-semibold text-slate-700">
            总体完成率
          </span>
          <span className="text-2xl font-bold text-slate-900">
            {stats.completionRate}%
          </span>
        </div>
        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{width: `${stats.completionRate}%`}}
          />
        </div>
        <div className="mt-2 flex items-center gap-4 text-[12px] text-slate-500">
          <span>已完成 {stats.statusCounts.completed}</span>
          <span>待执行 {stats.statusCounts.pending}</span>
          <span>共 {stats.total} 个任务</span>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-4 gap-4">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className={`text-2xl font-bold ${c.cls}`}>{c.value}</div>
            <div className="mt-1 text-[12px] text-slate-500">{c.label}</div>
          </div>
        ))}
      </div>

      {/* Role-based progress */}
      {stats.roleProgress.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
            <Users className="h-4 w-4 text-blue-500" />
            按角色进度
          </div>
          <div className="space-y-3.5">
            {stats.roleProgress.map((r) => (
              <div key={r.role}>
                <div className="mb-1 flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-2">
                    <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-600">
                      {r.label}
                    </span>
                    {r.inProgress > 0 && (
                      <span className="text-blue-500">
                        {r.inProgress} 个执行中
                      </span>
                    )}
                  </span>
                  <span className="text-slate-500">
                    {r.completed}/{r.total} · {r.completionRate}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-500 transition-all"
                    style={{width: `${r.completionRate}%`}}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI insights */}
      {stats.insights.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
            <Sparkles className="h-4 w-4 text-violet-500" />
            AI 洞察
          </div>
          <div className="space-y-2">
            {stats.insights.map((ins, i) => (
              <div
                key={i}
                className={`flex items-start gap-2 rounded-lg px-3 py-2.5 text-[13px] ${
                  ins.tone === "warning"
                    ? "bg-amber-50 text-amber-700"
                    : "bg-slate-50 text-slate-600"
                }`}
              >
                {ins.tone === "warning" ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-blue-400" />
                )}
                <span>{ins.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Gap analysis */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          计划差距分析
        </div>
        {stats.gaps.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2.5 text-[13px] text-emerald-700">
            <CheckCircle className="h-4 w-4" />
            暂无风险项，项目进展顺利
          </div>
        ) : (
          <div className="space-y-2">
            {stats.gaps.map((g, i) => (
              <div
                key={i}
                className={`flex items-start gap-2 rounded-lg px-3 py-2.5 text-[13px] ${
                  g.severity === "danger"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span>{g.message}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick links */}
      <div className="grid grid-cols-3 gap-4">
        <Link
          href={`/requirements?projectId=${projectId}`}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
        >
          <FileText className="h-5 w-5 text-blue-500" />
          <div>
            <div className="text-[13px] font-medium text-slate-700">
              查看需求
            </div>
            <div className="text-[11px] text-slate-400">
              {stats.requirementCount} 个需求
            </div>
          </div>
        </Link>
        <Link
          href="/tasks"
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
        >
          <LayoutGrid className="h-5 w-5 text-blue-500" />
          <div>
            <div className="text-[13px] font-medium text-slate-700">
              任务看板
            </div>
            <div className="text-[11px] text-slate-400">
              {stats.total} 个任务
            </div>
          </div>
        </Link>
        <button
          onClick={onGoToGene}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40"
        >
          <Cpu className="h-5 w-5 text-blue-500" />
          <div>
            <div className="text-[13px] font-medium text-slate-700">
              项目基因
            </div>
            <div className="text-[11px] text-slate-400">
              {report ? "已完成分析" : "尚未分析"}
            </div>
          </div>
        </button>
      </div>
    </div>
  );
}

// ── Report display component ────────────────────────────

function Section({
  id,
  title,
  collapsed,
  toggle,
  children,
}: {
  id: string;
  title: string;
  collapsed: Record<string, boolean>;
  toggle: (key: string) => void;
  children: React.ReactNode;
}) {
  const isCollapsed = collapsed[id];
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <button
        onClick={() => toggle(id)}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left"
      >
        <span className="text-[13px] font-semibold text-slate-700">
          {title}
        </span>
        {isCollapsed ? (
          <ChevronRight className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        )}
      </button>
      {!isCollapsed && (
        <div className="border-t border-slate-100 px-5 py-4">{children}</div>
      )}
    </div>
  );
}

function ReportView({
  report,
  collapsed,
  toggle,
}: {
  report: AnalysisReport;
  collapsed: Record<string, boolean>;
  toggle: (key: string) => void;
}) {
  return (
    <div className="space-y-3">
      {/* Overview */}
      <div className="rounded-xl border border-blue-100 bg-blue-50 px-5 py-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-400">
          项目概述
        </p>
        <p className="mt-1.5 text-sm font-medium text-blue-900">
          {report.overview}
        </p>
      </div>

      {/* Tech stack */}
      <Section id="tech" title="技术栈" collapsed={collapsed} toggle={toggle}>
        <div className="flex flex-wrap gap-2">
          {report.techStack?.map((t, i) => (
            <div
              key={i}
              className="rounded-lg border border-slate-200 px-3 py-1.5"
            >
              <span className="text-[12px] font-semibold text-slate-700">
                {t.name}
              </span>
              <span className="ml-2 text-[11px] text-slate-400">{t.role}</span>
            </div>
          ))}
        </div>
      </Section>

      {/* Core modules */}
      <Section
        id="modules"
        title="核心模块"
        collapsed={collapsed}
        toggle={toggle}
      >
        <div className="space-y-2">
          {report.coreModules?.map((m, i) => (
            <div key={i} className="rounded-lg bg-slate-50 px-4 py-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-semibold text-slate-700">
                  {m.name}
                </span>
                <code className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">
                  {m.path}
                </code>
              </div>
              <p className="mt-1 text-[12px] text-slate-500">
                {m.responsibility}
              </p>
            </div>
          ))}
        </div>
      </Section>

      {/* Directory structure */}
      <Section
        id="dir"
        title="目录结构说明"
        collapsed={collapsed}
        toggle={toggle}
      >
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
          {report.directoryStructure}
        </p>
      </Section>

      {/* Data flow */}
      <Section id="flow" title="数据流" collapsed={collapsed} toggle={toggle}>
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
          {report.dataFlow}
        </p>
      </Section>

      {/* Design patterns */}
      {report.designPatterns?.length > 0 && (
        <Section
          id="patterns"
          title="设计模式"
          collapsed={collapsed}
          toggle={toggle}
        >
          <div className="flex flex-wrap gap-2">
            {report.designPatterns.map((p, i) => (
              <span
                key={i}
                className="rounded-full bg-violet-50 px-3 py-1 text-[12px] font-medium text-violet-600"
              >
                {p}
              </span>
            ))}
          </div>
        </Section>
      )}

      {/* Reading guide */}
      <Section
        id="guide"
        title="阅读建议"
        collapsed={collapsed}
        toggle={toggle}
      >
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
          {report.readingGuide}
        </p>
      </Section>

      {/* Key insights */}
      {report.keyInsights?.length > 0 && (
        <Section
          id="insights"
          title="关键洞察"
          collapsed={collapsed}
          toggle={toggle}
        >
          <ul className="space-y-1.5">
            {report.keyInsights.map((insight, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-blue-400" />
                <span className="text-[13px] text-slate-600">{insight}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
