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
} from "./common";
import {apiDelete, apiGet, apiPatch, apiPost, errorMessage} from "./api";
import {
  PRIORITY_META,
  PRIORITY_ORDER,
  TEST_CASE_STATUS_META,
  TEST_CASE_STATUS_ORDER,
  TEST_CASE_TYPE_META,
  TEST_CASE_TYPE_ORDER,
  DEFECT_SEVERITY_META,
  DEFECT_STATUS_META,
  parseStepsText,
  type Priority,
  type ProjectMember,
  type RequirementOption,
  type TaskOption,
  type TestCaseDetail,
  type TestCaseListItem,
  type TestCaseStatus,
  type TestCaseType,
} from "@/lib/testing/client-types";

interface CasesTabProps {
  projectId: string;
  members: ProjectMember[];
  requirements: RequirementOption[];
  tasks: TaskOption[];
  onMutated: () => void;
}

export function CasesTab({
  projectId,
  members,
  requirements,
  tasks,
  onMutated,
}: CasesTabProps) {
  const [cases, setCases] = useState<TestCaseListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  // setState 仅在异步回调内触发，避免 effect 内同步 setState 造成级联渲染
  const load = useCallback(() => {
    apiGet<TestCaseListItem[]>(
      `/api/test-cases?projectId=${encodeURIComponent(projectId)}`,
    )
      .then((rows) => {
        setCases(rows);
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
    return cases.filter((c) => {
      if (kw && !`${c.title} ${c.caseNo}`.toLowerCase().includes(kw)) return false;
      if (typeFilter && c.type !== typeFilter) return false;
      if (statusFilter && c.status !== statusFilter) return false;
      if (priorityFilter && c.priority !== priorityFilter) return false;
      return true;
    });
  }, [cases, search, typeFilter, statusFilter, priorityFilter]);

  function handleMutated() {
    load();
    onMutated();
  }

  return (
    <div>
      <FilterBar className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="搜索用例 / 编号..." />
        <FilterSelect value={typeFilter} onChange={setTypeFilter} aria-label="按类型筛选">
          <option value="">全部类型</option>
          {TEST_CASE_TYPE_ORDER.map((t) => (
            <option key={t} value={t}>
              {TEST_CASE_TYPE_META[t].label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={statusFilter} onChange={setStatusFilter} aria-label="按状态筛选">
          <option value="">全部状态</option>
          {TEST_CASE_STATUS_ORDER.map((s) => (
            <option key={s} value={s}>
              {TEST_CASE_STATUS_META[s].label}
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
          新建用例
        </Button>
      </FilterBar>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={retry} />
      ) : cases.length === 0 ? (
        <EmptyState
          title="该项目暂无测试用例"
          hint="点击「新建用例」创建第一条可复用的测试资产。"
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              新建用例
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState title="没有符合筛选条件的用例" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                  <th className="px-4 py-2.5">编号</th>
                  <th className="px-4 py-2.5">用例标题</th>
                  <th className="px-4 py-2.5">类型</th>
                  <th className="px-4 py-2.5">优先级</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="px-4 py-2.5">负责人</th>
                  <th className="px-4 py-2.5">更新时间</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setDetailId(c.id)}
                    className="cursor-pointer border-t border-slate-50 hover:bg-slate-50/60"
                  >
                    <td className="px-4 py-3 font-medium text-slate-500">{c.caseNo}</td>
                    <td className="px-4 py-3 text-blue-600">{c.title}</td>
                    <td className="px-4 py-3">
                      <EnumBadge meta={TEST_CASE_TYPE_META[c.type]} />
                    </td>
                    <td className="px-4 py-3">
                      <EnumBadge meta={PRIORITY_META[c.priority]} />
                    </td>
                    <td className="px-4 py-3">
                      <EnumBadge meta={TEST_CASE_STATUS_META[c.status]} />
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {c.assigneeName ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {formatDate(c.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="mt-3 text-center text-[12px] text-slate-400">
        共 {cases.length} 条用例
        {filtered.length !== cases.length && ` · 筛选出 ${filtered.length} 条`}
      </div>

      {createOpen && (
        <CaseFormDialog
          projectId={projectId}
          members={members}
          requirements={requirements}
          tasks={tasks}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            handleMutated();
          }}
        />
      )}

      {detailId && (
        <CaseDetailDialog
          caseId={detailId}
          members={members}
          onClose={() => setDetailId(null)}
          onMutated={handleMutated}
        />
      )}
    </div>
  );
}

// ── 新建用例弹窗 ────────────────────────────────────────
function CaseFormDialog({
  projectId,
  members,
  requirements,
  tasks,
  onClose,
  onCreated,
}: {
  projectId: string;
  members: ProjectMember[];
  requirements: RequirementOption[];
  tasks: TaskOption[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TestCaseType>("functional");
  const [priority, setPriority] = useState<Priority>("p2");
  const [status, setStatus] = useState<TestCaseStatus>("draft");
  const [preconditions, setPreconditions] = useState("");
  const [stepsText, setStepsText] = useState("");
  const [expectedResult, setExpectedResult] = useState("");
  const [requirementId, setRequirementId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    if (submitting) return;
    if (!title.trim()) {
      setError("请填写用例标题");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiPost("/api/test-cases", {
        projectId,
        title: title.trim(),
        type,
        priority,
        status,
        preconditions: preconditions.trim() || null,
        steps: parseStepsText(stepsText),
        expectedResult: expectedResult.trim() || null,
        requirementId: requirementId || null,
        taskId: taskId || null,
        assigneeId: assigneeId || null,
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
      title="新建测试用例"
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
        <Field label="用例标题" required>
          <TextInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="如：登录-手机号验证码正常流程"
          />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="类型">
            <Select
              value={type}
              onChange={(e) => setType(e.target.value as TestCaseType)}
            >
              {TEST_CASE_TYPE_ORDER.map((t) => (
                <option key={t} value={t}>
                  {TEST_CASE_TYPE_META[t].label}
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
          <Field label="状态">
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value as TestCaseStatus)}
            >
              {TEST_CASE_STATUS_ORDER.map((s) => (
                <option key={s} value={s}>
                  {TEST_CASE_STATUS_META[s].label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="前置条件">
          <TextArea
            value={preconditions}
            onChange={(e) => setPreconditions(e.target.value)}
            placeholder="执行该用例前需要满足的条件（可选）"
            className="min-h-16"
          />
        </Field>
        <Field
          label="测试步骤"
          hint="每行一步，格式：操作 => 预期（“=> 预期”可省略）"
        >
          <TextArea
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            placeholder={"输入手机号并点击获取验证码 => 收到 6 位验证码\n输入验证码并提交 => 登录成功跳转首页"}
          />
        </Field>
        <Field label="预期结果">
          <TextArea
            value={expectedResult}
            onChange={(e) => setExpectedResult(e.target.value)}
            placeholder="整体预期结果（可选）"
            className="min-h-16"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="关联需求">
            <Select
              value={requirementId}
              onChange={(e) => setRequirementId(e.target.value)}
            >
              <option value="">不关联</option>
              {requirements.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="关联任务">
            <Select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">不关联</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="负责人">
          <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
            <option value="">未指定</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.username}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

// ── 用例详情弹窗（查看 + 编辑状态/负责人 + 删除）─────────
function CaseDetailDialog({
  caseId,
  members,
  onClose,
  onMutated,
}: {
  caseId: string;
  members: ProjectMember[];
  onClose: () => void;
  onMutated: () => void;
}) {
  const [detail, setDetail] = useState<TestCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<TestCaseDetail>(`/api/test-cases/${caseId}`)
      .then((d) => {
        setDetail(d);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [caseId]);

  useEffect(() => {
    load();
  }, [load]);

  async function patchCase(body: Record<string, unknown>) {
    if (saving) return;
    setSaving(true);
    setActionError(null);
    try {
      const updated = await apiPatch<TestCaseDetail>(
        `/api/test-cases/${caseId}`,
        body,
      );
      // PATCH 不返回 defects，保留原有关联缺陷展示
      setDetail((prev) => (prev ? {...prev, ...updated} : updated));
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
      await apiDelete(`/api/test-cases/${caseId}`);
      onMutated();
      onClose();
    } catch (err) {
      setDeleteError(errorMessage(err));
      setDeleting(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={detail ? `${detail.caseNo} · ${detail.title}` : "用例详情"}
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
            <EnumBadge meta={TEST_CASE_TYPE_META[detail.type]} />
            <EnumBadge meta={PRIORITY_META[detail.priority]} />
            <EnumBadge meta={TEST_CASE_STATUS_META[detail.status]} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="状态">
              <Select
                value={detail.status}
                disabled={saving}
                onChange={(e) => patchCase({status: e.target.value})}
              >
                {TEST_CASE_STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {TEST_CASE_STATUS_META[s].label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="负责人">
              <Select
                value={detail.assigneeId ?? ""}
                disabled={saving}
                onChange={(e) =>
                  patchCase({assigneeId: e.target.value || null})
                }
              >
                <option value="">未指定</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.username}
                  </option>
                ))}
                {/* 兼容负责人不在成员列表内的历史数据 */}
                {detail.assigneeId &&
                  !members.some((m) => m.id === detail.assigneeId) && (
                    <option value={detail.assigneeId}>
                      {detail.assigneeName ?? detail.assigneeId}
                    </option>
                  )}
              </Select>
            </Field>
          </div>

          <DetailRow label="所属项目" value={detail.projectName ?? "—"} />
          {detail.requirementTitle && (
            <DetailRow label="关联需求" value={detail.requirementTitle} />
          )}
          {detail.taskTitle && (
            <DetailRow label="关联任务" value={detail.taskTitle} />
          )}
          <DetailRow
            label="前置条件"
            value={detail.preconditions || "—"}
            multiline
          />

          <div>
            <div className="mb-1 text-[12px] font-medium text-slate-600">
              测试步骤
            </div>
            {detail.steps.length === 0 ? (
              <div className="text-[13px] text-slate-400">未填写步骤</div>
            ) : (
              <ol className="space-y-1.5">
                {detail.steps.map((s, i) => (
                  <li
                    key={i}
                    className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-[13px]"
                  >
                    <span className="mr-2 font-medium text-slate-400">
                      {i + 1}.
                    </span>
                    <span className="text-slate-700">{s.action}</span>
                    {s.expected && (
                      <span className="mt-0.5 block pl-6 text-[12px] text-emerald-600">
                        预期：{s.expected}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>

          <DetailRow
            label="预期结果"
            value={detail.expectedResult || "—"}
            multiline
          />

          <div>
            <div className="mb-1 text-[12px] font-medium text-slate-600">
              关联缺陷（{detail.defects.length}）
            </div>
            {detail.defects.length === 0 ? (
              <div className="text-[13px] text-slate-400">暂无关联缺陷</div>
            ) : (
              <div className="space-y-1.5">
                {detail.defects.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 text-[12px]"
                  >
                    <span className="font-medium text-slate-500">{d.defectNo}</span>
                    <span className="flex-1 truncate text-slate-700">{d.title}</span>
                    <EnumBadge meta={DEFECT_SEVERITY_META[d.severity]} />
                    <EnumBadge meta={DEFECT_STATUS_META[d.status]} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-between border-t border-slate-100 pt-3">
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除用例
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
        title="删除测试用例"
        message={
          <span>
            确定要删除用例
            <span className="font-medium text-slate-700">
              「{detail?.title}」
            </span>
            吗？关联的执行记录也会一并移除，此操作不可恢复。
          </span>
        }
        loading={deleting}
        error={deleteError}
        onConfirm={handleDelete}
      />
    </Modal>
  );
}

function DetailRow({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  return (
    <div>
      <div className="mb-0.5 text-[12px] font-medium text-slate-600">{label}</div>
      <div
        className={`text-[13px] text-slate-700 ${
          multiline ? "whitespace-pre-wrap" : ""
        }`}
      >
        {value}
      </div>
    </div>
  );
}
