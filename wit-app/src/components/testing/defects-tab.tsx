"use client";

import {useCallback, useEffect, useMemo, useState} from "react";
import {Loader2, Plus, Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {FilterBar, SearchInput, FilterSelect} from "@/components/ui/filter-bar";
import {
  ConfirmDialog,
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
  formatDate,
  formatDateTime,
} from "./common";
import {apiDelete, apiGet, apiPatch, apiPost, errorMessage} from "./api";
import {
  DEFECT_SEVERITY_META,
  DEFECT_SEVERITY_ORDER,
  DEFECT_STATUS_META,
  DEFECT_STATUS_ORDER,
  PRIORITY_META,
  PRIORITY_ORDER,
  type DefectDetail,
  type DefectListItem,
  type DefectSeverity,
  type DefectStatus,
  type Priority,
  type ProjectMember,
  type TestCaseListItem,
  type TestRunListItem,
} from "@/lib/testing/client-types";

interface DefectsTabProps {
  projectId: string;
  members: ProjectMember[];
  onMutated: () => void;
}

export function DefectsTab({projectId, members, onMutated}: DefectsTabProps) {
  const [defects, setDefects] = useState<DefectListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<DefectListItem[]>(
      `/api/defects?projectId=${encodeURIComponent(projectId)}`,
    )
      .then((rows) => {
        setDefects(rows);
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

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return defects.filter((d) => {
      if (kw && !`${d.title} ${d.defectNo}`.toLowerCase().includes(kw)) return false;
      if (severityFilter && d.severity !== severityFilter) return false;
      if (statusFilter && d.status !== statusFilter) return false;
      if (priorityFilter && d.priority !== priorityFilter) return false;
      return true;
    });
  }, [defects, search, severityFilter, statusFilter, priorityFilter]);

  function handleMutated() {
    load();
    onMutated();
  }

  return (
    <div>
      <FilterBar className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="搜索缺陷 / 编号..." />
        <FilterSelect
          value={severityFilter}
          onChange={setSeverityFilter}
          aria-label="按严重等级筛选"
        >
          <option value="">全部严重等级</option>
          {DEFECT_SEVERITY_ORDER.map((s) => (
            <option key={s} value={s}>
              {DEFECT_SEVERITY_META[s].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          value={statusFilter}
          onChange={setStatusFilter}
          aria-label="按状态筛选"
        >
          <option value="">全部状态</option>
          {DEFECT_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {DEFECT_STATUS_META[s].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          value={priorityFilter}
          onChange={setPriorityFilter}
          aria-label="按优先级筛选"
        >
          <option value="">全部优先级</option>
          {PRIORITY_ORDER.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_META[p].label}
            </option>
          ))}
        </FilterSelect>
        <Button size="sm" className="ml-auto" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
          新建缺陷
        </Button>
      </FilterBar>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : defects.length === 0 ? (
        <EmptyState
          title="该项目暂无缺陷"
          hint="点击「新建缺陷」记录第一个问题。"
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              新建缺陷
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="没有符合筛选条件的缺陷" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                  <th className="px-4 py-2.5">编号</th>
                  <th className="px-4 py-2.5">缺陷标题</th>
                  <th className="px-4 py-2.5">严重等级</th>
                  <th className="px-4 py-2.5">优先级</th>
                  <th className="px-4 py-2.5">关联用例</th>
                  <th className="px-4 py-2.5">负责人</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5">发现时间</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => setDetailId(d.id)}
                    className="cursor-pointer border-t border-slate-50 hover:bg-slate-50/60"
                  >
                    <td className="px-4 py-3 font-medium text-slate-500">
                      {d.defectNo}
                    </td>
                    <td className="px-4 py-3 text-blue-600">{d.title}</td>
                    <td className="px-4 py-3">
                      <EnumBadge meta={DEFECT_SEVERITY_META[d.severity]} />
                    </td>
                    <td className="px-4 py-3">
                      <EnumBadge meta={PRIORITY_META[d.priority]} />
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {d.testCaseNo ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {d.assigneeName ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <EnumBadge meta={DEFECT_STATUS_META[d.status]} />
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {formatDate(d.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="mt-3 text-center text-[12px] text-slate-400">
        共 {defects.length} 个缺陷
        {filtered.length !== defects.length && ` · 筛选出 ${filtered.length} 个`}
      </div>

      {createOpen && (
        <DefectCreateDialog
          projectId={projectId}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            handleMutated();
          }}
        />
      )}

      {detailId && (
        <DefectDetailDialog
          defectId={detailId}
          members={members}
          onClose={() => setDetailId(null)}
          onMutated={handleMutated}
        />
      )}
    </div>
  );
}

// ── 新建缺陷弹窗 ────────────────────────────────────────
function DefectCreateDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<DefectSeverity>("major");
  const [priority, setPriority] = useState<Priority>("p2");
  const [testCaseId, setTestCaseId] = useState("");
  const [testRunId, setTestRunId] = useState("");

  const [cases, setCases] = useState<TestCaseListItem[]>([]);
  const [runs, setRuns] = useState<TestRunListItem[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // 关联项为可选，加载失败不阻断创建
    apiGet<TestCaseListItem[]>(
      `/api/test-cases?projectId=${encodeURIComponent(projectId)}`,
    )
      .then(setCases)
      .catch(() => {});
    apiGet<TestRunListItem[]>(
      `/api/test-runs?projectId=${encodeURIComponent(projectId)}`,
    )
      .then(setRuns)
      .catch(() => {});
  }, [projectId]);

  async function handleSubmit() {
    if (submitting) return;
    if (!title.trim()) {
      setError("请填写缺陷标题");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiPost("/api/defects", {
        projectId,
        title: title.trim(),
        description: description.trim() || null,
        severity,
        priority,
        testCaseId: testCaseId || null,
        testRunId: testRunId || null,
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
      title="新建缺陷"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={submitting} onClick={onClose}>
            取消
          </Button>
          <Button size="sm" disabled={submitting} onClick={handleSubmit}>
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            创建
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {error && <InlineError message={error} />}
        <Field label="缺陷标题" required>
          <TextInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="如：批量导入 5000 条时页面崩溃"
          />
        </Field>
        <Field label="描述">
          <TextArea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="复现步骤 / 现象 / 期望（可选）"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="严重等级">
            <Select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as DefectSeverity)}
            >
              {DEFECT_SEVERITY_ORDER.map((s) => (
                <option key={s} value={s}>
                  {DEFECT_SEVERITY_META[s].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="优先级">
            <Select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
            >
              {PRIORITY_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="关联用例">
            <Select
              value={testCaseId}
              onChange={(e) => setTestCaseId(e.target.value)}
            >
              <option value="">不关联</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.caseNo} · {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="关联批次">
            <Select value={testRunId} onChange={(e) => setTestRunId(e.target.value)}>
              <option value="">不关联</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

// ── 缺陷详情弹窗（history + 更新状态/处理意见 + 删除）────
function DefectDetailDialog({
  defectId,
  members,
  onClose,
  onMutated,
}: {
  defectId: string;
  members: ProjectMember[];
  onClose: () => void;
  onMutated: () => void;
}) {
  const [detail, setDetail] = useState<DefectDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [nextStatus, setNextStatus] = useState<DefectStatus>("open");
  const [comment, setComment] = useState("");
  const [resolution, setResolution] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<DefectDetail>(`/api/defects/${defectId}`)
      .then((d) => {
        setDetail(d);
        setNextStatus(d.status);
        setResolution(d.resolution ?? "");
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [defectId]);

  useEffect(() => {
    load();
  }, [load]);

  async function patchDefect(body: Record<string, unknown>) {
    if (saving) return;
    setSaving(true);
    setActionError(null);
    try {
      const updated = await apiPatch<DefectDetail>(
        `/api/defects/${defectId}`,
        body,
      );
      setDetail(updated);
      setNextStatus(updated.status);
      setResolution(updated.resolution ?? "");
      setComment("");
      onMutated();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiDelete(`/api/defects/${defectId}`);
      onMutated();
      onClose();
    } catch (err) {
      setDeleteError(errorMessage(err));
      setDeleting(false);
    }
  }

  const statusChanged = detail ? nextStatus !== detail.status : false;
  const resolutionChanged = detail
    ? resolution.trim() !== (detail.resolution ?? "")
    : false;

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={detail ? `${detail.defectNo} · ${detail.title}` : "缺陷详情"}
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
            <EnumBadge meta={DEFECT_SEVERITY_META[detail.severity]} />
            <EnumBadge meta={PRIORITY_META[detail.priority]} />
            <EnumBadge meta={DEFECT_STATUS_META[detail.status]} />
          </div>

          {detail.description && (
            <DetailBlock label="描述" value={detail.description} />
          )}

          <div className="grid grid-cols-2 gap-3 text-[13px]">
            <MetaLine label="报告人" value={detail.reporterName ?? "—"} />
            <MetaLine label="发现时间" value={formatDateTime(detail.createdAt)} />
            <MetaLine label="关联用例" value={detail.testCaseNo ?? "—"} />
            <MetaLine label="关联批次" value={detail.testRunName ?? "—"} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="负责人">
              <Select
                value={detail.assigneeId ?? ""}
                disabled={saving}
                onChange={(e) =>
                  patchDefect({assigneeId: e.target.value || null})
                }
              >
                <option value="">未指定</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.username}
                  </option>
                ))}
                {detail.assigneeId &&
                  !members.some((m) => m.id === detail.assigneeId) && (
                    <option value={detail.assigneeId}>
                      {detail.assigneeName ?? detail.assigneeId}
                    </option>
                  )}
              </Select>
            </Field>
          </div>

          {/* 更新状态 */}
          <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/60 p-3">
            <div className="text-[12px] font-medium text-slate-600">更新状态</div>
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={nextStatus}
                disabled={saving}
                onChange={(e) => setNextStatus(e.target.value as DefectStatus)}
                className="bg-white"
              >
                {DEFECT_STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {DEFECT_STATUS_META[s].label}
                  </option>
                ))}
              </Select>
              <Button
                size="sm"
                disabled={saving || !statusChanged}
                onClick={() =>
                  patchDefect({
                    status: nextStatus,
                    comment: comment.trim() || null,
                  })
                }
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                提交状态变更
              </Button>
            </div>
            <TextArea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="状态变更说明（可选，会写入历史）"
              className="min-h-14 bg-white"
            />
          </div>

          {/* 处理意见 */}
          <div className="space-y-2">
            <Field label="处理意见 / 解决方案">
              <TextArea
                value={resolution}
                onChange={(e) => setResolution(e.target.value)}
                placeholder="记录处理结论（可选）"
                className="min-h-16"
              />
            </Field>
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="outline"
                disabled={saving || !resolutionChanged}
                onClick={() =>
                  patchDefect({resolution: resolution.trim() || null})
                }
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                保存处理意见
              </Button>
            </div>
          </div>

          {/* 状态历史 */}
          <div>
            <div className="mb-1.5 text-[12px] font-medium text-slate-600">
              状态历史（{detail.history.length}）
            </div>
            <div className="space-y-1.5">
              {detail.history.map((h) => (
                <div
                  key={h.id}
                  className="rounded-lg border border-slate-100 px-3 py-2 text-[12px]"
                >
                  <div className="flex items-center gap-1.5">
                    {h.fromStatus ? (
                      <>
                        <EnumBadge meta={DEFECT_STATUS_META[h.fromStatus]} />
                        <span className="text-slate-400">→</span>
                      </>
                    ) : (
                      <span className="text-slate-400">创建</span>
                    )}
                    <EnumBadge meta={DEFECT_STATUS_META[h.toStatus]} />
                    <span className="ml-auto text-slate-400">
                      {formatDateTime(h.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-slate-500">
                    <span>{h.actorName ?? "系统"}</span>
                    {h.comment && (
                      <span className="text-slate-600">· {h.comment}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-between border-t border-slate-100 pt-3">
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除缺陷
            </Button>
            <Button variant="outline" size="sm" onClick={onClose}>
              关闭
            </Button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="删除缺陷"
        message={
          <span>
            确定要删除缺陷
            <span className="font-medium text-slate-700">
              「{detail?.title}」
            </span>
            吗？此操作不可恢复。
          </span>
        }
        loading={deleting}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </Modal>
  );
}

function DetailBlock({label, value}: {label: string; value: string}) {
  return (
    <div>
      <div className="mb-0.5 text-[12px] font-medium text-slate-600">{label}</div>
      <div className="whitespace-pre-wrap text-[13px] text-slate-700">{value}</div>
    </div>
  );
}

function MetaLine({label, value}: {label: string; value: string}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-slate-400">{label}：</span>
      <span className="text-slate-700">{value}</span>
    </div>
  );
}
