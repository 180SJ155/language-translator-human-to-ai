"use client";

import {useCallback, useEffect, useState} from "react";
import {Bug, CheckCircle2, ListChecks, PauseCircle, XCircle} from "lucide-react";
import {PageHeader} from "@/components/ui/page-header";
import {ErrorState, LoadingState} from "@/components/testing/common";
import {apiGet, errorMessage} from "@/components/testing/api";
import {CasesTab} from "@/components/testing/cases-tab";
import {RunsTab} from "@/components/testing/runs-tab";
import {DefectsTab} from "@/components/testing/defects-tab";
import {ReportsTab} from "@/components/testing/reports-tab";
import type {
  ProjectMember,
  ProjectOption,
  RequirementOption,
  TaskOption,
  TestingSummary,
} from "@/lib/testing/client-types";

type Tab = "cases" | "runs" | "defects" | "reports";

const TABS: {key: Tab; label: string}[] = [
  {key: "cases", label: "测试用例"},
  {key: "runs", label: "执行批次"},
  {key: "defects", label: "缺陷跟踪"},
  {key: "reports", label: "测试报告"},
];

interface RawProject {
  id: string;
  name: string;
}

interface RawRequirement {
  id: string;
  title: string;
}

interface RawTask {
  id: string;
  title: string;
}

