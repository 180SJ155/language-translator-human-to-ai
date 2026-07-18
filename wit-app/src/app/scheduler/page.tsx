"use client";

import {useState, useEffect, useCallback, useMemo, Suspense} from "react";
import {
  Clock,
  Loader2,
  CheckCircle,
  XCircle,
  Eye,
  Search,
  ChevronLeft,
  ChevronRight,
  Activity,
  RefreshCw,
  X,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {formatDistanceToNow} from "date-fns";
import {zhCN} from "date-fns/locale";
import {WorkflowTimeline} from "@/components/scheduler/workflow-timeline";

// ── Types ──────────────────────────────────────────────

interface LatestJob {
  id: string;
  status: string;
  branchName: string | null;
  attemptCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  errorMessage: string | null;
  reviewGrade: string | null;
  resultSummary: string | null;
}

interface DashboardTask {
  taskId: string;
  title: string;
  taskStatus: string;
  projectId: string;
  projectName: string;
  latestJob: LatestJob | null;
  jobHistoryCount: number;
}

interface HistoryJob {
  id: string;
  status: string;
  branchName: string | null;
  executionPlan: any;
  reviewReport: string | null;
  reviewGrade: string | null;
  resultSummary: string | null;
  errorMessage: string | null;
  attemptCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

// ── Grade Badge ────────────────────────────────────────

function GradeBadge({grade}: {grade: string | null}) {
  if (!grade) return <span className="text-slate-400">&mdash;</span>;

  const styles: Record<string, string> = {
    A: "bg-emerald-50 text-emerald-700 border-emerald-200",
    B: "bg-blue-50 text-blue-700 border-blue-200",
    C: "bg-amber-50 text-amber-700 border-amber-200",
    D: "bg-red-50 text-red-700 border-red-200",
  };

  const labels: Record<string, string> = {
    A: "代码质量优秀，无需修改",
    B: "代码质量良好，少量建议",
    C: "代码质量一般，需要修改",
    D: "代码质量差，需要大量修改",
  };

  return (
    <span className="group relative inline-flex">
      <span
        className={cn(
          "inline-flex h-[22px] w-[22px] items-center justify-center rounded-md border text-xs font-bold",
          styles[grade] || "bg-slate-50 text-slate-700 border-slate-200",
        )}
      >
        {grade}
      </span>
      <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
        <span className="font-semibold">{grade}</span> — {labels[grade] || ""}
        <span className="absolute -bottom-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-slate-800" />
      </span>
    </span>
  );
}

// ── Schedule Status ────────────────────────────────────

function ScheduleStatus({status}: {status: string | null}) {
  if (!status) {
    return (
      <span className="flex items-center gap-1.5 text-slate-500">
        <Clock className="h-4 w-4" />
        等待调度
      </span>
    );
  }

  const map: Record<string, {icon: React.ReactNode; text: string; cls: string}> = {
    pending: {icon: <Clock className="h-4 w-4" />, text: "等待中", cls: "text-amber-500"},
    planning: {icon: <Loader2 className="h-4 w-4" />, text: "规划中", cls: "text-blue-500"},
    executing: {icon: <Loader2 className="h-4 w-4 animate-spin" />, text: "执行中", cls: "text-blue-600"},
    verifying: {icon: <Loader2 className="h-4 w-4 animate-spin" />, text: "验证中", cls: "text-cyan-600"},
    reviewing: {icon: <Eye className="h-4 w-4" />, text: "审核中", cls: "text-violet-500"},
    done: {icon: <CheckCircle className="h-4 w-4" />, text: "评审通过", cls: "text-emerald-600"},
    failed: {icon: <XCircle className="h-4 w-4" />, text: "执行失败", cls: "text-red-500"},
  };

  const entry = map[status] || map.pending;

  return (
    <span className={cn("flex items-center gap-1.5 text-sm", entry.cls)}>
      {entry.icon}
      {entry.text}
    </span>
  );
}

// ── Task Status Badge ──────────────────────────────────

function TaskStatusBadge({status}: {status: string}) {
  const map: Record<string, {label: string; cls: string}> = {
    pending: {label: "待执行", cls: "bg-slate-100 text-slate-600"},
    in_progress: {label: "AI执行中", cls: "bg-blue-100 text-blue-700"},
    ai_completed: {label: "AI已完成", cls: "bg-amber-100 text-amber-700"},
    completed: {label: "已完成", cls: "bg-emerald-100 text-emerald-700"},
  };
  const entry = map[status] || map.pending;
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", entry.cls)}>
      {entry.label}
    </span>
  );
}

// ── Format duration ────────────────────────────────────

function formatDuration(start: string | null, end: string | null): string {
  if (!start) return "—";
  const ms = (end ? new Date(end) : new Date()).getTime() - new Date(start).getTime();
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}秒`;
  const minutes = Math.floor(seconds / 60);
  const remainSec = seconds % 60;
  if (minutes < 60) return `${minutes}分${remainSec}秒`;
  const hours = Math.floor(minutes / 60);
  const remainMin = minutes % 60;
  return `${hours}小时${remainMin}分`;
}

// ── Main Content ───────────────────────────────────────

function SchedulerInner() {
  const [data, setData] = useState<{stats: any; tasks: DashboardTask[]} | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [historyJobs, setHistoryJobs] = useState<HistoryJob[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);

  // Filters
  const [filterProject, setFilterProject] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/scheduler/dashboard");
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 实时刷新：存在活跃 Job（规划/执行/验证/评审中）时每 5s 轮询一次
  const hasActiveJob = useMemo(
    () =>
      !!data?.tasks.some(
        (t) =>
          t.latestJob?.status &&
          ["pending", "planning", "executing", "verifying", "reviewing"].includes(
            t.latestJob.status,
          ),
      ),
    [data],
  );

  useEffect(() => {
    if (!hasActiveJob) return;
    const timer = setInterval(() => {
      void fetchData();
    }, 5000);
    return () => clearInterval(timer);
  }, [hasActiveJob, fetchData]);

  // Expand/collapse detail
  const toggleExpand = async (taskId: string) => {
    if (expandedTaskId === taskId) {
      setExpandedTaskId(null);
      setHistoryJobs([]);
      return;
    }
    setExpandedTaskId(taskId);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/scheduler/jobs/history?taskId=${taskId}`);
      if (res.ok) {
        const json = await res.json();
        setHistoryJobs(json.jobs || []);
      }
    } finally {
      setHistoryLoading(false);
    }
  };

  // Retry a failed task
  const handleRetry = async (taskId: string) => {
    setRetrying(taskId);
    try {
      const branchName = `feat/wit-retry-${Date.now()}`;
      await fetch("/api/scheduler/jobs", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({taskId, branchName}),
      });
      await fetchData();
    } finally {
      setRetrying(null);
    }
  };

  // Stop a running task
  const handleStop = async (taskId: string) => {
    setStopping(taskId);
    try {
      await fetch("/api/scheduler/stop", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({taskId}),
      });
      await fetchData();
    } finally {
      setStopping(null);
    }
  };

  // Filter & paginate
  const filteredTasks = useMemo(() => {
    if (!data) return [];
    return data.tasks.filter((t) => {
      if (filterProject !== "all" && t.projectId !== filterProject) return false;
      if (filterStatus !== "all") {
        const jobStatus = t.latestJob?.status;
        switch (filterStatus) {
          case "pending":
            if (jobStatus) return false;
            break;
          case "in_progress":
            if (!jobStatus || !["pending", "planning", "executing", "verifying", "reviewing"].includes(jobStatus)) return false;
            break;
          case "completed":
            if (jobStatus !== "done") return false;
            break;
          case "failed":
            if (jobStatus !== "failed") return false;
            break;
        }
      }
      if (searchQuery && !t.title.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    });
  }, [data, filterProject, filterStatus, searchQuery]);

  const totalPages = Math.ceil(filteredTasks.length / pageSize);
  const pagedTasks = filteredTasks.slice((page - 1) * pageSize, page * pageSize);

  // Unique projects for filter
  const projects = useMemo(() => {
    if (!data) return [];
    const seen = new Map<string, string>();
    for (const t of data.tasks) {
      if (!seen.has(t.projectId)) seen.set(t.projectId, t.projectName);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({id, name}));
  }, [data]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-32">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!data) return null;

  const {stats} = data;

  return (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-4 gap-4">
        <StatCard icon={<Clock className="h-6 w-6" />} iconBg="bg-slate-100 text-slate-500" value={stats.pending} label="待调度" />
        <StatCard icon={<Loader2 className="h-6 w-6" />} iconBg="bg-blue-100 text-blue-500" value={stats.inProgress} label="执行中" />
        <StatCard icon={<CheckCircle className="h-6 w-6" />} iconBg="bg-emerald-100 text-emerald-500" value={stats.completed} label="已完成" />
        <StatCard icon={<XCircle className="h-6 w-6" />} iconBg="bg-red-100 text-red-500" value={stats.failed} label="执行失败" />
      </div>

      {/* Table Card */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {/* Toolbar */}
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <select
            value={filterProject}
            onChange={(e) => { setFilterProject(e.target.value); setPage(1); }}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-500 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">全部项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-500 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">全部状态</option>
            <option value="pending">待调度</option>
            <option value="in_progress">执行中</option>
            <option value="completed">已完成</option>
            <option value="failed">执行失败</option>
          </select>
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              placeholder="搜索任务名称..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="w-[200px] border-none text-sm text-slate-700 outline-none placeholder:text-slate-400"
            />
          </div>
          <div className="flex-1" />
          {hasActiveJob && (
            <span className="flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-600">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-500" />
              </span>
              实时刷新中
            </span>
          )}
          <button
            onClick={fetchData}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-500 transition-colors hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            刷新
          </button>
        </div>

        {/* Table */}
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/50">
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500" style={{minWidth: 320}}>任务名称</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500" style={{minWidth: 120}}>项目</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500" style={{minWidth: 100}}>任务状态</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500" style={{minWidth: 120}}>调度状态</th>
              <th className="px-5 py-3 text-left text-xs font-medium text-slate-500" style={{minWidth: 100}}>操作</th>
            </tr>
          </thead>
          <tbody>
            {pagedTasks.map((task) => (
              <TaskRow
                key={task.taskId}
                task={task}
                expanded={expandedTaskId === task.taskId}
                historyJobs={expandedTaskId === task.taskId ? historyJobs : []}
                historyLoading={expandedTaskId === task.taskId && historyLoading}
                retrying={retrying === task.taskId}
                stopping={stopping === task.taskId}
                onToggle={() => toggleExpand(task.taskId)}
                onRetry={() => handleRetry(task.taskId)}
                onStop={() => handleStop(task.taskId)}
              />
            ))}
            {pagedTasks.length === 0 && (
              <tr>
                <td colSpan={5} className="py-16 text-center text-sm text-slate-400">
                  暂无任务
                </td>
              </tr>
            )}
          </tbody>
        </table>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3">
            <span className="text-sm text-slate-500">共 {filteredTasks.length} 条</span>
            <div className="flex items-center gap-1">
              <button
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-500 transition-colors hover:border-blue-300 hover:text-blue-500 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {Array.from({length: totalPages}, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-md border text-sm transition-colors",
                    p === page
                      ? "border-blue-500 bg-blue-500 text-white"
                      : "border-slate-200 text-slate-500 hover:border-blue-300 hover:text-blue-500",
                  )}
                >
                  {p}
                </button>
              ))}
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-500 transition-colors hover:border-blue-300 hover:text-blue-500 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Stat Card ──────────────────────────────────────────

function StatCard({icon, iconBg, value, label}: {icon: React.ReactNode; iconBg: string; value: number; label: string}) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className={cn("flex h-12 w-12 items-center justify-center rounded-xl", iconBg)}>
        {icon}
      </div>
      <div>
        <div className="text-[28px] font-bold leading-none">{value}</div>
        <div className="mt-1 text-[13px] text-slate-500">{label}</div>
      </div>
    </div>
  );
}

