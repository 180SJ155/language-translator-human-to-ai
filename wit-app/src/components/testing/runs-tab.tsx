"use client";

import {useCallback, useEffect, useMemo, useState} from "react";
import {Bot, Loader2, Play, Plus, Search} from "lucide-react";
import {Button} from "@/components/ui/button";
import {FilterBar, FilterSelect} from "@/components/ui/filter-bar";
import {
  EmptyState,
  EnumBadge,
  ErrorState,
  Field,
  InlineError,
  LoadingState,
  Modal,
  Select,
  TextArea,
  TextInput,
  formatDateTime,
} from "./common";
import {apiGet, apiPatch, apiPost, errorMessage} from "./api";
import {
  PRIORITY_META,
  RUN_CASE_RESULT_ORDER,
  TEST_CASE_TYPE_META,
  TEST_RUN_CASE_STATUS_META,
  TEST_RUN_STATUS_META,
  TEST_RUN_TYPE_META,
  type TestCaseListItem,
  type TestRunCaseItem,
  type TestRunCaseStatus,
  type TestRunDetail,
  type TestRunListItem,
  type TestRunStatus,
  type TestRunType,
} from "@/lib/testing/client-types";

interface RunsTabProps {
  projectId: string;
  onMutated: () => void;
}

export function RunsTab({projectId, onMutated}: RunsTabProps) {
  const [runs, setRuns] = useState<TestRunListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<TestRunListItem[]>(
      `/api/test-runs?projectId=${encodeURIComponent(projectId)}`,
    )
      .then((rows) => {
        setRuns(rows);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  function retry() {
    setLoading(true);
    load();
  }

  const filtered = useMemo(
    () =>
      runs.filter((r) => {
        if (statusFilter && r.status !== statusFilter) return false;
        if (typeFilter && r.type !== typeFilter) return false;
        return true;
      }),
    [runs, statusFilter, typeFilter],
  );

  function handleMutated() {
    load();
    onMutated();
  }

  return (
    <div>
      <FilterBar className="mb-4">
        <FilterSelect
          value={statusFilter}
          onChange={setStatusFilter}
          aria-label="按批次状态筛选"
        >
          <option value="">全部状态</option>
          {(Object.keys(TEST_RUN_STATUS_META) as TestRunStatus[]).map((s) => (
            <option key={s} value={s}>
              {TEST_RUN_STATUS_META[s].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          value={typeFilter}
          onChange={setTypeFilter}
          aria-label="按批次类型筛选"
        >
          <option value="">全部类型</option>
          {(Object.keys(TEST_RUN_TYPE_META) as TestRunType[]).map((t) => (
            <option key={t} value={t}>
              {TEST_RUN_TYPE_META[t].label}
            </option>
          ))}
        </FilterSelect>
        <Button size="sm" className="ml-auto" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          新建执行批次
        </Button>
      </FilterBar>

      <div className="mb-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-[12px] text-slate-500">
        <Bot className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />
        <span>
          批次类型 <b>自动化</b> 仅表示该批次由自动化脚本执行；本页面不会在浏览器中伪造运行自动化，
          执行结果需由本地 / CI 的自动化 runner 或人工按用例逐条回填。
        </span>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : runs.length === 0 ? (
        <EmptyState
          title="该项目暂无执行批次"
          hint="新建批次并选择本项目的测试用例，即可开始记录执行结果。"
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              新建执行批次
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="没有符合筛选条件的批次" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                  <th className="px-4 py-2.5">批次名称</th>
                  <th className="px-4 py-2.5">类型</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5">用例数</th>
                  <th className="px-4 py-2.5">通过</th>
                  <th className="px-4 py-2.5">失败</th>
                  <th className="px-4 py-2.5">进度</th>
                  <th className="px-4 py-2.5">创建时间</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const done =
                    r.passedCount + r.failedCount + r.blockedCount + r.skippedCount;
                  const pct =
                    r.totalCount > 0
                      ? Math.round((done / r.totalCount) * 100)
                      : 0;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setDetailId(r.id)}
                      className="cursor-pointer border-t border-slate-50 hover:bg-slate-50/60"
                    >
                      <td className="px-4 py-3 font-medium text-blue-600">
                        {r.name}
                        {r.version && (
                          <span className="ml-1.5 text-[11px] text-slate-400">
                            {r.version}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <EnumBadge meta={TEST_RUN_TYPE_META[r.type]} />
                      </td>
                      <td className="px-4 py-3">
                        <EnumBadge meta={TEST_RUN_STATUS_META[r.status]} />
                      </td>
                      <td className="px-4 py-3 text-slate-500">{r.totalCount}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-600">
                        {r.passedCount}
                      </td>
                      <td className="px-4 py-3 font-semibold text-rose-600">
                        {r.failedCount}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-cyan-500"
                              style={{width: `${pct}%`}}
                            />
                          </div>
                          <span className="text-[11px] text-slate-500">{pct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-400">
                        {formatDateTime(r.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="mt-3 text-center text-[12px] text-slate-400">
        共 {runs.length} 个批次
      </div>

      {createOpen && (
        <RunCreateDialog
          projectId={projectId}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            handleMutated();
          }}
        />
      )}

      {detailId && (
        <RunDetailDialog
          runId={detailId}
          onClose={() => setDetailId(null)}
          onMutated={handleMutated}
        />
      )}
    </div>
  );
}

// ── 新建批次弹窗 ────────────────────────────────────────
function RunCreateDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<TestRunType>("manual");
  const [version, setVersion] = useState("");
  const [summary, setSummary] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  const [cases, setCases] = useState<TestCaseListItem[]>([]);
  const [casesLoading, setCasesLoading] = useState(true);
  const [casesError, setCasesError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCases = useCallback(() => {
    apiGet<TestCaseListItem[]>(
      `/api/test-cases?projectId=${encodeURIComponent(projectId)}`,
    )
      .then((rows) => {
        setCases(rows);
        setCasesError(null);
      })
      .catch((err) => setCasesError(errorMessage(err)))
      .finally(() => setCasesLoading(false));
  }, [projectId]);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  const visibleCases = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return cases;
    return cases.filter((c) =>
      `${c.title} ${c.caseNo}`.toLowerCase().includes(kw),
    );
  }, [cases, search]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      const allSelected = visibleCases.every((c) => next.has(c.id));
      if (allSelected) visibleCases.forEach((c) => next.delete(c.id));
      else visibleCases.forEach((c) => next.add(c.id));
      return next;
    });
  }

  async function handleSubmit() {
    if (submitting) return;
    if (!name.trim()) {
      setError("请填写批次名称");
      return;
    }
    if (selected.size === 0) {
      setError("请至少选择一条用例");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiPost("/api/test-runs", {
        projectId,
        name: name.trim(),
        type,
        version: version.trim() || null,
        summary: summary.trim() || null,
        caseIds: Array.from(selected),
      });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !submitting && onClose()}
      title="新建执行批次"
      footer={
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-slate-400">
            已选 {selected.size} 条用例
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </Button>
            <Button size="sm" disabled={submitting} onClick={handleSubmit}>
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              创建批次
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {error && <InlineError message={error} />}
        <Field label="批次名称" required>
          <TextInput
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="如：V2.3.2 回归测试"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="类型">
            <Select
              value={type}
              onChange={(e) => setType(e.target.value as TestRunType)}
            >
              {(Object.keys(TEST_RUN_TYPE_META) as TestRunType[]).map((t) => (
                <option key={t} value={t}>
                  {TEST_RUN_TYPE_META[t].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="被测版本">
            <TextInput
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="可选，如 v2.3.2"
            />
          </Field>
        </div>
        {type === "automated" && (
          <div className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-[12px] text-violet-700">
            自动化批次仅标记类型，创建后仍需由 runner 或人工逐条回填结果，页面不会自动运行脚本。
          </div>
        )}
        <Field label="备注">
          <TextArea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="批次说明 / 范围（可选）"
            className="min-h-16"
          />
        </Field>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-slate-600">
              选择用例 <span className="text-rose-500">*</span>
            </span>
            {visibleCases.length > 0 && (
              <button
                type="button"
                onClick={toggleAllVisible}
                className="text-[12px] text-blue-600 hover:underline"
              >
                {visibleCases.every((c) => selected.has(c.id))
                  ? "取消全选"
                  : "全选当前"}
              </button>
            )}
          </div>
          <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              className="w-full border-none bg-transparent text-[13px] outline-none placeholder:text-slate-400"
              placeholder="搜索用例 / 编号..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
            {casesLoading ? (
              <div className="flex h-24 items-center justify-center text-[13px] text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                加载用例...
              </div>
            ) : casesError ? (
              <div className="p-4">
                <InlineError message={casesError} />
              </div>
            ) : cases.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-slate-400">
                该项目暂无用例，请先在「测试用例」中创建。
              </div>
            ) : visibleCases.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-slate-400">
                无匹配用例
              </div>
            ) : (
              visibleCases.map((c) => (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-center gap-2.5 border-b border-slate-50 px-3 py-2 last:border-b-0 hover:bg-slate-50/60"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={() => toggle(c.id)}
                    className="h-3.5 w-3.5"
                  />
                  <span className="w-20 shrink-0 text-[11px] text-slate-400">
                    {c.caseNo}
                  </span>
                  <span className="flex-1 truncate text-[13px] text-slate-700">
                    {c.title}
                  </span>
                  <EnumBadge meta={TEST_CASE_TYPE_META[c.type]} />
                  <EnumBadge meta={PRIORITY_META[c.priority]} />
                </label>
              ))
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ── 批次详情 / 执行弹窗 ─────────────────────────────────
function RunDetailDialog({
  runId,
  onClose,
  onMutated,
}: {
  runId: string;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [detail, setDetail] = useState<TestRunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [transitioning, setTransitioning] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<TestRunDetail>(`/api/test-runs/${runId}`)
      .then((d) => {
        setDetail(d);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [runId]);

  useEffect(() => {
    load();
  }, [load]);

  async function transition(status: TestRunStatus) {
    if (transitioning) return;
    setTransitioning(true);
    setActionError(null);
    try {
      const updated = await apiPatch<TestRunDetail>(`/api/test-runs/${runId}`, {
        status,
      });
      setDetail(updated);
      onMutated();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setTransitioning(false);
    }
  }

  async function recordCase(
    runCaseId: string,
    body: {
      status: TestRunCaseStatus;
      actualResult: string | null;
      errorMessage: string | null;
    },
  ) {
    setActionError(null);
    try {
      const updated = await apiPatch<TestRunDetail>(`/api/test-runs/${runId}`, {
        caseResult: {runCaseId, ...body},
      });
      setDetail(updated);
      onMutated();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  const isRunning = detail?.status === "running";
  const isPending = detail?.status === "pending";

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={detail ? `批次 · ${detail.name}` : "批次详情"}
      className="sm:max-w-2xl"
    >
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState
          message={error}
          onRetry={() => {
            setLoading(true);
            load();
          }}
        />
      ) : detail ? (
        <div className="space-y-4">
          {actionError && <InlineError message={actionError} />}

          <div className="flex flex-wrap items-center gap-2">
            <EnumBadge meta={TEST_RUN_TYPE_META[detail.type]} />
            <EnumBadge meta={TEST_RUN_STATUS_META[detail.status]} />
            {detail.version && (
              <span className="text-[12px] text-slate-400">{detail.version}</span>
            )}
            {detail.triggeredByName && (
              <span className="text-[12px] text-slate-400">
                发起人：{detail.triggeredByName}
              </span>
            )}
          </div>

          <div className="grid grid-cols-5 gap-2 text-center">
            <CountCell label="总数" value={detail.totalCount} tone="text-slate-700" />
            <CountCell label="通过" value={detail.passedCount} tone="text-emerald-600" />
            <CountCell label="失败" value={detail.failedCount} tone="text-rose-600" />
            <CountCell label="阻塞" value={detail.blockedCount} tone="text-amber-600" />
            <CountCell label="跳过" value={detail.skippedCount} tone="text-slate-400" />
          </div>

          {/* 批次级操作 */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2.5">
            {isPending && (
              <>
                <Button
                  size="sm"
                  disabled={transitioning}
                  onClick={() => transition("running")}
                >
                  {transitioning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  开始执行
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={transitioning}
                  onClick={() => transition("aborted")}
                >
                  中止批次
                </Button>
              </>
            )}
            {isRunning && (
              <>
                <span className="mr-1 text-[12px] text-slate-500">
                  记录完各用例后，选择批次终态：
                </span>
                <Button
                  size="sm"
                  disabled={transitioning}
                  onClick={() => transition("passed")}
                >
                  标记通过
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={transitioning}
                  onClick={() => transition("failed")}
                >
                  标记失败
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={transitioning}
                  onClick={() => transition("aborted")}
                >
                  中止
                </Button>
              </>
            )}
            {!isPending && !isRunning && (
              <span className="text-[12px] text-slate-500">
                批次已结束（{TEST_RUN_STATUS_META[detail.status].label}），执行时间：
                {formatDateTime(detail.finishedAt)}
              </span>
            )}
          </div>

          {/* 用例执行列表 */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-slate-600">
              用例执行明细（{detail.runCases.length}）
            </div>
            {detail.runCases.map((rc) => (
              <RunCaseRow
                key={rc.id}
                runCase={rc}
                editable={isRunning}
                onRecord={recordCase}
              />
            ))}
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-3">
            <Button variant="outline" size="sm" onClick={onClose}>
              关闭
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function CountCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="rounded-lg border border-slate-100 bg-white py-2">
      <div className={`text-lg font-bold ${tone}`}>{value}</div>
      <div className="text-[11px] text-slate-400">{label}</div>
    </div>
  );
}

function RunCaseRow({
  runCase,
  editable,
  onRecord,
}: {
  runCase: TestRunCaseItem;
  editable: boolean;
  onRecord: (
    runCaseId: string,
    body: {
      status: TestRunCaseStatus;
      actualResult: string | null;
      errorMessage: string | null;
    },
  ) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<TestRunCaseStatus>(
    RUN_CASE_RESULT_ORDER.includes(runCase.status) ? runCase.status : "passed",
  );
  const [actualResult, setActualResult] = useState(runCase.actualResult ?? "");
  const [errMsg, setErrMsg] = useState(runCase.errorMessage ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onRecord(runCase.id, {
        status: result,
        actualResult: actualResult.trim() || null,
        errorMessage: errMsg.trim() || null,
      });
      setOpen(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-100">
      <div className="flex items-center gap-2 px-3 py-2 text-[13px]">
        <span className="w-20 shrink-0 text-[11px] text-slate-400">
          {runCase.caseNo ?? "—"}
        </span>
        <span className="flex-1 truncate text-slate-700">
          {runCase.caseTitle ?? "（用例已删除）"}
        </span>
        <EnumBadge meta={TEST_RUN_CASE_STATUS_META[runCase.status]} />
        {editable && (
          <Button size="xs" variant="outline" onClick={() => setOpen((v) => !v)}>
            {open ? "收起" : "记录结果"}
          </Button>
        )}
      </div>

      {runCase.actualResult && !open && (
        <div className="border-t border-slate-50 px-3 py-1.5 text-[12px] text-slate-500">
          实际：{runCase.actualResult}
        </div>
      )}
      {runCase.errorMessage && !open && (
        <div className="border-t border-slate-50 px-3 py-1.5 text-[12px] text-rose-500">
          错误：{runCase.errorMessage}
        </div>
      )}

      {editable && open && (
        <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-3 py-2.5">
          {error && <InlineError message={error} />}
          <div className="flex flex-wrap gap-1.5">
            {RUN_CASE_RESULT_ORDER.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setResult(s)}
                className={`rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  result === s
                    ? TEST_RUN_CASE_STATUS_META[s].cls + " ring-1 ring-slate-300"
                    : "bg-white text-slate-500 hover:bg-slate-100"
                }`}
              >
                {TEST_RUN_CASE_STATUS_META[s].label}
              </button>
            ))}
          </div>
          <TextArea
            value={actualResult}
            onChange={(e) => setActualResult(e.target.value)}
            placeholder="实际结果（可选）"
            className="min-h-14 bg-white"
          />
          <TextArea
            value={errMsg}
            onChange={(e) => setErrMsg(e.target.value)}
            placeholder="错误信息 / 失败原因（可选）"
            className="min-h-14 bg-white"
          />
          <div className="flex justify-end">
            <Button size="sm" disabled={saving} onClick={submit}>
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存结果
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
