"use client";

import {useState, useEffect, useCallback, useMemo, Suspense} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {useSession} from "next-auth/react";
import {
  Copy,
  Check,
  Trash2,
  Search,
  LayoutGrid,
  List,
  Inbox,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  ArrowRight,
  GitBranch,
  HandHelping,
  CalendarRange,
  ListTodo,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import {cn, copyToClipboard} from "@/lib/utils";
import {StatusBadge} from "@/components/ui/status-badge";
import {DemoBadge} from "@/components/ui/demo-badge";
import {buildGanttData} from "@/lib/demo/adapters";

interface Task {
  id: string;
  title: string;
  cursorInstruction: string | null;
  status:
    | "pending"
    | "in_progress"
    | "ai_completed"
    | "to_test"
    | "testing"
    | "completed";
  branchName: string | null;
  orderIndex: number;
  createdAt?: string;
  projectId: string;
  projectName: string | null;
  requirementId: string | null;
  requirementTitle: string | null;
  agentRole: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  recommendedAssigneeId: string | null;
  recommendedAssigneeName: string | null;
  recommendationReason: string | null;
}

interface Member {
  id: string;
  username: string;
  email: string;
  skills: string[];
}

const ROLE_LABEL: Record<string, string> = {
  frontend: "前端",
  backend: "后端",
  dba: "DBA",
  test: "测试",
  fullstack: "全栈",
};

const COLUMNS = [
  {
    key: "pending" as const,
    label: "待执行",
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#64748B"
        strokeWidth="2"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    ),
    countCls: "bg-slate-200 text-slate-600",
    labelCls: "text-slate-700",
  },
  {
    key: "in_progress" as const,
    label: "AI执行中",
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#2563EB"
        strokeWidth="2"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    ),
    countCls: "bg-blue-100 text-blue-700",
    labelCls: "text-blue-600",
  },
  {
    key: "ai_completed" as const,
    label: "AI已完成",
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="2"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="16 12 12 8 8 12" />
        <line x1="12" y1="16" x2="12" y2="8" />
      </svg>
    ),
    countCls: "bg-amber-100 text-amber-700",
    labelCls: "text-amber-600",
  },
  {
    key: "to_test" as const,
    label: "待测试",
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#0891B2"
        strokeWidth="2"
      >
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    ),
    countCls: "bg-cyan-100 text-cyan-700",
    labelCls: "text-cyan-600",
  },
  {
    key: "testing" as const,
    label: "测试中",
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#4F46E5"
        strokeWidth="2"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    ),
    countCls: "bg-indigo-100 text-indigo-700",
    labelCls: "text-indigo-600",
  },
  {
    key: "completed" as const,
    label: "已完成",
    icon: (
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#10B981"
        strokeWidth="2"
      >
        <polyline points="20 6 9 17 4 12" />
      </svg>
    ),
    countCls: "bg-emerald-100 text-emerald-700",
    labelCls: "text-emerald-600",
  },
] as const;

// ── sessionStorage key for view persistence ──
const VIEW_STORAGE_KEY = "tasks_view";

const TASK_STAT_TONE: Record<
  "blue" | "amber" | "cyan" | "emerald",
  {icon: string; value: string}
> = {
  blue: {icon: "bg-blue-50 text-blue-600", value: "text-blue-600"},
  amber: {icon: "bg-amber-50 text-amber-600", value: "text-amber-600"},
  cyan: {icon: "bg-cyan-50 text-cyan-600", value: "text-cyan-600"},
  emerald: {icon: "bg-emerald-50 text-emerald-600", value: "text-emerald-600"},
};

function TaskStat({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: typeof ListTodo;
  tone: "blue" | "amber" | "cyan" | "emerald";
}) {
  const t = TASK_STAT_TONE[tone];
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
      <div
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          t.icon,
        )}
      >
        <Icon className="h-4.5 w-4.5" />
      </div>
      <div>
        <div className={cn("text-lg font-bold leading-none", t.value)}>
          {value}
        </div>
        <div className="mt-1 text-[11px] text-slate-400">{label}</div>
      </div>
    </div>
  );
}

