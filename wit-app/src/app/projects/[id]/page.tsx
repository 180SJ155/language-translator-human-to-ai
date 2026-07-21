"use client";

import {useState, useEffect, useCallback, useRef, Suspense} from "react";
import {useParams, useRouter, useSearchParams} from "next/navigation";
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
  Rocket,
  FlaskConical,
  BookOpen,
  MessageCircle,
  ExternalLink,
  Bot,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {DemoBadge} from "@/components/ui/demo-badge";
import {Timeline, type TimelineTone} from "@/components/ui/timeline";
import {
  VERSION_STATUS_META,
  type VersionListItem,
  type VersionStatus,
} from "@/lib/versions/client-types";
import type {AnalysisReport} from "@/lib/repo/analyzer";
import {MarkdownRenderer} from "@/components/chat/markdown-renderer";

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

type ActiveTab =
  | "info"
  | "requirements"
  | "tasks"
  | "versions"
  | "testing"
  | "chat"
  | "docs"
  | "ai-assets";

const TAB_META: {key: ActiveTab; label: string; icon: typeof Cpu}[] = [
  {key: "info", label: "基本信息", icon: LayoutDashboard},
  {key: "requirements", label: "需求列表", icon: FileText},
  {key: "tasks", label: "任务看板", icon: LayoutGrid},
  {key: "versions", label: "版本历史", icon: Rocket},
  {key: "testing", label: "测试情况", icon: FlaskConical},
  {key: "chat", label: "代码问答", icon: Code2},
  {key: "docs", label: "项目文档", icon: Cpu},
  {key: "ai-assets", label: "AI 资产", icon: Bot},
];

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

interface ProjectRequirement {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  hasKanban?: boolean;
}

interface ProjectTask {
  id: string;
  title: string;
  status: string;
  orderIndex: number;
  requirementTitle: string | null;
  assigneeName: string | null;
  testCases:
    | {title: string; steps: string; expected: string; done?: boolean}[]
    | null;
}

const TASK_COLUMNS: {key: string; label: string}[] = [
  {key: "pending", label: "待执行"},
  {key: "in_progress", label: "AI执行中"},
  {key: "ai_completed", label: "AI已完成"},
  {key: "to_test", label: "待测试"},
  {key: "testing", label: "测试中"},
  {key: "completed", label: "已完成"},
];

