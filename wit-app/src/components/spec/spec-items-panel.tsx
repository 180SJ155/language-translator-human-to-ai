"use client";

import {useCallback, useEffect, useState} from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";

interface SpecItemRow {
  id: string;
  code: string;
  kind: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  status: "active" | "superseded" | "dropped";
  source: string;
}

interface Coverage {
  taskCount: number;
  testCaseCount: number;
}

interface SpecItemsPanelProps {
  requirementId: string;
}

type CoverageMap = Record<string, Coverage>;

export function SpecItemsPanel({requirementId}: SpecItemsPanelProps) {
  const [items, setItems] = useState<SpecItemRow[]>([]);
  const [coverage, setCoverage] = useState<CoverageMap>({});
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<SpecItemRow>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/requirements/${requirementId}/spec-items`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setItems(data.items ?? []);
      setCoverage(data.coverage ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [requirementId]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function handleExtract() {
    setExtracting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/requirements/${requirementId}/spec-items/extract`,
        {method: "POST"},
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExtracting(false);
    }
  }

  function startEdit(item: SpecItemRow) {
    setEditingId(item.id);
    setExpandedId(item.id);
    setDraft({
      title: item.title,
      description: item.description,
      acceptanceCriteria: [...item.acceptanceCriteria],
      status: item.status,
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft({});
  }

  async function saveEdit() {
    if (!editingId) return;
    try {
      await fetch(`/api/requirements/${requirementId}/spec-items`, {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({items: [{id: editingId, ...draft}]}),
      });
      setEditingId(null);
      setDraft({});
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function addCriterion() {
    const next = [...(draft.acceptanceCriteria ?? []), ""];
    setDraft({...draft, acceptanceCriteria: next});
  }

  function updateCriterion(idx: number, value: string) {
    const next = [...(draft.acceptanceCriteria ?? [])];
    next[idx] = value;
    setDraft({...draft, acceptanceCriteria: next});
  }

  function removeCriterion(idx: number) {
    const next = [...(draft.acceptanceCriteria ?? [])];
    next.splice(idx, 1);
    setDraft({...draft, acceptanceCriteria: next});
  }

  const totalCovered = items.filter(
    (i) => (coverage[i.id]?.testCaseCount ?? 0) > 0,
  ).length;
  const totalActive = items.filter((i) => i.status === "active").length;

  // 排序：active 优先，未覆盖优先
  const sortedItems = [...items].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === "active" ? -1 : 1;
    }
    const aCov = (coverage[a.id]?.testCaseCount ?? 0) > 0;
    const bCov = (coverage[b.id]?.testCaseCount ?? 0) > 0;
    if (aCov !== bCov) return aCov ? 1 : -1;
    return a.code.localeCompare(b.code);
  });

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          <Sparkles className="h-4 w-4 text-violet-500" />
          Spec 规格条目
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-500">
            {totalCovered}/{totalActive} 已覆盖
          </span>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleExtract}
          disabled={extracting}
        >
          {extracting ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
          )}
          {items.length === 0 ? "提取 Spec" : "重新提取"}
        </Button>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-20 items-center justify-center text-[12px] text-slate-400">
          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          加载中...
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="text-[12px] text-slate-500">
          尚无 spec 规格条目。点击"提取 Spec"从 BDD 确认单中抽取结构化验收点。
        </div>
      ) : (
        <ul className="space-y-2">
          {sortedItems.map((item) => {
            const cov = coverage[item.id] ?? {taskCount: 0, testCaseCount: 0};
            const isCovered = cov.testCaseCount > 0;
            const hasTask = cov.taskCount > 0;
            const isExpanded = expandedId === item.id;
            const isEditing = editingId === item.id;
            const isDropped = item.status !== "active";

            return (
              <li
                key={item.id}
                className={cn(
                  "rounded-lg border px-3 py-2 text-[12px]",
                  isDropped
                    ? "border-slate-200 bg-slate-50/50 opacity-60"
                    : isCovered
                      ? "border-emerald-200 bg-emerald-50/40"
                      : "border-amber-200 bg-amber-50/40",
                )}
              >
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setExpandedId(isExpanded ? null : item.id)}
                    className="flex flex-1 items-center gap-2 text-left"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      {item.code}
                    </span>
                    <span
                      className={cn(
                        "truncate font-medium",
                        isDropped ? "text-slate-500 line-through" : "text-slate-700",
                      )}
                    >
                      {item.title}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {isDropped ? (
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">
                        {item.status === "dropped" ? "已废弃" : "已替代"}
                      </span>
                    ) : isCovered ? (
                      <span className="flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        {cov.testCaseCount} 测试
                      </span>
                    ) : hasTask ? (
                      <span className="flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                        <AlertCircle className="h-3 w-3" />
                        未覆盖
                      </span>
                    ) : (
                      <span className="flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                        <AlertCircle className="h-3 w-3" />
                        无关联
                      </span>
                    )}
                    {!isEditing && !isDropped && (
                      <button
                        onClick={() => startEdit(item)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        title="编辑"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && !isEditing && (
                  <div className="mt-2 pl-6">
                    {item.description && (
                      <p className="text-slate-600">{item.description}</p>
                    )}
                    {item.acceptanceCriteria.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5">
                        {item.acceptanceCriteria.map((c, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-1.5 text-slate-600"
                          >
                            <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
                            <span>{c}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-1.5 text-[10px] text-slate-400">
                      来源：{item.source} · 关联任务 {cov.taskCount} · 关联测试 {cov.testCaseCount}
                    </div>
                  </div>
                )}

                {isEditing && (
                  <div className="mt-2 space-y-2 pl-6">
                    <div>
                      <label className="text-[10px] font-medium text-slate-500">
                        标题
                      </label>
                      <input
                        type="text"
                        value={draft.title ?? ""}
                        onChange={(e) =>
                          setDraft({...draft, title: e.target.value})
                        }
                        className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-[12px]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-slate-500">
                        描述
                      </label>
                      <textarea
                        rows={2}
                        value={draft.description ?? ""}
                        onChange={(e) =>
                          setDraft({...draft, description: e.target.value})
                        }
                        className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-[12px]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-medium text-slate-500">
                          验收点
                        </label>
                        <button
                          onClick={addCriterion}
                          className="flex items-center gap-0.5 text-[10px] text-blue-600 hover:text-blue-800"
                        >
                          <Plus className="h-3 w-3" />
                          添加
                        </button>
                      </div>
                      <div className="mt-0.5 space-y-1">
                        {(draft.acceptanceCriteria ?? []).map((c, i) => (
                          <div key={i} className="flex items-center gap-1">
                            <input
                              type="text"
                              value={c}
                              onChange={(e) => updateCriterion(i, e.target.value)}
                              className="flex-1 rounded border border-slate-200 px-2 py-1 text-[12px]"
                            />
                            <button
                              onClick={() => removeCriterion(i)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-slate-500">
                        状态
                      </label>
                      <select
                        value={draft.status ?? "active"}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            status: e.target.value as SpecItemRow["status"],
                          })
                        }
                        className="mt-0.5 rounded border border-slate-200 px-2 py-1 text-[12px]"
                      >
                        <option value="active">active</option>
                        <option value="superseded">superseded</option>
                        <option value="dropped">dropped</option>
                      </select>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={cancelEdit}
                      >
                        取消
                      </Button>
                      <Button size="sm" onClick={saveEdit}>
                        保存
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