// ── Task Row ───────────────────────────────────────────

function TaskRow({
  task,
  expanded,
  historyJobs,
  historyLoading,
  retrying,
  stopping,
  onToggle,
  onRetry,
  onStop,
}: {
  task: DashboardTask;
  expanded: boolean;
  historyJobs: HistoryJob[];
  historyLoading: boolean;
  retrying: boolean;
  stopping: boolean;
  onToggle: () => void;
  onRetry: () => void;
  onStop: () => void;
}) {
  const job = task.latestJob;
  const isFailed = job?.status === "failed";
  const isActive = job?.status && ["pending", "planning", "executing", "verifying", "reviewing"].includes(job.status);

  return (
    <>
      <tr className="border-b border-slate-100 transition-colors hover:bg-slate-50/50">
        <td className="px-5 py-3.5">
          <div className="text-[13px] font-medium leading-relaxed text-slate-800">{task.title}</div>
          <div className="mt-1 flex items-center gap-3 text-xs text-slate-400">
            <span className="flex items-center gap-1">评级: <GradeBadge grade={job?.reviewGrade ?? null} /></span>
            <span>迭代: {job?.attemptCount ?? 0}次</span>
            {job?.startedAt && (
              <span>
                开始: {formatDistanceToNow(new Date(job.startedAt), {addSuffix: true, locale: zhCN})}
              </span>
            )}
          </div>
          {job && (
            <div className="mt-2">
              <WorkflowTimeline status={job.status} compact />
            </div>
          )}
          {isFailed && job.errorMessage && (
            <div className="mt-1.5 inline-block rounded bg-red-50 px-2 py-1 font-mono text-xs text-red-600">
              {job.errorMessage.length > 120 ? job.errorMessage.slice(0, 120) + "..." : job.errorMessage}
            </div>
          )}
        </td>
        <td className="px-5 py-3.5">
          <span className="text-[13px] text-slate-500">{task.projectName}</span>
        </td>
        <td className="px-5 py-3.5">
          <TaskStatusBadge status={task.taskStatus} />
        </td>
        <td className="px-5 py-3.5">
          <ScheduleStatus status={job?.status ?? null} />
        </td>
        <td className="px-5 py-3.5">
          <div className="flex items-center gap-1.5">
            <button onClick={onToggle} className="whitespace-nowrap text-[13px] text-blue-600 hover:underline">
              详情 →
            </button>
            {isActive && (
              <button
                onClick={onStop}
                disabled={stopping}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white transition-colors",
                  stopping ? "bg-slate-400" : "bg-slate-600 hover:bg-slate-700",
                )}
              >
                {stopping ? (
                  <><Loader2 className="h-3 w-3 animate-spin" /> 停止中...</>
                ) : (
                  "停止"
                )}
              </button>
            )}
            {isFailed && (
              <button
                onClick={onRetry}
                disabled={retrying}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white transition-colors",
                  retrying ? "bg-blue-400" : "bg-blue-600 hover:bg-blue-700",
                )}
              >
                {retrying ? (
                  <><Loader2 className="h-3 w-3 animate-spin" /> 执行中...</>
                ) : (
                  "重新执行"
                )}
              </button>
            )}
          </div>
        </td>
      </tr>

      {/* Expanded Detail */}
      {expanded && (
        <tr>
          <td colSpan={5} className="p-0">
            <div className="border-t border-slate-200 bg-slate-50/50">
              <div className="px-6 py-5">
                {/* 当前 Job 工作流节点流 */}
                {task.latestJob && (
                  <div className="mb-5 flex items-center justify-between rounded-lg border border-slate-200 bg-white px-5 py-4">
                    <WorkflowTimeline status={task.latestJob.status} />
                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <span>迭代 {task.latestJob.attemptCount ?? 0} 次</span>
                      {task.latestJob.reviewGrade && (
                        <span className="flex items-center gap-1">
                          评级 <GradeBadge grade={task.latestJob.reviewGrade} />
                        </span>
                      )}
                      <span>
                        耗时{" "}
                        {formatDuration(
                          task.latestJob.startedAt,
                          task.latestJob.finishedAt,
                        )}
                      </span>
                    </div>
                  </div>
                )}
                <div className="mb-4 flex items-center justify-between">
                  <div className="text-[15px] font-semibold text-slate-800">
                    执行历史 ({task.jobHistoryCount}次)
                  </div>
                  <button onClick={onToggle} className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {historyLoading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
                  </div>
                ) : historyJobs.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-400">暂无执行记录</div>
                ) : (
                  <div className="space-y-2.5">
                    {historyJobs.map((job, idx) => (
                      <HistoryCard key={job.id} job={job} index={historyJobs.length - idx} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

// ── History Card ───────────────────────────────────────

function HistoryCard({job, index}: {job: HistoryJob; index: number}) {
  const isDone = job.status === "done";
  const isFailed = job.status === "failed";

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-5 py-4">
      <div className="mb-2 flex flex-wrap items-center gap-2.5">
        <span className="text-[13px] font-bold text-slate-700">#{index}</span>
        <span className={cn("h-2 w-2 rounded-full", isDone ? "bg-emerald-500" : isFailed ? "bg-red-500" : "bg-blue-500")} />
        <span className={cn("text-[13px] font-medium", isDone ? "text-emerald-600" : isFailed ? "text-red-500" : "text-blue-600")}>
          {isDone ? `评审通过(${job.reviewGrade || "—"})` : isFailed ? "执行失败" : job.status}
        </span>
        {job.startedAt && (
          <span className="flex items-center gap-1.5 text-xs text-slate-400">
            <Clock className="h-3 w-3" />
            {new Date(job.startedAt).toLocaleString("zh-CN", {month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"})}
            {" → "}
            {job.finishedAt
              ? new Date(job.finishedAt).toLocaleString("zh-CN", {month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"})
              : "进行中"}
          </span>
        )}
        {job.startedAt && (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
            耗时: {formatDuration(job.startedAt, job.finishedAt)}
          </span>
        )}
      </div>

      {isFailed && job.errorMessage && (
        <div className="mt-2 rounded-md bg-red-50 px-3 py-2 font-mono text-xs text-red-600">
          错误: {job.errorMessage}
        </div>
      )}

      {isDone && job.resultSummary && (
        <div className="mt-2 text-[13px] leading-relaxed text-slate-600">
          {job.resultSummary}
        </div>
      )}

      {(job.executionPlan || job.reviewReport) && (
        <div className="mt-2 flex gap-4">
          {job.executionPlan && (
            <button className="text-xs text-blue-600 hover:underline">计划: [展开查看]</button>
          )}
          {job.reviewReport && (
            <button className="text-xs text-blue-600 hover:underline">评审报告: [展开查看]</button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Page Export ────────────────────────────────────────

export default function SchedulerPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-[1400px] px-6 py-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-800">调度中心</h1>
          <p className="mt-1 text-sm text-slate-500">管理任务调度与执行状态，追踪 AI 代码生成进度</p>
        </div>
        <Suspense fallback={<div className="flex items-center justify-center py-32"><Loader2 className="h-8 w-8 animate-spin text-blue-500" /></div>}>
          <SchedulerInner />
        </Suspense>
      </div>
    </div>
  );
}
