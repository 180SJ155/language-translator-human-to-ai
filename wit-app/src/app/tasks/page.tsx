"use client";

import {useState, useEffect, useCallback, useMemo} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {Copy, Check, GripVertical, ExternalLink} from "lucide-react";

interface Task {
  id: string;
  title: string;
  cursorInstruction: string | null;
  status: string;
  orderIndex: number;
  projectId: string;
  projectName: string | null;
  requirementId: string | null;
  requirementTitle: string | null;
}

const columns = [
  {key: "pending", label: "待处理", dotColor: "bg-slate-400"},
  {key: "in_progress", label: "进行中", dotColor: "bg-blue-500"},
  {key: "completed", label: "已完成", dotColor: "bg-emerald-500"},
] as const;

function TaskCard({
  task,
  seqNo,
  onStatusChange,
}: {
  task: Task;
  seqNo: number;
  onStatusChange: (id: string, status: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!task.cursorInstruction) return;
    await navigator.clipboard.writeText(task.cursorInstruction);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition-shadow hover:shadow-md">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="flex items-start gap-1.5">
          <GripVertical className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 cursor-grab text-slate-300" />
          <span className="flex-shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
            #{seqNo}
          </span>
          <span className="text-[13px] font-medium leading-tight">
            {task.title}
          </span>
        </div>
        {task.requirementId && (
          <Link
            href={`/requirements/${task.requirementId}/output`}
            className="flex-shrink-0 text-slate-400 hover:text-blue-600"
            title="查看业务确认单 & 开发指令"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      {(task.projectName || task.requirementTitle) && (
        <div className="mb-2 flex flex-wrap gap-1">
          {task.projectName && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
              {task.projectName}
            </span>
          )}
          {task.requirementTitle && (
            <span className="inline-flex max-w-[160px] items-center truncate rounded-full bg-blue-50 px-2 py-0.5 text-[11px] text-blue-600">
              {task.requirementTitle}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between">
        <select
          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-500 outline-none"
          value={task.status}
          onChange={(e) => onStatusChange(task.id, e.target.value)}
        >
          <option value="pending">待处理</option>
          <option value="in_progress">进行中</option>
          <option value="completed">已完成</option>
        </select>

        {task.cursorInstruction && (
          <button
            className="flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-700"
            onClick={handleCopy}
          >
            {copied ? (
              <>
                <Check className="h-3 w-3" />
                已复制
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                复制指令
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export default function TasksPage() {
  const searchParams = useSearchParams();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filterProjectId, setFilterProjectId] = useState("");
  const [filterRequirementId, setFilterRequirementId] = useState(
    searchParams.get("requirementId") ?? "",
  );

  const loadTasks = useCallback(() => {
    fetch("/api/tasks")
      .then((r) => r.json())
      .then((data) => setTasks(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  // Derive unique projects from tasks
  const projects = useMemo(() => {
    const map = new Map<string, string>();
    tasks.forEach((t) => {
      if (t.projectId && t.projectName) map.set(t.projectId, t.projectName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({id, name}));
  }, [tasks]);

  // Derive unique requirements from tasks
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
      return true;
    });
  }, [tasks, filterProjectId, filterRequirementId]);

  async function handleStatusChange(id: string, newStatus: string) {
    await fetch(`/api/tasks/${id}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({status: newStatus}),
    });
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? {...t, status: newStatus} : t)),
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">任务看板</h1>
          <p className="mt-1 text-sm text-slate-500">
            管理从需求编译生成的开发任务
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 0 && (
            <select
              className="rounded-lg border border-slate-200 bg-white px-3 py-[7px] text-[13px] outline-none focus:border-blue-600"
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
              className="max-w-[220px] rounded-lg border border-slate-200 bg-white px-3 py-[7px] text-[13px] outline-none focus:border-blue-600"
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
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {columns.map((col) => {
          const colTasks = filteredTasks
            .filter((t) => t.status === col.key)
            .sort((a, b) => a.orderIndex - b.orderIndex);

          return (
            <div
              key={col.key}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${col.dotColor}`} />
                  <span className="text-sm font-semibold text-slate-700">
                    {col.label}
                  </span>
                </div>
                <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                  {colTasks.length}
                </span>
              </div>

              <div className="flex flex-col gap-2.5">
                {colTasks.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-400">
                    暂无任务
                  </div>
                ) : (
                  colTasks.map((t, i) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      seqNo={t.orderIndex + 1}
                      onStatusChange={handleStatusChange}
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
