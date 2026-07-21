"use client";

import {useState, useEffect, use} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Copy,
  Check,
  FolderOpen,
  FileText,
  Trash2,
  Clock,
  Loader2,
  CheckCircle,
  Square,
  GitBranch,
  AlertCircle,
  RotateCcw,
  FlaskConical,
  Pencil,
  Sparkles,
} from "lucide-react";
import {cn, copyToClipboard} from "@/lib/utils";

interface AcceptanceItem {
  text: string;
  done: boolean;
}

interface TestCase {
  title: string;
  steps: string;
  expected: string;
  done?: boolean;
}

interface TestCaseRow {
  id: string;
  caseNo: string;
  title: string;
  type: string;
  priority: string;
  steps: {action: string; expected?: string}[];
  expectedResult: string | null;
  status: "draft" | "active" | "deprecated";
  source: string;
  lastRunStatus: string | null;
}

interface SchedulerJob {
  id: string;
  status: string;
  branchName: string | null;
  reviewGrade: string | null;
  resultSummary: string | null;
  errorMessage: string | null;
  attemptCount: number;
  startedAt: string | null;
  finishedAt: string | null;
}

interface Task {
  id: string;
  title: string;
  cursorInstruction: string | null;
  acceptanceCriteria: AcceptanceItem[] | null;
  specItemIds: string[] | null;
  status:
    | "pending"
    | "in_progress"
    | "ai_completed"
    | "to_test"
    | "testing"
    | "completed";
  branchName: string | null;
  orderIndex: number;
  projectId: string;
  projectName: string | null;
  requirementId: string | null;
  requirementTitle: string | null;
  createdAt: string;
  schedulerJob: SchedulerJob | null;
}

const STATUS_CONFIG = {
  pending: {
    label: "待执行",
    icon: Clock,
    color: "text-slate-500",
    bg: "bg-slate-100",
    border: "border-slate-200",
  },
  in_progress: {
    label: "AI执行中",
    icon: Loader2,
    color: "text-blue-600",
    bg: "bg-blue-50",
    border: "border-blue-200",
  },
  ai_completed: {
    label: "AI已完成",
    icon: AlertCircle,
    color: "text-amber-600",
    bg: "bg-amber-50",
    border: "border-amber-200",
  },
  to_test: {
    label: "待测试",
    icon: FlaskConical,
    color: "text-cyan-600",
    bg: "bg-cyan-50",
    border: "border-cyan-200",
  },
  testing: {
    label: "测试中",
    icon: Loader2,
    color: "text-indigo-600",
    bg: "bg-indigo-50",
    border: "border-indigo-200",
  },
  completed: {
    label: "已完成",
    icon: CheckCircle,
    color: "text-emerald-600",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
  },
} as const;

const GRADE_STYLES: Record<string, string> = {
  A: "bg-emerald-100 text-emerald-700 border-emerald-200",
  B: "bg-blue-100 text-blue-700 border-blue-200",
  C: "bg-amber-100 text-amber-700 border-amber-200",
  D: "bg-red-100 text-red-700 border-red-200",
};