export default function TestingPage() {
  const [projects, setProjects] = useState<ProjectOption[] | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectId, setProjectId] = useState<string | null>(null);

  const [tab, setTab] = useState<Tab>("cases");

  const [summary, setSummary] = useState<TestingSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [requirements, setRequirements] = useState<RequirementOption[]>([]);
  const [tasks, setTasks] = useState<TaskOption[]>([]);

  // ── 加载可访问项目（setState 仅在异步回调内，避免 effect 内同步 setState）──
  const loadProjects = useCallback(() => {
    apiGet<RawProject[]>("/api/projects")
      .then((rows) => {
        const options = rows.map((p) => ({id: p.id, name: p.name}));
        setProjects(options);
        setProjectsError(null);
        setProjectId((prev) =>
          prev && options.some((o) => o.id === prev)
            ? prev
            : (options[0]?.id ?? null),
        );
      })
      .catch((err) => {
        setProjects(null);
        setProjectsError(errorMessage(err));
      })
      .finally(() => setProjectsLoading(false));
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  // ── 加载 summary（顶部统计 + 报告依赖）──
  const loadSummary = useCallback(() => {
    if (!projectId) return;
    apiGet<TestingSummary>(
      `/api/testing/summary?projectId=${encodeURIComponent(projectId)}`,
    )
      .then((s) => {
        setSummary(s);
        setSummaryError(null);
      })
      .catch((err) => {
        setSummary(null);
        setSummaryError(errorMessage(err));
      })
      .finally(() => setSummaryLoading(false));
  }, [projectId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // ── 加载辅助下拉数据（成员 / 需求 / 任务），失败不阻断主流程 ──
  const loadAuxiliary = useCallback(() => {
    if (!projectId) return;
    apiGet<{members: ProjectMember[]}>(`/api/projects/${projectId}/members`)
      .then((d) => setMembers(d.members ?? []))
      .catch(() => setMembers([]));
    apiGet<RawRequirement[]>(
      `/api/requirements?projectId=${encodeURIComponent(projectId)}`,
    )
      .then((rows) =>
        setRequirements(rows.map((r) => ({id: r.id, title: r.title}))),
      )
      .catch(() => setRequirements([]));
    apiGet<RawTask[]>(`/api/tasks?projectId=${encodeURIComponent(projectId)}`)
      .then((rows) => setTasks(rows.map((t) => ({id: t.id, title: t.title}))))
      .catch(() => setTasks([]));
  }, [projectId]);

  useEffect(() => {
    loadAuxiliary();
  }, [loadAuxiliary]);

  // 用户切换项目：在事件处理内重置选中态与 summary（此处 setState 是允许的）
  function handleSelectProject(nextId: string) {
    if (nextId === projectId) return;
    setSummary(null);
    setSummaryLoading(true);
    setSummaryError(null);
    setMembers([]);
    setRequirements([]);
    setTasks([]);
    setTab("cases");
    setProjectId(nextId);
  }

  const currentProject = projects?.find((p) => p.id === projectId) ?? null;

  return (
    <div>
      <PageHeader
        title="测试管理"
        subtitle="按项目管理测试用例、执行批次与缺陷跟踪"
        actions={
          projects && projects.length > 0 && projectId ? (
            <label className="flex items-center gap-2 text-[13px] text-slate-500">
              项目
              <select
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[13px] text-slate-700 outline-none focus:border-blue-500"
                value={projectId}
                onChange={(e) => handleSelectProject(e.target.value)}
                aria-label="选择项目"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null
        }
      />

      {projectsLoading ? (
        <LoadingState label="加载项目..." />
      ) : projectsError ? (
        <ErrorState
          message={projectsError}
          onRetry={() => {
            setProjectsLoading(true);
            loadProjects();
          }}
        />
      ) : !projects || projects.length === 0 ? (
        <ErrorState message="暂无可访问的项目，请先创建或加入一个项目后再使用测试管理。" />
      ) : !projectId ? (
        <ErrorState message="请选择一个项目" />
      ) : (
        <>
          {/* 顶部统计：全部来自 summary */}
          <SummaryStats
            summary={summary}
            loading={summaryLoading}
            error={summaryError}
            onRetry={loadSummary}
          />

          {/* Tabs */}
          <div className="mb-4 flex gap-1 border-b border-slate-200">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`px-4 py-2.5 text-[13px] font-medium transition-colors ${
                  tab === t.key
                    ? "border-b-2 border-blue-600 text-blue-600"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "cases" && (
            <CasesTab
              key={`cases-${projectId}`}
              projectId={projectId}
              members={members}
              requirements={requirements}
              tasks={tasks}
              onMutated={loadSummary}
            />
          )}
          {tab === "runs" && (
            <RunsTab
              key={`runs-${projectId}`}
              projectId={projectId}
              onMutated={loadSummary}
            />
          )}
          {tab === "defects" && (
            <DefectsTab
              key={`defects-${projectId}`}
              projectId={projectId}
              members={members}
              onMutated={loadSummary}
            />
          )}
          {tab === "reports" &&
            (summaryLoading ? (
              <LoadingState label="加载报告..." />
            ) : summaryError ? (
              <ErrorState message={summaryError} onRetry={loadSummary} />
            ) : summary ? (
              <ReportsTab
                summary={summary}
                projectName={currentProject?.name ?? "—"}
              />
            ) : null)}
        </>
      )}
    </div>
  );
}

function SummaryStats({
  summary,
  loading,
  error,
  onRetry,
}: {
  summary: TestingSummary | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (loading && !summary) {
    return (
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({length: 5}).map((_, i) => (
          <div
            key={i}
            className="h-[92px] animate-pulse rounded-xl border border-slate-200 bg-slate-50"
          />
        ))}
      </div>
    );
  }
  if (error && !summary) {
    return (
      <div className="mb-5">
        <ErrorState message={error} onRetry={onRetry} />
      </div>
    );
  }
  if (!summary) return null;

  const {cases, execution, defects} = summary;
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <TestStat label="用例总数" value={cases.total} tone="blue" icon={ListChecks} />
      <TestStat
        label="执行通过"
        value={execution.passed}
        tone="emerald"
        icon={CheckCircle2}
      />
      <TestStat label="执行失败" value={execution.failed} tone="rose" icon={XCircle} />
      <TestStat
        label="阻塞"
        value={execution.blocked}
        tone="amber"
        icon={PauseCircle}
      />
      <TestStat label="待处理缺陷" value={defects.open} tone="rose" icon={Bug} />
    </div>
  );
}

function TestStat({
  label,
  value,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  tone: "emerald" | "rose" | "amber" | "violet" | "blue";
  icon: typeof CheckCircle2;
}) {
  const cls = {
    emerald: "text-emerald-600",
    rose: "text-rose-600",
    amber: "text-amber-600",
    violet: "text-violet-600",
    blue: "text-blue-600",
  }[tone];
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 text-center">
      <Icon className={`mx-auto mb-1 h-5 w-5 ${cls}`} />
      <div className={`text-2xl font-bold ${cls}`}>{value}</div>
      <div className="mt-0.5 text-[12px] text-slate-500">{label}</div>
    </div>
  );
}
