"use client";

import {useState, useEffect, useCallback, useMemo} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {Copy, Check, GripVertical, ExternalLink, Trash2} from "lucide-react";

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
  onDelete,
}: {
  task: Task;
  seqNo: number;
  onStatusChange: (id: string, status: string) => void;
  onDelete: (id: string, title: string) => void;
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
          <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-grab text-slate-300" />
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
            #{seqNo}
          </span>
          <span className="text-[13px] font-medium leading-tight">
            {task.title}
          </span>
        </div>
        {task.requirementId && (
          <Link
            href={`/requirements/${task.requirementId}/output`}
            className="shrink-0 text-slate-400 hover:text-blue-600"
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
            <span className="inline-flex max-w-40 items-center truncate rounded-full bg-blue-50 px-2 py-0.5 text-[11px] text-blue-600">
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

        <div className="flex items-center gap-1.5">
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
          <button
            className="flex h-5 w-5 items-center justify-center rounded text-slate-300 hover:bg-red-50 hover:text-red-400"
            onClick={() => onDelete(task.id, task.title)}
            title="删除任务"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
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
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);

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

  async function handleDelete(id: string) {
    await fetch(`/api/tasks/${id}`, {method: "DELETE"});
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setConfirmDelete(null);
  }

  return (
    <div className="flex flex-col" style={{height: "calc(100vh - 104px)"}}>
      <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">任务看板</h1>
          <p className="mt-1 text-sm text-slate-500">
            管理从需求编译生成的开发任务
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 0 && (
            <select
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] outline-none focus:border-blue-600"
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
              className="max-w-55 rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] outline-none focus:border-blue-600"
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

      <div className="grid min-h-0 flex-1 grid-cols-3 gap-4">
        {columns.map((col) => {
          const colTasks = filteredTasks
            .filter((t) => t.status === col.key)
            .sort((a, b) => a.orderIndex - b.orderIndex);

          return (
            <div
              key={col.key}
              className="flex flex-col rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div className="mb-3 flex shrink-0 items-center justify-between">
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

              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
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
                      onDelete={(id, title) => setConfirmDelete({id, title})}
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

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