export default function TaskDetailPage({
  params,
}: {
  params: Promise<{id: string}>;
}) {
  const {id} = use(params);
  const router = useRouter();
  const [task, setTask] = useState<Task | null>(null);
  const [testCases, setTestCases] = useState<TestCaseRow[]>([]);
  const [availableSpecItems, setAvailableSpecItems] = useState<
    Array<{id: string; code: string; title: string; status: string}>
  >([]);
  const [editingSpecLinks, setEditingSpecLinks] = useState(false);
  const [pendingSpecIds, setPendingSpecIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [branchCopied, setBranchCopied] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [updatingCriteria, setUpdatingCriteria] = useState(false);
  const [generatingTests, setGeneratingTests] = useState(false);

  useEffect(() => {
    fetch(`/api/tasks/${id}`)
      .then((r) => r.json())
      .then((data) => {
        setTask(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [id]);

  const fetchTestCases = async () => {
    try {
      const res = await fetch(`/api/tasks/${id}/test-cases`);
      if (!res.ok) return;
      const data = await res.json();
      setTestCases(data.items ?? []);
    } catch {
      // ignore
    }
  };

  // 拉需求下的 spec_items，用于手动改关联
  useEffect(() => {
    if (!task?.requirementId) return;
    fetch(`/api/requirements/${task.requirementId}/spec-items`)
      .then((r) => r.json())
      .then((data) => {
        setAvailableSpecItems(data.items ?? []);
      })
      .catch(() => {
        // ignore
      });
  }, [task?.requirementId]);

  useEffect(() => {
    fetchTestCases();
  }, [id]);

  async function handleStatusChange(newStatus: string) {
    if (!task || updatingStatus) return;
    setUpdatingStatus(true);
    await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({status: newStatus}),
    });
    setTask((prev) =>
      prev ? {...prev, status: newStatus as Task["status"]} : prev,
    );
    setUpdatingStatus(false);
  }

  async function handleDelete() {
    await fetch(`/api/tasks/${id}`, {method: "DELETE"});
    router.push("/tasks");
  }

  async function handleGenerateTests() {
    if (!task || generatingTests) return;
    setGeneratingTests(true);
    try {
      const res = await fetch(`/api/tasks/${id}/test-cases`, {method: "POST"});
      if (!res.ok) return;
      // 切到表后：POST 把用例写表，UI 重新拉一次
      await fetchTestCases();
      // 若任务处于 AI 已完成，触发"待测试"流转
      if (task.status === "ai_completed") {
        await fetch(`/api/tasks/${id}`, {
          method: "PATCH",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({status: "to_test"}),
        });
        setTask((prev) => (prev ? {...prev, status: "to_test"} : prev));
      }
    } finally {
      setGeneratingTests(false);
    }
  }

  async function handleTestCaseToggle(caseId: string) {
    const current = testCases;
    const target = current.find((tc) => tc.id === caseId);
    if (!target) return;
    const nextStatus = target.status === "active" ? "draft" : "active";
    // 乐观更新
    setTestCases((prev) =>
      prev.map((tc) =>
        tc.id === caseId ? {...tc, status: nextStatus} : tc,
      ),
    );
    try {
      await fetch(`/api/test-cases/${caseId}`, {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({status: nextStatus}),
      });
    } catch {
      setTestCases(current);
    }
  }

  async function handleCopy() {
    if (!task?.cursorInstruction) return;
    await copyToClipboard(task.cursorInstruction);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleBranchCopy() {
    if (!task?.branchName) return;
    await copyToClipboard(`git checkout ${task.branchName}`);
    setBranchCopied(true);
    setTimeout(() => setBranchCopied(false), 2000);
  }

  function startEditSpecLinks() {
    setPendingSpecIds(task?.specItemIds ?? []);
    setEditingSpecLinks(true);
  }

  function togglePendingSpecId(id: string) {
    setPendingSpecIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function saveSpecLinks() {
    if (!task) return;
    const prev = task.specItemIds ?? [];
    setTask({...task, specItemIds: pendingSpecIds});
    setEditingSpecLinks(false);
    try {
      await fetch(`/api/tasks/${id}`, {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({specItemIds: pendingSpecIds}),
      });
    } catch {
      setTask({...task, specItemIds: prev});
    }
  }

  async function handleCriteriaToggle(index: number) {
    if (!task || updatingCriteria) return;
    const currentCriteria = task.acceptanceCriteria ?? [];
    const updated = currentCriteria.map((item, i) =>
      i === index ? {...item, done: !item.done} : item,
    );
    setTask((prev) => (prev ? {...prev, acceptanceCriteria: updated} : prev));
    setUpdatingCriteria(true);
    try {
      await fetch(`/api/tasks/${id}`, {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({acceptanceCriteria: updated}),
      });
    } catch {
      setTask((prev) =>
        prev ? {...prev, acceptanceCriteria: currentCriteria} : prev,
      );
    } finally {
      setUpdatingCriteria(false);
    }
  }

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-400">
        加载中...
      </div>
    );
  }

  if (!task) {
    return (
      <div className="flex h-48 flex-col items-center justify-center gap-3">
        <p className="text-sm text-slate-500">任务不存在</p>
        <Link href="/tasks" className="text-sm text-blue-600 hover:underline">
          返回看板
        </Link>
      </div>
    );
  }

  const statusCfg = STATUS_CONFIG[task.status];
  const StatusIcon = statusCfg.icon;
  const criteria = task.acceptanceCriteria ?? [];
  const doneCnt = criteria.filter((c) => c.done).length;
  const job = task.schedulerJob;

  return (
    <div className="flex flex-col" style={{height: "calc(100vh - 88px)"}}>
      {/* Top bar */}
      <div className="mb-2 flex shrink-0 items-center justify-between">
        <button
          onClick={() => router.back()}
          className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          返回看板
        </button>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium",
              statusCfg.bg,
              statusCfg.border,
              statusCfg.color,
            )}
          >
            <StatusIcon className="h-3.5 w-3.5" />
            {statusCfg.label}
          </span>

          <button
            onClick={handleCopy}
            disabled={!task.cursorInstruction}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors",
              copied
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700",
              !task.cursorInstruction && "cursor-not-allowed opacity-40",
            )}
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {copied ? "已复制" : "复制全部指令"}
          </button>

          <button
            onClick={() => setConfirmDelete(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-500"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Title + meta */}
      <div className="mb-3 shrink-0 rounded-xl border border-slate-200 bg-white p-5">
        <h1
          className={cn(
            "mb-3 text-xl font-bold",
            task.status === "completed" && "text-slate-400 line-through",
          )}
        >
          {task.title}
        </h1>
        <div className="flex flex-wrap items-center gap-4 text-[13px] text-slate-500">
          {task.projectName && (
            <span className="flex items-center gap-1.5">
              <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
              {task.projectName}
            </span>
          )}
          {task.requirementTitle && task.requirementId && (
            <Link
              href={`/requirements/${task.requirementId}/output`}
              className="flex items-center gap-1.5 text-blue-600 hover:underline"
            >
              <FileText className="h-3.5 w-3.5" />
              {task.requirementTitle}
            </Link>
          )}
          {task.createdAt && (
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              创建于{" "}
              {new Date(task.createdAt).toLocaleDateString("zh-CN", {
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
        </div>
      </div>

      {/* Main content row — fills remaining height */}
      <div className="flex min-h-0 flex-1 items-stretch gap-4">
        {/* Cursor instruction panel */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-[13px] font-semibold text-slate-700">
              Cursor 开发指令
            </h2>
          </div>
          {task.cursorInstruction ? (
            <pre className="flex-1 overflow-auto rounded-b-xl bg-slate-900 px-6 py-5 font-mono text-[12px] leading-7 text-slate-300 whitespace-pre-wrap">
              {task.cursorInstruction}
            </pre>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
              暂无开发指令
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div className="flex w-64 min-h-0 shrink-0 flex-col gap-3">
          {/* Branch info — only shown when ai_completed or has branch */}
          {task.branchName && (
            <div className="shrink-0 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-amber-700">
                <GitBranch className="h-3.5 w-3.5" />
                分支信息
              </h3>
              <button
                onClick={handleBranchCopy}
                className="flex w-full items-center gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 text-left transition-colors hover:bg-amber-50"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-amber-800">
                  {task.branchName}
                </span>
                {branchCopied ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                )}
              </button>
              <p className="mt-2 text-[10px] text-amber-600">
                点击复制 git checkout 命令
              </p>
            </div>
          )}

          {/* Scheduler job info */}
          {job && (
            <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-[13px] font-semibold text-slate-700">
                AI 执行信息
              </h3>
              <div className="flex flex-col gap-2 text-[12px]">
                {job.reviewGrade && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">评级</span>
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[11px] font-bold",
                        GRADE_STYLES[job.reviewGrade] ??
                          "bg-slate-100 text-slate-600 border-slate-200",
                      )}
                    >
                      {job.reviewGrade}
                    </span>
                  </div>
                )}
                {job.attemptCount > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">迭代次数</span>
                    <span className="font-medium text-slate-700">
                      {job.attemptCount}
                    </span>
                  </div>
                )}
                {job.resultSummary && (
                  <div className="mt-1 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600">
                    {job.resultSummary}
                  </div>
                )}
                {job.errorMessage && (
                  <div className="mt-1 rounded-lg bg-red-50 p-2.5 text-[11px] leading-relaxed text-red-600">
                    {job.errorMessage}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Acceptance Checklist — flex-1, content scrolls inside */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex shrink-0 items-center justify-between">
              <h3 className="text-[13px] font-semibold text-slate-700">
                验收清单
              </h3>
              {criteria.length > 0 && (
                <span className="text-[11px] text-slate-400">
                  {doneCnt}/{criteria.length}
                </span>
              )}
            </div>

            {criteria.length === 0 ? (
              <p className="text-[12px] text-slate-400">暂无验收清单</p>
            ) : (
              <>
                <div className="mb-3 h-1.5 w-full shrink-0 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: `${Math.round((doneCnt / criteria.length) * 100)}%`,
                    }}
                  />
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
                  {criteria.map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleCriteriaToggle(idx)}
                      disabled={updatingCriteria}
                      className={cn(
                        "flex items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50",
                        updatingCriteria && "cursor-not-allowed opacity-60",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                          item.done
                            ? "border-emerald-500 bg-emerald-500"
                            : "border-slate-300 bg-white",
                        )}
                      >
                        {item.done && (
                          <Check className="h-2.5 w-2.5 text-white" />
                        )}
                        {!item.done && (
                          <Square className="h-2 w-2 text-transparent" />
                        )}
                      </span>
                      <span
                        className={cn(
                          "text-[12px] leading-snug",
                          item.done
                            ? "text-slate-400 line-through"
                            : "text-slate-600",
                        )}
                      >
                        {item.text}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Spec item links — manual control over which specs this task covers */}
          <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                关联 Spec
                {(task.specItemIds ?? []).length > 0 && (
                  <span className="text-[11px] font-normal text-slate-400">
                    {(task.specItemIds ?? []).length} 条
                  </span>
                )}
              </h3>
              {!editingSpecLinks ? (
                <button
                  onClick={startEditSpecLinks}
                  className="flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-medium text-violet-700 hover:bg-violet-100"
                >
                  <Pencil className="h-3 w-3" />
                  编辑关联
                </button>
              ) : (
                <div className="flex gap-1">
                  <button
                    onClick={() => setEditingSpecLinks(false)}
                    className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                  >
                    取消
                  </button>
                  <button
                    onClick={saveSpecLinks}
                    className="rounded-md border border-violet-200 bg-violet-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-700"
                  >
                    保存
                  </button>
                </div>
              )}
            </div>

            {!editingSpecLinks ? (
              (task.specItemIds ?? []).length === 0 ? (
                <p className="text-[12px] text-slate-400">
                  暂未关联 spec 规格条目。点击"编辑关联"手动选择，或重新生成看板让系统按关键词自动匹配。
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {(task.specItemIds ?? []).map((sid) => {
                    const item = availableSpecItems.find((s) => s.id === sid);
                    if (!item) {
                      return (
                        <span
                          key={sid}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500"
                          title="spec 已删除"
                        >
                          {sid.slice(0, 8)}…
                        </span>
                      );
                    }
                    return (
                      <a
                        key={sid}
                        href={`/requirements/${task.requirementId ?? ""}`}
                        className="flex items-center gap-1 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] text-violet-700 hover:bg-violet-100"
                        title={item.title}
                      >
                        <span className="font-bold">{item.code}</span>
                        <span className="truncate max-w-[180px]">
                          {item.title}
                        </span>
                      </a>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1">
                {availableSpecItems.length === 0 ? (
                  <p className="text-[12px] text-slate-400">
                    该需求暂无 spec 规格条目。请到需求详情页先提取。
                  </p>
                ) : (
                  availableSpecItems
                    .filter((s) => s.status === "active")
                    .map((item) => {
                      const checked = pendingSpecIds.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className={cn(
                            "flex cursor-pointer items-start gap-2 rounded border px-2 py-1.5 text-[12px] transition-colors",
                            checked
                              ? "border-violet-300 bg-violet-50"
                              : "border-slate-100 bg-white hover:bg-slate-50",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                              checked
                                ? "border-violet-500 bg-violet-500"
                                : "border-slate-300 bg-white",
                            )}
                          >
                            {checked && (
                              <Check className="h-2.5 w-2.5 text-white" />
                            )}
                          </span>
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={checked}
                            onChange={() => togglePendingSpecId(item.id)}
                          />
                          <div className="flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-200 px-1 py-0.5 text-[10px] font-bold text-slate-700">
                                {item.code}
                              </span>
                              <span className="font-medium text-slate-700">
                                {item.title}
                              </span>
                            </div>
                          </div>
                        </label>
                      );
                    })
                )}
              </div>
            )}
          </div>

          {/* Test cases — AI generated from acceptance criteria */}
          <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                <FlaskConical className="h-3.5 w-3.5 text-cyan-600" />
                测试用例
                {testCases.length > 0 && (
                  <span className="text-[11px] font-normal text-slate-400">
                    {testCases.filter((t) => t.status === "active").length}/
                    {testCases.length}
                  </span>
                )}
              </h3>
              <button
                onClick={handleGenerateTests}
                disabled={generatingTests}
                className={cn(
                  "flex items-center gap-1 rounded-md border border-cyan-200 bg-cyan-50 px-2 py-1 text-[11px] font-medium text-cyan-700 transition-colors hover:bg-cyan-100",
                  generatingTests && "cursor-not-allowed opacity-60",
                )}
              >
                {generatingTests ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {testCases.length > 0 ? "重新生成" : "AI 生成"}
              </button>
            </div>
            {testCases.length > 0 ? (
              <div className="flex max-h-52 flex-col gap-2 overflow-y-auto">
                {testCases.map((tc) => {
                  const checked = tc.status === "active";
                  const stepsText = tc.steps
                    .map((s) => s.action)
                    .join("\n");
                  return (
                    <div
                      key={tc.id}
                      className="rounded-lg border border-slate-100 bg-slate-50 p-2.5"
                    >
                      <button
                        onClick={() => handleTestCaseToggle(tc.id)}
                        className="flex w-full items-start gap-2 text-left"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-emerald-500 bg-emerald-500"
                              : "border-slate-300 bg-white",
                          )}
                        >
                          {checked && (
                            <Check className="h-2.5 w-2.5 text-white" />
                          )}
                        </span>
                        <span
                          className={cn(
                            "flex-1 text-[12px] font-medium leading-snug",
                            checked
                              ? "text-slate-400 line-through"
                              : "text-slate-700",
                          )}
                        >
                          {tc.title}
                        </span>
                        {tc.source === "ai_drafted" && (
                          <span className="rounded bg-violet-100 px-1 py-0.5 text-[9px] font-medium text-violet-700">
                            AI
                          </span>
                        )}
                      </button>
                      {stepsText && (
                        <p className="mt-1 whitespace-pre-wrap pl-6 text-[11px] leading-relaxed text-slate-500">
                          步骤：{stepsText}
                        </p>
                      )}
                      {tc.expectedResult && (
                        <p className="mt-0.5 pl-6 text-[11px] leading-relaxed text-emerald-600">
                          预期：{tc.expectedResult}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[12px] text-slate-400">
                依据验收标准由 AI 自动生成测试用例
              </p>
            )}
          </div>

          {/* Status switcher — fixed height */}
          <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-[13px] font-semibold text-slate-700">
              状态切换
            </h3>
            {task.status === "ai_completed" ? (
              <div className="flex flex-col gap-2">
                <button
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange("completed")}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] font-medium text-emerald-700 transition-all hover:bg-emerald-100",
                    updatingStatus && "cursor-not-allowed opacity-60",
                  )}
                >
                  <CheckCircle className="h-3.5 w-3.5" />
                  审核通过
                </button>
                <button
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange("to_test")}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-[12px] font-medium text-cyan-700 transition-all hover:bg-cyan-100",
                    updatingStatus && "cursor-not-allowed opacity-60",
                  )}
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  转测试
                </button>
                <button
                  disabled={updatingStatus}
                  onClick={() => handleStatusChange("pending")}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12px] font-medium text-slate-600 transition-all hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700",
                    updatingStatus && "cursor-not-allowed opacity-60",
                  )}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  驳回重做
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {(
                  [
                    "pending",
                    "in_progress",
                    "ai_completed",
                    "to_test",
                    "testing",
                    "completed",
                  ] as Task["status"][]
                ).map((s) => {
                  const cfg = STATUS_CONFIG[s];
                  const Icon = cfg.icon;
                  const isActive = task.status === s;
                  return (
                    <button
                      key={s}
                      disabled={updatingStatus || isActive}
                      onClick={() => handleStatusChange(s)}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px] font-medium transition-all",
                        isActive
                          ? cn(cfg.bg, cfg.border, cfg.color)
                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50",
                        updatingStatus && "cursor-not-allowed opacity-60",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {cfg.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Delete confirm */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="mb-2 text-base font-semibold">确认删除</h3>
            <p className="mb-5 text-[13px] text-slate-500">
              确定要删除任务「
              <span className="font-medium text-slate-700">{task.title}</span>
              」吗？此操作不可恢复。
            </p>
            <div className="flex gap-3">
              <button
                className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
                onClick={() => setConfirmDelete(false)}
              >
                取消
              </button>
              <button
                className="flex-1 rounded-lg bg-red-500 px-4 py-2 text-[13px] font-medium text-white hover:bg-red-600"
                onClick={handleDelete}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