function CopyButton({text}: {text: string | null}) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    if (!text) return;
    await copyToClipboard(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button
      onClick={handleCopy}
      disabled={!text}
      className={cn(
        "flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-all",
        copied
          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
          : "border-slate-200 bg-white text-slate-500 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600",
        !text && "cursor-not-allowed opacity-40",
      )}
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {copied ? "已复制" : "复制指令"}
    </button>
  );
}

function BranchBadge({branch}: {branch: string}) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    await copyToClipboard(`git checkout ${branch}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button
      onClick={handleCopy}
      className="mb-3 flex w-full items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-left transition-colors hover:bg-amber-100"
      title="点击复制 git checkout 命令"
    >
      <GitBranch className="h-3 w-3 shrink-0 text-amber-600" />
      <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-amber-700">
        {branch}
      </span>
      {copied ? (
        <Check className="h-3 w-3 shrink-0 text-emerald-600" />
      ) : (
        <Copy className="h-3 w-3 shrink-0 text-amber-500" />
      )}
    </button>
  );
}

function AssigneeControl({
  task,
  members,
  onAssign,
}: {
  task: Task;
  members: Member[];
  onAssign: (taskId: string, assigneeId: string) => void;
}) {
  const roleLabel = task.agentRole ? ROLE_LABEL[task.agentRole] : null;
  return (
    <div className="mb-3 rounded-md border border-slate-100 bg-slate-50/60 px-2.5 py-2">
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="text-[10px] font-medium text-slate-400">执行人</span>
        {roleLabel && (
          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">
            {roleLabel}
          </span>
        )}
      </div>
      <select
        className="w-full rounded-md border border-slate-200 bg-white py-1 pl-2 pr-6 text-[11px] text-slate-600 outline-none focus:border-blue-400"
        value={task.assigneeId ?? ""}
        onChange={(e) => onAssign(task.id, e.target.value)}
      >
        <option value="">未分配（不会被拉取）</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.username}
            {m.id === task.recommendedAssigneeId ? " · AI推荐" : ""}
          </option>
        ))}
      </select>
      {!task.assigneeId && task.recommendedAssigneeName && (
        <button
          onClick={() =>
            task.recommendedAssigneeId &&
            onAssign(task.id, task.recommendedAssigneeId)
          }
          className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50 py-1 text-[11px] font-medium text-blue-600 hover:bg-blue-100"
          title={task.recommendationReason || undefined}
        >
          采纳 AI 推荐：{task.recommendedAssigneeName}
        </button>
      )}
    </div>
  );
}

function KanbanCard({
  task,
  members,
  onStatusChange,
  onAssign,
  onRequestDelete,
}: {
  task: Task;
  members: Member[];
  onStatusChange: (id: string, status: string) => void;
  onAssign: (taskId: string, assigneeId: string) => void;
  onRequestDelete: (id: string, title: string) => void;
}) {
  const isCompleted = task.status === "completed";
  const isInProgress = task.status === "in_progress";
  const isAiCompleted = task.status === "ai_completed";

  return (
    <div
      className={cn(
        "group rounded-xl border bg-white px-4 py-3.5 transition-all hover:shadow-md",
        isInProgress
          ? "border-l-[3px] border-l-blue-500 border-t-slate-200 border-r-slate-200 border-b-slate-200"
          : isAiCompleted
            ? "border-l-[3px] border-l-amber-500 border-t-slate-200 border-r-slate-200 border-b-slate-200"
            : "border-slate-200",
        isCompleted && "opacity-75",
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <span
          className={cn(
            "flex-1 text-[13px] font-semibold leading-snug",
            isCompleted && "text-slate-400 line-through",
          )}
        >
          {task.title}
        </span>
        <button
          onClick={() => onRequestDelete(task.id, task.title)}
          className="invisible mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-300 hover:bg-red-50 hover:text-red-400 group-hover:visible"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>

      {task.requirementTitle && (
        <div className="mb-3 flex items-center gap-1 text-[11px] text-slate-500">
          <FolderOpen className="h-3 w-3 shrink-0" />
          <span className="truncate">{task.requirementTitle}</span>
        </div>
      )}

      {task.status === "pending" ? (
        <AssigneeControl task={task} members={members} onAssign={onAssign} />
      ) : (
        task.assigneeName && (
          <div className="mb-3 flex items-center gap-1 text-[11px] text-slate-500">
            <span className="text-slate-400">执行人：</span>
            <span className="font-medium text-slate-600">
              {task.assigneeName}
            </span>
            {task.agentRole && ROLE_LABEL[task.agentRole] && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">
                {ROLE_LABEL[task.agentRole]}
              </span>
            )}
          </div>
        )
      )}

      {task.branchName && isAiCompleted && (
        <BranchBadge branch={task.branchName} />
      )}

      {task.cursorInstruction && !isCompleted && !isAiCompleted && (
        <div className="mb-3 max-h-14 overflow-hidden rounded-md bg-slate-50 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-slate-400 line-clamp-3">
          {task.cursorInstruction}
        </div>
      )}

      <div className="flex items-center justify-between">
        <select
          className="rounded-md border border-slate-200 bg-white py-1 pl-2 pr-6 text-[11px] text-slate-500 outline-none focus:border-blue-400"
          value={task.status}
          onChange={(e) => onStatusChange(task.id, e.target.value)}
        >
          <option value="pending">待执行</option>
          <option value="in_progress">AI执行中</option>
          <option value="ai_completed">AI已完成</option>
          <option value="to_test">待测试</option>
          <option value="testing">测试中</option>
          <option value="completed">已完成</option>
        </select>
        <div className="flex items-center gap-1.5">
          {/* <CopyButton text={task.cursorInstruction} /> */}
          <Link
            href={`/tasks/${task.id}`}
            className="flex items-center gap-0.5 whitespace-nowrap text-[11px] text-blue-600 hover:underline"
            title="查看任务详情"
          >
            详情
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function ListRow({
  task,
  onRequestDelete,
}: {
  task: Task;
  onRequestDelete: (id: string, title: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const isCompleted = task.status === "completed";

  async function handleCopy() {
    if (!task.cursorInstruction) return;
    await copyToClipboard(task.cursorInstruction);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      className={cn(
        "grid items-center gap-3 border-b border-slate-50 px-4 py-3 transition-colors hover:bg-slate-50/60",
        isCompleted && "opacity-60",
        task.status === "in_progress" && "border-l-2 border-l-blue-500",
      )}
      style={{gridTemplateColumns: "1fr 140px 100px 110px"}}
    >
      <div>
        <Link
          href={`/tasks/${task.id}`}
          className={cn(
            "block text-[13px] font-medium hover:text-blue-600",
            isCompleted && "text-slate-400 line-through",
          )}
        >
          {task.title}
        </Link>
        <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
          {task.requirementTitle && <span>{task.requirementTitle}</span>}
          {task.assigneeName ? (
            <span className="text-slate-500">· 执行人 {task.assigneeName}</span>
          ) : task.status === "pending" ? (
            <span className="text-amber-500">· 未分配</span>
          ) : null}
        </span>
      </div>
      <span className="truncate text-[12px] text-slate-500">
        {task.projectName ?? "—"}
      </span>
      <StatusBadge status={task.status} />
      <div className="flex items-center justify-end gap-1.5">
        <Link
          href={`/tasks/${task.id}`}
          className="whitespace-nowrap text-[12px] text-blue-600 hover:underline"
        >
          详情 →
        </Link>
        <button
          onClick={handleCopy}
          disabled={!task.cursorInstruction}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded border text-[11px] transition-all",
            copied
              ? "border-emerald-300 bg-emerald-50 text-emerald-600"
              : "border-slate-200 text-slate-400 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600",
            !task.cursorInstruction && "cursor-not-allowed opacity-40",
          )}
          title="复制指令"
        >
          {copied ? (
            <Check className="h-3 w-3" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </button>
        <button
          onClick={() => onRequestDelete(task.id, task.title)}
          className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-500"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

type TaskView = "kanban" | "list" | "pool" | "gantt";

const GANTT_PHASE_META: Record<
  "planning" | "dev" | "testing",
  {label: string; cls: string}
> = {
  planning: {label: "规划", cls: "bg-violet-400"},
  dev: {label: "开发", cls: "bg-blue-500"},
  testing: {label: "测试", cls: "bg-amber-400"},
};

function GanttView({tasks}: {tasks: Task[]}) {
  const data = useMemo(
    () =>
      buildGanttData(
        tasks.map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          orderIndex: t.orderIndex,
          createdAt: t.createdAt,
        })),
      ),
    [tasks],
  );

  if (tasks.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white text-sm text-slate-400">
        暂无任务
      </div>
    );
  }

  const colWidth = 40;
  const timelineWidth = data.totalDays * colWidth;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          <CalendarRange className="h-4 w-4 text-blue-500" />
          排期甘特图
          <DemoBadge label="演示排期" />
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500">
          {(["planning", "dev", "testing"] as const).map((p) => (
            <span key={p} className="flex items-center gap-1">
              <span
                className={cn("h-2.5 w-2.5 rounded-sm", GANTT_PHASE_META[p].cls)}
              />
              {GANTT_PHASE_META[p].label}
            </span>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <div style={{minWidth: 220 + timelineWidth}}>
          {/* Timeline header */}
          <div className="sticky top-0 z-10 flex border-b border-slate-100 bg-slate-50">
            <div className="w-55 shrink-0 border-r border-slate-100 px-4 py-2 text-[11px] font-medium text-slate-500">
              任务
            </div>
            <div className="flex" style={{width: timelineWidth}}>
              {data.dayLabels.map((label, i) => (
                <div
                  key={i}
                  className="shrink-0 border-r border-slate-50 py-2 text-center text-[10px] text-slate-400"
                  style={{width: colWidth}}
                >
                  {label}
                </div>
              ))}
            </div>
          </div>

          {/* Rows */}
          {data.rows.map((row) => (
            <Link
              key={row.taskId}
              href={`/tasks/${row.taskId}`}
              className="flex border-b border-slate-50 hover:bg-slate-50/60"
            >
              <div className="w-55 shrink-0 truncate border-r border-slate-100 px-4 py-3 text-[12px] font-medium text-slate-700">
                {row.title}
              </div>
              <div
                className="relative py-3"
                style={{width: timelineWidth, height: 42}}
              >
                {/* grid lines */}
                {data.dayLabels.map((_, i) => (
                  <div
                    key={i}
                    className="absolute top-0 bottom-0 border-r border-slate-50"
                    style={{left: i * colWidth, width: colWidth}}
                  />
                ))}
                {/* bars */}
                {row.bars.map((bar, bi) => (
                  <div
                    key={bi}
                    className={cn(
                      "absolute top-1/2 flex h-5 -translate-y-1/2 items-center justify-center rounded text-[9px] font-medium text-white",
                      GANTT_PHASE_META[bar.phase].cls,
                    )}
                    style={{
                      left: bar.startDay * colWidth + 2,
                      width: bar.span * colWidth - 4,
                    }}
                    title={`${GANTT_PHASE_META[bar.phase].label} · ${bar.span} 天`}
                  >
                    {bar.span >= 2 ? GANTT_PHASE_META[bar.phase].label : ""}
                  </div>
                ))}
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">
        排期为演示数据：依据任务的创建时间与顺序（createdAt / orderIndex）由 typed adapter 稳定生成，非真实计划排期。
      </div>
    </div>
  );
}

function PoolView({
  tasks,
  currentUserId,
  claiming,
  claimError,
  onClaim,
}: {
  tasks: Task[];
  currentUserId: string | null;
  claiming: string | null;
  claimError: string | null;
  onClaim: (taskId: string) => void;
}) {
  // 待认领：未分配且待执行；我的任务：已分配给我
  const unclaimed = tasks.filter(
    (t) => t.status === "pending" && !t.assigneeId,
  );
  const mine = currentUserId
    ? tasks.filter(
        (t) =>
          t.assigneeId === currentUserId &&
          (t.status === "pending" || t.status === "in_progress"),
      )
    : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
      {claimError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">
          {claimError}
        </div>
      )}

      {/* 待认领 */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
            <Inbox className="h-4 w-4 text-cyan-500" />
            待认领任务池
          </div>
          <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[11px] font-semibold text-cyan-700">
            {unclaimed.length}
          </span>
        </div>
        {unclaimed.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-slate-400">
            暂无待认领任务
          </div>
        ) : (
          <div className="divide-y divide-slate-50">
            {unclaimed.map((t) => (
              <div
                key={t.id}
                className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50/60"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/tasks/${t.id}`}
                    className="block truncate text-[13px] font-medium text-slate-800 hover:text-blue-600"
                  >
                    {t.title}
                  </Link>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                    {t.projectName && <span>{t.projectName}</span>}
                    {t.agentRole && ROLE_LABEL[t.agentRole] && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-600">
                        {ROLE_LABEL[t.agentRole]}
                      </span>
                    )}
                    {t.recommendedAssigneeName && (
                      <span className="text-blue-500">
                        · AI推荐 {t.recommendedAssigneeName}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => onClaim(t.id)}
                  disabled={claiming === t.id}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-cyan-700 disabled:opacity-50"
                >
                  <HandHelping className="h-3.5 w-3.5" />
                  {claiming === t.id ? "认领中..." : "认领"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 我的任务 */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
            <HandHelping className="h-4 w-4 text-blue-500" />
            我认领的任务
          </div>
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
            {mine.length}
          </span>
        </div>
        {mine.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-slate-400">
            你还没有认领任务
          </div>
        ) : (
          <div className="divide-y divide-slate-50">
            {mine.map((t) => (
              <div
                key={t.id}
                className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50/60"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/tasks/${t.id}`}
                    className="block truncate text-[13px] font-medium text-slate-800 hover:text-blue-600"
                  >
                    {t.title}
                  </Link>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                    {t.projectName && <span>{t.projectName}</span>}
                    {t.agentRole && ROLE_LABEL[t.agentRole] && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-medium text-blue-600">
                        {ROLE_LABEL[t.agentRole]}
                      </span>
                    )}
                  </div>
                </div>
                <StatusBadge status={t.status} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function TasksInner() {
  const searchParams = useSearchParams();
  const {data: session} = useSession();
  const currentUserId = (session?.user as {id?: string} | undefined)?.id ?? null;

  // ── Task 2: Persist view state via sessionStorage (survives router.back()) ──
  const [view, setView] = useState<TaskView>(() => {
    if (typeof window !== "undefined") {
      const saved = sessionStorage.getItem(VIEW_STORAGE_KEY);
      if (
        saved === "kanban" ||
        saved === "list" ||
        saved === "pool" ||
        saved === "gantt"
      )
        return saved;
    }
    return "kanban";
  });

  function changeView(v: TaskView) {
    setView(v);
    if (typeof window !== "undefined") {
      sessionStorage.setItem(VIEW_STORAGE_KEY, v);
    }
  }

  const [claiming, setClaiming] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Record<string, Member[]>>({});
  const [dispatching, setDispatching] = useState(false);
  const [search, setSearch] = useState("");
  const [filterProjectId, setFilterProjectId] = useState("");
  const [filterRequirementId, setFilterRequirementId] = useState(
    searchParams.get("requirementId") ?? "",
  );
  const [filterStatus, setFilterStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [listPage, setListPage] = useState(1);
  const LIST_PAGE_SIZE = 10;

  const loadTasks = useCallback(() => {
    fetch("/api/tasks")
      .then((r) => r.json())
      .then((data) => setTasks(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  // Fetch project members for assignment dropdowns (per distinct projectId)
  useEffect(() => {
    const projectIds = Array.from(
      new Set(tasks.map((t) => t.projectId).filter(Boolean)),
    );
    projectIds.forEach((pid) => {
      if (members[pid]) return;
      fetch(`/api/projects/${pid}/members`)
        .then((r) => r.json())
        .then((data) =>
          setMembers((prev) => ({...prev, [pid]: data.members ?? []})),
        )
        .catch(() => {});
    });
  }, [tasks, members]);

  const projects = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach((t) => {
      if (t.projectId && t.projectName) map.set(t.projectId, t.projectName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({id, name}));
  }, [tasks]);

  const requirementsList = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach((t) => {
      if (t.requirementId && t.requirementTitle)
        map.set(t.requirementId, t.requirementTitle);
    });
    return Array.from(map.entries()).map(([id, title]) => ({id, title}));
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (filterProjectId && t.projectId !== filterProjectId) return false;
      if (filterRequirementId && t.requirementId !== filterRequirementId)
        return false;
      if (filterStatus && t.status !== filterStatus) return false;
      if (search && !t.title.toLowerCase().includes(search.toLowerCase()))
        return false;
      return true;
    });
  }, [tasks, filterProjectId, filterRequirementId, filterStatus, search]);

  const stats = useMemo(() => {
    const total = filteredTasks.length;
    const done = filteredTasks.filter((t) => t.status === "completed").length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);
    const inProgress = filteredTasks.filter(
      (t) => t.status === "in_progress" || t.status === "ai_completed",
    ).length;
    const testing = filteredTasks.filter(
      (t) => t.status === "to_test" || t.status === "testing",
    ).length;
    return {total, done, pct, inProgress, testing};
  }, [filteredTasks]);

  const dispatchableCount = useMemo(
    () =>
      filteredTasks.filter(
        (t) =>
          t.status === "pending" && !t.assigneeId && t.recommendedAssigneeId,
      ).length,
    [filteredTasks],
  );

  const totalPages = Math.max(
    1,
    Math.ceil(filteredTasks.length / LIST_PAGE_SIZE),
  );
  const pagedTasks = filteredTasks.slice(
    (listPage - 1) * LIST_PAGE_SIZE,
    listPage * LIST_PAGE_SIZE,
  );

  async function handleStatusChange(id: string, newStatus: string) {
    await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({status: newStatus}),
    });
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id ? {...t, status: newStatus as Task["status"]} : t,
      ),
    );
  }

  async function handleAssign(taskId: string, assigneeId: string) {
    const task = tasks.find((t) => t.id === taskId);
    await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({assigneeId}),
    });
    const assigneeName =
      (task &&
        members[task.projectId]?.find((m) => m.id === assigneeId)?.username) ||
      null;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {...t, assigneeId: assigneeId || null, assigneeName}
          : t,
      ),
    );
  }

  // "一键下发"：把当前筛选下「待执行 + 未分配 + 有 AI 推荐」的任务，
  // 按推荐人一次性分配下发，交给对应本地 Scheduler 拉取。
  async function handleBulkDispatch() {
    const pending = filteredTasks.filter(
      (t) =>
        t.status === "pending" &&
        !t.assigneeId &&
        t.recommendedAssigneeId,
    );
    if (pending.length === 0) return;
    setDispatching(true);
    try {
      const assignments = pending.map((t) => ({
        taskId: t.id,
        assigneeId: t.recommendedAssigneeId as string,
        agentRole: t.agentRole || undefined,
      }));
      await fetch("/api/tasks/dispatch", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({assignments}),
      });
      loadTasks();
    } finally {
      setDispatching(false);
    }
  }

  // 开发者自助认领：把未分配任务的执行人设为自己，本地 Scheduler 即可拉取。
  async function handleClaim(taskId: string) {
    setClaiming(taskId);
    setClaimError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}/claim`, {method: "POST"});
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setClaimError(data.error || "认领失败");
        return;
      }
      loadTasks();
    } finally {
      setClaiming(null);
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/tasks/${id}`, {method: "DELETE"});
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setConfirmDelete(null);
  }

  function handleRequestDelete(id: string, title: string) {
    setConfirmDelete({id, title});
  }

  return (
    <div className="flex flex-col" style={{height: "calc(100vh - 90px)"}}>
      {/* Header */}
      <div className="mb-2 shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">任务看板</h1>
            <p className="mt-1 text-sm text-slate-500">
              查看项目任务进度，分配执行人并一键下发
            </p>
          </div>
          <div className="flex items-center gap-3">
            {dispatchableCount > 0 && (
              <button
                onClick={handleBulkDispatch}
                disabled={dispatching}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                title="按 AI 推荐一次性分配并下发未分配的待执行任务"
              >
                <ArrowRight className="h-4 w-4" />
                {dispatching
                  ? "下发中..."
                  : `一键下发 AI 推荐（${dispatchableCount}）`}
              </button>
            )}
          {stats.total > 0 && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
              <span className="text-[12px] text-slate-500">
                完成率{" "}
                <span className="font-bold text-slate-800">{stats.pct}%</span>
              </span>
              <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all"
                  style={{width: `${stats.pct}%`}}
                />
              </div>
              <span className="text-[12px] text-slate-400">
                {stats.done}/{stats.total}
              </span>
            </div>
          )}
          </div>
        </div>

        {/* Stat cards (prototype-style) */}
        {stats.total > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <TaskStat
              label="任务总数"
              value={stats.total}
              icon={ListTodo}
              tone="blue"
            />
            <TaskStat
              label="进行中"
              value={stats.inProgress}
              icon={Loader2}
              tone="amber"
            />
            <TaskStat
              label="测试阶段"
              value={stats.testing}
              icon={CalendarRange}
              tone="cyan"
            />
            <TaskStat
              label="已完成"
              value={stats.done}
              icon={CheckCircle2}
              tone="emerald"
            />
          </div>
        )}

        {/* Toolbar */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-lg border border-slate-200">
            <button
              onClick={() => changeView("kanban")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium transition-colors",
                view === "kanban"
                  ? "bg-blue-600 text-white"
                  : "bg-white text-slate-500 hover:bg-slate-50",
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              看板
            </button>
            <button
              onClick={() => changeView("list")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium transition-colors",
                view === "list"
                  ? "bg-blue-600 text-white"
                  : "bg-white text-slate-500 hover:bg-slate-50",
              )}
            >
              <List className="h-3.5 w-3.5" />
              列表
            </button>
            <button
              onClick={() => changeView("pool")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium transition-colors",
                view === "pool"
                  ? "bg-blue-600 text-white"
                  : "bg-white text-slate-500 hover:bg-slate-50",
              )}
            >
              <Inbox className="h-3.5 w-3.5" />
              任务池
            </button>
            <button
              onClick={() => changeView("gantt")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium transition-colors",
                view === "gantt"
                  ? "bg-blue-600 text-white"
                  : "bg-white text-slate-500 hover:bg-slate-50",
              )}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              甘特
            </button>
          </div>

          {projects.length > 0 && (
            <select
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] text-slate-600 outline-none focus:border-blue-500"
              value={filterProjectId}
              onChange={(e) => setFilterProjectId(e.target.value)}
            >
              <option value="">全部项目</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {requirementsList.length > 0 && (
            <select
              className="max-w-48 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] text-slate-600 outline-none focus:border-blue-500"
              value={filterRequirementId}
              onChange={(e) => setFilterRequirementId(e.target.value)}
            >
              <option value="">全部需求</option>
              {requirementsList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          )}
          {view === "list" && (
            <select
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] text-slate-600 outline-none focus:border-blue-500"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">全部状态</option>
              <option value="pending">待执行</option>
              <option value="in_progress">AI执行中</option>
              <option value="ai_completed">AI已完成</option>
              <option value="to_test">待测试</option>
              <option value="testing">测试中</option>
              <option value="completed">已完成</option>
            </select>
          )}
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              className="w-36 border-none bg-transparent text-[12px] outline-none placeholder:text-slate-400"
              placeholder="搜索任务..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* ── KANBAN VIEW ── */}
      {view === "kanban" && (
        // Task 4: overflow-hidden on grid container + each column flex-col overflow-hidden
        <div className="grid min-h-0 flex-1 grid-cols-6 gap-3 overflow-hidden">
          {COLUMNS.map((col) => {
            const colTasks = filteredTasks
              .filter((t) => t.status === col.key)
              .sort((a, b) => a.orderIndex - b.orderIndex);
            return (
              <div
                key={col.key}
                className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50/80"
              >
                {/* Column header — fixed, never scrolls */}
                <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    {col.icon}
                    <span className={col.labelCls}>{col.label}</span>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                      col.countCls,
                    )}
                  >
                    {colTasks.length}
                  </span>
                </div>
                {/* Cards — scrollable area */}
                <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
                  {colTasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-[12px] text-slate-400">
                      暂无任务
                    </div>
                  ) : (
                    colTasks.map((t) => (
                      <KanbanCard
                        key={t.id}
                        task={t}
                        members={members[t.projectId] ?? []}
                        onStatusChange={handleStatusChange}
                        onAssign={handleAssign}
                        onRequestDelete={handleRequestDelete}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── LIST VIEW ── */}
      {view === "list" && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div
            className="grid  gap-3 shrink-0 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-[12px] font-medium text-slate-500"
            style={{gridTemplateColumns: "1fr 140px 100px 110px"}}
          >
            <span>任务标题</span>
            <span>所属项目</span>
            <span>状态</span>
            <span>操作</span>
          </div>
          <div className="flex-1 overflow-y-auto">
            {pagedTasks.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-sm text-slate-400">
                {search ||
                filterProjectId ||
                filterRequirementId ||
                filterStatus
                  ? "没有符合条件的任务"
                  : "暂无任务"}
              </div>
            ) : (
              pagedTasks.map((t) => (
                <ListRow
                  key={t.id}
                  task={t}
                  onRequestDelete={handleRequestDelete}
                />
              ))
            )}
          </div>
          <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-4 py-2.5">
            <span className="text-[12px] text-slate-500">
              共{" "}
              <strong className="text-slate-700">{filteredTasks.length}</strong>{" "}
              个任务，第 <strong className="text-slate-700">{listPage}</strong>{" "}
              / <strong className="text-slate-700">{totalPages}</strong> 页
            </span>
            <div className="flex items-center gap-1">
              <button
                disabled={listPage <= 1}
                onClick={() => setListPage((p) => p - 1)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-400 disabled:opacity-40 hover:border-blue-300 hover:text-blue-600"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {Array.from({length: totalPages}, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  onClick={() => setListPage(p)}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-md border text-[12px]",
                    p === listPage
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 text-slate-500 hover:border-blue-300 hover:text-blue-600",
                  )}
                >
                  {p}
                </button>
              ))}
              <button
                disabled={listPage >= totalPages}
                onClick={() => setListPage((p) => p + 1)}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-400 disabled:opacity-40 hover:border-blue-300 hover:text-blue-600"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── POOL VIEW ── 任务池：自助认领 */}
      {view === "pool" && (
        <PoolView
          tasks={filteredTasks}
          currentUserId={currentUserId}
          claiming={claiming}
          claimError={claimError}
          onClaim={handleClaim}
        />
      )}

      {/* ── GANTT VIEW ── 演示排期 */}
      {view === "gantt" && <GanttView tasks={filteredTasks} />}

      {/* Delete confirm dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="mb-2 text-base font-semibold">确认删除</h3>
            <p className="mb-5 text-[13px] text-slate-500">
              确定要删除任务「
              <span className="font-medium text-slate-700">
                {confirmDelete.title}
              </span>
              」吗？此操作不可恢复。
            </p>
            <div className="flex gap-3">
              <button
                className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
                onClick={() => setConfirmDelete(null)}
              >
                取消
              </button>
              <button
                className="flex-1 rounded-lg bg-red-500 px-4 py-2 text-[13px] font-medium text-white hover:bg-red-600"
                onClick={() => handleDelete(confirmDelete.id)}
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

export default function TasksPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full items-center justify-center text-sm text-slate-400">
          加载中...
        </div>
      }
    >
      <TasksInner />
    </Suspense>
  );
}