function ProjectDetailInner() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);

  const [repoUrl, setRepoUrl] = useState("");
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

  const [stats, setStats] = useState<ProjectStats | null>(null);
  const [requirements, setRequirements] = useState<ProjectRequirement[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);

  const initialTab = ((): ActiveTab => {
    const t = searchParams.get("tab");
    if (t === "gene") return "docs";
    if (t === "overview") return "info";
    if (
      t === "info" ||
      t === "requirements" ||
      t === "tasks" ||
      t === "versions" ||
      t === "testing" ||
      t === "chat" ||
      t === "docs"
    )
      return t;
    return "info";
  })();
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const loadProject = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`);
    if (res.ok) {
      const data = (await res.json()) as Project;
      setProject(data);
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
        setRepoUrl((prev) => prev || data.analysis?.repoUrl || "");
        setAnalysisStatus("done");
        setIsCached(true);
      }
    }
  }, [projectId]);

  const loadStats = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/stats`);
    if (res.ok) setStats((await res.json()) as ProjectStats);
  }, [projectId]);

  const loadRequirements = useCallback(async () => {
    const res = await fetch(`/api/requirements?projectId=${projectId}`);
    if (res.ok) {
      const data = await res.json();
      setRequirements(Array.isArray(data) ? data : []);
    }
  }, [projectId]);

  const loadTasks = useCallback(async () => {
    const res = await fetch(
      `/api/tasks?projectId=${encodeURIComponent(projectId)}`,
    );
    if (res.ok) {
      const data = await res.json();
      setTasks(Array.isArray(data) ? data : []);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
    loadCachedAnalysis();
    loadStats();
    loadRequirements();
    loadTasks();
  }, [loadProject, loadCachedAnalysis, loadStats, loadRequirements, loadTasks]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({behavior: "smooth"});
  }, [chatMessages]);

  async function startAnalysis(force = false) {
    if (!repoUrl.trim()) return;

    setAnalysisStatus("streaming");
    setProgressItems([]);
    setCurrentMessage("正在连接...");
    setErrorMessage("");
    setReport(null);
    setIsCached(false);

    const body: Record<string, unknown> = {repoUrl: repoUrl.trim(), force};
    if (credBranch.trim()) body.branch = credBranch.trim();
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
                const r = data.report as AnalysisReport;
                setReport(r);
                setIsCached((data.cached as boolean | undefined) ?? false);
                setProgressItems((prev) =>
                  prev.map((p) => ({...p, done: true})),
                );
                setAnalysisStatus("done");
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

  const analysisDone = analysisStatus === "done";

  return (
    <div>
      {/* Header */}
      <div className="mb-5">
        <button
          onClick={() => router.push("/projects")}
          className="mb-3 flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回项目列表
        </button>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold">{project.name}</h1>
            {project.description && (
              <p className="mt-1 text-sm text-slate-500">
                {project.description}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/chat?projectId=${project.id}`}
              className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[12px] font-medium text-blue-700 hover:bg-blue-100"
              title="在通用 AI 对话中基于此项目的代码 / 知识库提问"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              打开 AI 对话
              <ExternalLink className="h-3 w-3 opacity-60" />
            </Link>
            {project.techStack?.length > 0 && (
              <div className="flex flex-wrap justify-end gap-1.5">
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
      </div>

      {/* Tabs */}
      <div className="mb-5 flex flex-wrap gap-1 border-b border-slate-200">
        {TAB_META.map((tab) => {
          const Icon = tab.icon;
          const disabled = tab.key === "chat" && !analysisDone;
          return (
            <button
              key={tab.key}
              onClick={() => !disabled && setActiveTab(tab.key)}
              disabled={disabled}
              className={`flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-medium transition-colors ${
                activeTab === tab.key
                  ? "border-b-2 border-blue-600 text-blue-600"
                  : "text-slate-500 hover:text-slate-700 disabled:cursor-not-allowed disabled:text-slate-300"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {tab.key === "chat" && !analysisDone && (
                <span className="ml-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">
                  需分析
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === "info" && (
        <OverviewTab
          stats={stats}
          projectId={projectId}
          report={report}
          onGoToDocs={() => setActiveTab("docs")}
        />
      )}

      {activeTab === "requirements" && (
        <RequirementsTab projectId={projectId} requirements={requirements} />
      )}

      {activeTab === "tasks" && <TasksTab tasks={tasks} />}

      {activeTab === "versions" && (
        <VersionsTab projectId={projectId} />
      )}

      {activeTab === "testing" && <TestingTab tasks={tasks} />}

      {activeTab === "chat" && (
        <ChatTab
          chatMessages={chatMessages}
          chatInput={chatInput}
          setChatInput={setChatInput}
          isChatLoading={isChatLoading}
          handleChatSend={handleChatSend}
          chatEndRef={chatEndRef}
        />
      )}

      {activeTab === "docs" && (
        <DocsTab
          project={project}
          repoUrl={repoUrl}
          setRepoUrl={setRepoUrl}
          credUsername={credUsername}
          setCredUsername={setCredUsername}
          credToken={credToken}
          setCredToken={setCredToken}
          credBranch={credBranch}
          setCredBranch={setCredBranch}
          showToken={showToken}
          setShowToken={setShowToken}
          analysisStatus={analysisStatus}
          progressItems={progressItems}
          currentMessage={currentMessage}
          report={report}
          errorMessage={errorMessage}
          isCached={isCached}
          collapsed={collapsed}
          toggle={toggle}
          startAnalysis={startAnalysis}
        />
      )}

      {activeTab === "ai-assets" && <AiAssetsTab projectId={projectId} />}
    </div>
  );
}

export default function ProjectDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-60 items-center justify-center text-sm text-slate-400">
          加载中...
        </div>
      }
    >
      <ProjectDetailInner />
    </Suspense>
  );
}

// ── Tab: 基本信息 ───────────────────────────────────────

function OverviewTab({
  stats,
  projectId,
  report,
  onGoToDocs,
}: {
  stats: ProjectStats | null;
  projectId: string;
  report: AnalysisReport | null;
  onGoToDocs: () => void;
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
    {label: "AI执行中", value: stats.statusCounts.in_progress, cls: "text-blue-600"},
    {label: "待审核", value: stats.statusCounts.ai_completed, cls: "text-amber-600"},
  ];

  return (
    <div className="space-y-5">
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Link
          href={`/requirements?projectId=${projectId}`}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
        >
          <FileText className="h-5 w-5 text-blue-500" />
          <div>
            <div className="text-[13px] font-medium text-slate-700">查看需求</div>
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
            <div className="text-[13px] font-medium text-slate-700">任务看板</div>
            <div className="text-[11px] text-slate-400">{stats.total} 个任务</div>
          </div>
        </Link>
        <button
          onClick={onGoToDocs}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40"
        >
          <Cpu className="h-5 w-5 text-blue-500" />
          <div>
            <div className="text-[13px] font-medium text-slate-700">项目基因</div>
            <div className="text-[11px] text-slate-400">
              {report ? "已完成分析" : "尚未分析"}
            </div>
          </div>
        </button>
      </div>
    </div>
  );
}

// ── Tab: 需求列表 ───────────────────────────────────────

const REQ_STATUS: Record<string, {label: string; cls: string}> = {
  draft: {label: "草稿", cls: "bg-slate-100 text-slate-600"},
  analyzing: {label: "分析中", cls: "bg-blue-50 text-blue-700"},
  clarifying: {label: "待澄清", cls: "bg-amber-50 text-amber-700"},
  confirmed: {label: "已确认", cls: "bg-emerald-50 text-emerald-700"},
  compiled: {label: "已编译", cls: "bg-violet-50 text-violet-700"},
};

function RequirementsTab({
  projectId,
  requirements,
}: {
  projectId: string;
  requirements: ProjectRequirement[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <span className="text-[13px] font-semibold text-slate-700">
          本项目需求（{requirements.length}）
        </span>
        <Link href={`/requirements/new`}>
          <Button size="sm">+ 新建需求</Button>
        </Link>
      </div>
      {requirements.length === 0 ? (
        <div className="px-4 py-12 text-center text-sm text-slate-400">
          暂无需求，
          <Link href="/requirements/new" className="text-blue-600 hover:underline">
            去创建
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-slate-50">
          {requirements.map((r) => {
            const s = REQ_STATUS[r.status] ?? REQ_STATUS.draft;
            return (
              <div
                key={r.id}
                className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50/60"
              >
                <Link
                  href={`/requirements/${r.id}`}
                  className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-700 hover:text-blue-600"
                >
                  {r.title}
                </Link>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${s.cls}`}
                >
                  {s.label}
                </span>
                <span className="hidden shrink-0 text-[11px] text-slate-400 sm:block">
                  {new Date(r.createdAt).toLocaleDateString("zh-CN")}
                </span>
                <Link
                  href={`/requirements/${r.id}/chat`}
                  className="shrink-0 text-[12px] text-blue-600 hover:underline"
                >
                  AI 对话
                </Link>
              </div>
            );
          })}
        </div>
      )}
      <input type="hidden" value={projectId} readOnly />
    </div>
  );
}

// ── Tab: 任务看板 ───────────────────────────────────────

function TasksTab({tasks}: {tasks: ProjectTask[]}) {
  if (tasks.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 py-16 text-center text-sm text-slate-400">
        本项目暂无任务
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {TASK_COLUMNS.map((col) => {
        const colTasks = tasks
          .filter((t) => t.status === col.key)
          .sort((a, b) => a.orderIndex - b.orderIndex);
        return (
          <div
            key={col.key}
            className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/80"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5">
              <span className="text-[12px] font-semibold text-slate-700">
                {col.label}
              </span>
              <span className="rounded-full bg-white px-1.5 py-0.5 text-[11px] text-slate-500">
                {colTasks.length}
              </span>
            </div>
            <div className="flex flex-col gap-2 p-2.5">
              {colTasks.length === 0 ? (
                <div className="py-6 text-center text-[11px] text-slate-300">
                  —
                </div>
              ) : (
                colTasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks/${t.id}`}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 transition-all hover:shadow-sm"
                  >
                    <div className="text-[12px] font-medium leading-snug text-slate-700">
                      {t.title}
                    </div>
                    {t.assigneeName && (
                      <div className="mt-1.5 text-[11px] text-slate-400">
                        执行人 {t.assigneeName}
                      </div>
                    )}
                  </Link>
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Tab: 版本历史 ───────────────────────────────────────

function VersionsTab({projectId}: {projectId: string}) {
  const [list, setList] = useState<VersionListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/versions?projectId=${encodeURIComponent(projectId)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`加载版本失败（${res.status}）`);
        return res.json();
      })
      .then((rows: VersionListItem[]) => {
        if (!cancelled) {
          setList(rows);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载失败");
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  if (error) {
    return <div className="py-10 text-center text-[13px] text-rose-600">{error}</div>;
  }

  if (!list) {
    return <div className="py-10 text-center text-[13px] text-slate-400">加载中...</div>;
  }

  if (list.length === 0) {
    return (
      <div className="py-10 text-center text-[13px] text-slate-400">
        本项目暂无版本，前往
        <Link href="/versions" className="mx-1 text-blue-600 hover:underline">
          版本管理
        </Link>
        创建发版计划。
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <Timeline
          className="p-5"
          items={list.map((v) => {
            const meta = VERSION_STATUS_META[v.status as VersionStatus];
            const tone: TimelineTone =
              v.status === "released"
                ? "success"
                : v.status === "rolled_back"
                  ? "danger"
                  : v.status === "reviewing"
                    ? "warning"
                    : "primary";
            return {
              time: v.releasedAt
                ? new Date(v.releasedAt).toLocaleString("zh-CN")
                : v.plannedAt
                  ? `计划 ${new Date(v.plannedAt).toLocaleString("zh-CN")}`
                  : "未排期",
              tone,
              title: (
                <Link
                  href={`/versions/${v.id}`}
                  className="flex items-center gap-2 hover:text-blue-600"
                >
                  <span className="font-semibold">{v.version}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${meta.cls}`}
                  >
                    {meta.label}
                  </span>
                </Link>
              ),
              desc: v.requirementsText || `${v.requirementCount} 个需求`,
            };
          })}
        />
      </div>
    </div>
  );
}

// ── Tab: 测试情况 ───────────────────────────────────────

function TestingTab({tasks}: {tasks: ProjectTask[]}) {
  const cases = tasks.flatMap((t) =>
    (t.testCases ?? []).map((tc) => ({
      task: t.title,
      title: tc.title,
      done: !!tc.done,
    })),
  );
  const passed = cases.filter((c) => c.done).length;
  const rate =
    cases.length === 0 ? 0 : Math.round((passed / cases.length) * 100);

  if (cases.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-[13px] text-slate-500">
          <DemoBadge label="测试情况为演示提示" />
          <span>本项目任务尚未生成测试用例。</span>
        </div>
        <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-400">
          可在任务详情中由 AI 依据验收标准生成测试用例，生成后此处展示真实用例覆盖。
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-center">
          <div className="text-2xl font-bold text-slate-800">{cases.length}</div>
          <div className="mt-1 text-[12px] text-slate-500">用例总数（真实）</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-center">
          <div className="text-2xl font-bold text-emerald-600">{passed}</div>
          <div className="mt-1 text-[12px] text-slate-500">已通过</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-center">
          <div className="text-2xl font-bold text-blue-600">{rate}%</div>
          <div className="mt-1 text-[12px] text-slate-500">通过率</div>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="divide-y divide-slate-50">
          {cases.map((c, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${c.done ? "bg-emerald-500" : "bg-slate-300"}`}
              />
              <span className="flex-1 text-slate-700">{c.title}</span>
              <span className="shrink-0 text-[11px] text-slate-400">{c.task}</span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${c.done ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
              >
                {c.done ? "通过" : "未执行"}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Tab: 代码问答 ───────────────────────────────────────

function ChatTab({
  chatMessages,
  chatInput,
  setChatInput,
  isChatLoading,
  handleChatSend,
  chatEndRef,
}: {
  chatMessages: ChatMessage[];
  chatInput: string;
  setChatInput: (v: string) => void;
  isChatLoading: boolean;
  handleChatSend: () => void;
  chatEndRef: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="flex h-[65vh] flex-col rounded-xl border border-slate-200 bg-white">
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
                <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2.5 text-[13px] text-slate-700">
                  {msg.isLoading && !msg.content ? (
                    <div className="flex items-center gap-1.5 text-slate-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      思考中...
                    </div>
                  ) : (
                    <MarkdownRenderer content={msg.content} />
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
        <div ref={chatEndRef} />
      </div>

      <div className="flex gap-2 border-t border-slate-200 p-3">
        <input
          className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-600"
          placeholder="问关于代码的问题，如：认证逻辑在哪里？"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && handleChatSend()}
          disabled={isChatLoading}
        />
        <Button onClick={handleChatSend} disabled={!chatInput.trim() || isChatLoading}>
          {isChatLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </div>
  );
}

// ── Tab: 项目文档（项目基因 / 仓库分析） ─────────────────

interface DocsTabProps {
  project: Project;
  repoUrl: string;
  setRepoUrl: (v: string) => void;
  credUsername: string;
  setCredUsername: (v: string) => void;
  credToken: string;
  setCredToken: (v: string) => void;
  credBranch: string;
  setCredBranch: (v: string) => void;
  showToken: boolean;
  setShowToken: (fn: (v: boolean) => boolean) => void;
  analysisStatus: AnalysisStatus;
  progressItems: ProgressItem[];
  currentMessage: string;
  report: AnalysisReport | null;
  errorMessage: string;
  isCached: boolean;
  collapsed: Record<string, boolean>;
  toggle: (key: string) => void;
  startAnalysis: (force?: boolean) => void;
}

// ── P4: AI 资产挂载（agent / skill / mcp）──────────────

interface AiAssetsData {
  agents: Array<{
    agentId: string;
    isDefault: boolean;
    agent: {
      id: string;
      name: string;
      description: string | null;
      isBuiltin: boolean;
    };
  }>;
  skills: Array<{
    projectId: string;
    skillId: string;
    createdAt: string;
  }>;
  mcps: Array<{
    mcpId: string;
    mcp: {
      id: string;
      name: string;
      description: string | null;
      transport: string;
    };
  }>;
}

interface AssetOption {
  id: string;
  name: string;
  description: string | null;
}

function AiAssetsTab({projectId}: {projectId: string}) {
  const [data, setData] = useState<AiAssetsData | null>(null);
  const [agents, setAgents] = useState<AssetOption[]>([]);
  const [skills, setSkills] = useState<AssetOption[]>([]);
  const [mcps, setMcps] = useState<AssetOption[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [assets, agentsRes, skillsRes, mcpsRes] = await Promise.all([
        fetch(`/api/projects/${projectId}/ai-assets`).then((r) => r.json()),
        fetch("/api/agents").then((r) => r.json()),
        fetch("/api/skills").then((r) => r.json()),
        fetch("/api/mcps").then((r) => r.json()),
      ]);
      setData(assets);
      setAgents(agentsRes || []);
      setSkills(skillsRes || []);
      setMcps(mcpsRes || []);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function mount(type: "agent" | "skill" | "mcp", targetId: string) {
    await fetch(`/api/projects/${projectId}/ai-assets`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({type, targetId}),
    });
    void load();
  }

  async function unmount(type: "agent" | "skill" | "mcp", targetId: string) {
    await fetch(
      `/api/projects/${projectId}/ai-assets?type=${type}&targetId=${encodeURIComponent(targetId)}`,
      {method: "DELETE"},
    );
    void load();
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  const mountedAgentIds = new Set((data?.agents || []).map((a) => a.agentId));
  const mountedSkillIds = new Set((data?.skills || []).map((s) => s.skillId));
  const mountedMcpIds = new Set((data?.mcps || []).map((m) => m.mcpId));

  return (
    <div className="space-y-4 p-4">
      <div className="text-[13px] text-slate-600">
        把全局的 Agent / Skill / MCP 挂载到本项目。挂载后，本项目的 AI 对话会自动激活这些资产。
      </div>

      <AssetSection
        title="挂载的 Agent"
        icon={<Bot className="h-4 w-4 text-violet-600" />}
        mounted={(data?.agents || []).map((a) => ({
          id: a.agent.id,
          name: a.agent.name,
          description: a.agent.description,
          badge: a.isDefault ? "默认" : undefined,
        }))}
        available={agents.filter((a) => !mountedAgentIds.has(a.id))}
        onMount={(id) => mount("agent", id)}
        onUnmount={(id) => unmount("agent", id)}
      />

      <AssetSection
        title="挂载的 Skill"
        icon={<Sparkles className="h-4 w-4 text-violet-600" />}
        mounted={(data?.skills || []).map((s) => ({
          id: s.skillId,
          name: s.skillId,
          description: null,
        }))}
        available={skills.filter((s) => !mountedSkillIds.has(s.id))}
        onMount={(id) => mount("skill", id)}
        onUnmount={(id) => unmount("skill", id)}
      />

      <AssetSection
        title="挂载的 MCP"
        icon={<Cpu className="h-4 w-4 text-violet-600" />}
        mounted={(data?.mcps || []).map((m) => ({
          id: m.mcp.id,
          name: m.mcp.name,
          description: m.mcp.description,
        }))}
        available={mcps.filter((m) => !mountedMcpIds.has(m.id))}
        onMount={(id) => mount("mcp", id)}
        onUnmount={(id) => unmount("mcp", id)}
      />
    </div>
  );
}

function AssetSection({
  title,
  icon,
  mounted,
  available,
  onMount,
  onUnmount,
}: {
  title: string;
  icon: React.ReactNode;
  mounted: Array<{id: string; name: string; description: string | null; badge?: string}>;
  available: AssetOption[];
  onMount: (id: string) => void;
  onUnmount: (id: string) => void;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
        {icon}
        {title}
        <span className="text-[11px] text-slate-400">
          （已挂 {mounted.length} / 可选 {available.length + mounted.length}）
        </span>
      </div>
      {mounted.length === 0 ? (
        <div className="mb-3 rounded border border-dashed border-slate-200 px-2 py-3 text-center text-[11px] text-slate-400">
          暂未挂载
        </div>
      ) : (
        <div className="mb-3 space-y-1">
          {mounted.map((m) => (
            <div
              key={m.id}
              className="flex items-center gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[12px]"
            >
              <span className="font-mono text-slate-800">{m.name}</span>
              {m.badge && (
                <span className="rounded bg-violet-100 px-1 py-0.5 text-[10px] text-violet-700">
                  {m.badge}
                </span>
              )}
              {m.description && (
                <span className="truncate text-slate-500">{m.description}</span>
              )}
              <button
                onClick={() => onUnmount(m.id)}
                className="ml-auto rounded px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50"
              >
                卸载
              </button>
            </div>
          ))}
        </div>
      )}
      {available.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[12px] text-blue-600">
            + 挂载新资产（{available.length} 个可选）
          </summary>
          <div className="mt-2 space-y-1">
            {available.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-2 rounded border border-slate-200 px-2 py-1.5 text-[12px]"
              >
                <span className="font-mono text-slate-800">{a.name}</span>
                {a.description && (
                  <span className="truncate text-slate-500">{a.description}</span>
                )}
                <button
                  onClick={() => onMount(a.id)}
                  className="ml-auto rounded bg-blue-600 px-2 py-0.5 text-[11px] text-white hover:bg-blue-700"
                >
                  挂载
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

function DocsTab(props: DocsTabProps) {
  const {
    project,
    repoUrl,
    setRepoUrl,
    credUsername,
    setCredUsername,
    credToken,
    setCredToken,
    credBranch,
    setCredBranch,
    showToken,
    setShowToken,
    analysisStatus,
    progressItems,
    currentMessage,
    report,
    errorMessage,
    isCached,
    collapsed,
    toggle,
    startAnalysis,
  } = props;

  return (
    <div>
      <div className="mb-4 flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-4 py-2.5 text-[13px] text-blue-700">
        <BookOpen className="h-4 w-4" />
        项目文档汇集仓库语义分析（项目基因）与阅读指南；分析完成后「代码问答」将解锁。
      </div>

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-slate-600" />
          <span className="text-sm font-semibold">仓库分析</span>
          {isCached && analysisStatus === "done" && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
              已缓存
            </span>
          )}
          {project.hasRepoToken && (
            <span className="flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-600">
              <KeyRound className="h-2.5 w-2.5" />
              已配置凭证
            </span>
          )}
        </div>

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

      {analysisStatus === "error" && (
        <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-500" />
          <div>
            <p className="text-[13px] font-medium text-red-700">分析失败</p>
            <p className="mt-0.5 text-xs text-red-500">{errorMessage}</p>
          </div>
        </div>
      )}

      {report && analysisStatus === "done" && (
        <ReportView report={report} collapsed={collapsed} toggle={toggle} />
      )}

      {analysisStatus === "idle" && (
        <div className="rounded-xl border border-dashed border-slate-200 py-16 text-center">
          <GitBranch className="mx-auto mb-3 h-10 w-10 text-slate-200" />
          <p className="text-sm text-slate-400">
            输入 GitHub 仓库地址，自动分析项目源码，构建项目基因文档
          </p>
        </div>
      )}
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
        <span className="text-[13px] font-semibold text-slate-700">{title}</span>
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
      <div className="rounded-xl border border-blue-100 bg-blue-50 px-5 py-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-400">
          项目概述
        </p>
        <p className="mt-1.5 text-sm font-medium text-blue-900">
          {report.overview}
        </p>
      </div>

      <Section id="tech" title="技术栈" collapsed={collapsed} toggle={toggle}>
        <div className="flex flex-wrap gap-2">
          {report.techStack?.map((t, i) => (
            <div key={i} className="rounded-lg border border-slate-200 px-3 py-1.5">
              <span className="text-[12px] font-semibold text-slate-700">
                {t.name}
              </span>
              <span className="ml-2 text-[11px] text-slate-400">{t.role}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section id="modules" title="核心模块" collapsed={collapsed} toggle={toggle}>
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
              <p className="mt-1 text-[12px] text-slate-500">{m.responsibility}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="dir" title="目录结构说明" collapsed={collapsed} toggle={toggle}>
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
          {report.directoryStructure}
        </p>
      </Section>

      <Section id="flow" title="数据流" collapsed={collapsed} toggle={toggle}>
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
          {report.dataFlow}
        </p>
      </Section>

      {report.designPatterns?.length > 0 && (
        <Section id="patterns" title="设计模式" collapsed={collapsed} toggle={toggle}>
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

      <Section id="guide" title="阅读建议" collapsed={collapsed} toggle={toggle}>
        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
          {report.readingGuide}
        </p>
      </Section>

      {report.keyInsights?.length > 0 && (
        <Section id="insights" title="关键洞察" collapsed={collapsed} toggle={toggle}>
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
