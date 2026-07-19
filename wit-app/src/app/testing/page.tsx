"use client";

import {useEffect, useMemo, useState} from "react";
import {
  CheckCircle2,
  XCircle,
  PauseCircle,
  Bot,
  Bug,
  ChevronRight,
  Play,
  FileBarChart,
  Info,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {PageHeader} from "@/components/ui/page-header";
import {FilterBar, SearchInput, FilterSelect} from "@/components/ui/filter-bar";
import {DemoBadge, DemoFieldTag} from "@/components/ui/demo-badge";
import {
  DEMO_TEST_GROUPS,
  DEMO_AUTOMATION_BATCHES,
  DEMO_BUGS,
  DEMO_TEST_STATS,
  DEMO_TEST_REPORT,
  TEST_CASE_STATUS_META,
  TEST_TYPE_CLS,
  PRIORITY_CLS,
  BUG_SEVERITY_CLS,
  BUG_STATUS_CLS,
  type DemoTestSystemGroup,
  type DemoTestCase,
  type TestCaseStatus,
} from "@/lib/demo/testing";

type Tab = "cases" | "auto" | "bugs" | "reports";

interface ApiTask {
  id: string;
  title: string;
  status: string;
  projectName: string | null;
  requirementId: string | null;
  requirementTitle: string | null;
  testCases:
    | {title: string; steps: string; expected: string; done?: boolean}[]
    | null;
}

/** 从真实 /api/tasks 聚合测试用例，按 系统 → 需求 组织 */
function buildRealGroups(tasks: ApiTask[]): DemoTestSystemGroup[] {
  const bySystem = new Map<string, Map<string, DemoTestCase[]>>();

  for (const t of tasks) {
    if (!t.testCases || t.testCases.length === 0) continue;
    const system = t.projectName ?? "未归类系统";
    const reqTitle = t.requirementTitle ?? t.title;
    if (!bySystem.has(system)) bySystem.set(system, new Map());
    const reqMap = bySystem.get(system)!;
    if (!reqMap.has(reqTitle)) reqMap.set(reqTitle, []);
    const list = reqMap.get(reqTitle)!;
    t.testCases.forEach((tc, i) => {
      list.push({
        id: `${t.id.slice(0, 6)}-${String(i + 1).padStart(3, "0")}`,
        name: tc.title,
        type: "功能",
        priority: "P1",
        status: tc.done ? "passed" : "pending",
        executor: "—",
        date: "—",
      });
    });
  }

  const groups: DemoTestSystemGroup[] = [];
  let ri = 0;
  for (const [system, reqMap] of bySystem) {
    const requirements = Array.from(reqMap.entries()).map(([title, cases]) => {
      ri += 1;
      return {
        reqCode: `REQ-${String(ri).padStart(3, "0")}`,
        reqTitle: title,
        cases,
      };
    });
    const caseCount = requirements.reduce((s, r) => s + r.cases.length, 0);
    groups.push({
      system,
      reqCount: requirements.length,
      caseCount,
      requirements,
    });
  }
  return groups;
}

function countByStatus(groups: DemoTestSystemGroup[]) {
  let passed = 0;
  let failed = 0;
  let blocked = 0;
  let total = 0;
  for (const g of groups)
    for (const r of g.requirements)
      for (const c of r.cases) {
        total += 1;
        if (c.status === "passed") passed += 1;
        else if (c.status === "failed") failed += 1;
        else if (c.status === "blocked") blocked += 1;
      }
  return {passed, failed, blocked, total};
}

export default function TestingPage() {
  const [tab, setTab] = useState<Tab>("cases");
  const [realGroups, setRealGroups] = useState<DemoTestSystemGroup[] | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/tasks")
      .then((r) => r.json())
      .then((data: ApiTask[]) => {
        if (Array.isArray(data)) {
          const groups = buildRealGroups(data);
          const {total} = countByStatus(groups);
          if (total > 0) setRealGroups(groups);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const usingReal = realGroups !== null;
  const groups = realGroups ?? DEMO_TEST_GROUPS;
  const caseStats = countByStatus(groups);

  return (
    <div>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            测试管理 <DemoBadge label={usingReal ? "部分演示数据" : "演示数据"} />
          </span>
        }
        subtitle="AI 生成测试用例、自动化接口测试与全域缺陷跟踪"
        actions={
          <>
            <Button
              size="sm"
              onClick={() =>
                setNotice("演示：已触发自动化测试，预计耗时 3-5 分钟（未真实执行）。")
              }
            >
              <Play className="mr-1.5 h-3.5 w-3.5" />
              执行自动化测试
            </Button>
            <Button size="sm" variant="outline" onClick={() => setTab("reports")}>
              <FileBarChart className="mr-1.5 h-3.5 w-3.5" />
              测试报告
            </Button>
          </>
        }
      />

      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-700">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
          <button
            className="ml-auto text-amber-500 hover:text-amber-700"
            onClick={() => setNotice(null)}
          >
            关闭
          </button>
        </div>
      )}

      {/* Stats */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <TestStat label="测试通过" value={caseStats.passed} tone="emerald" icon={CheckCircle2} demo={!usingReal} />
        <TestStat label="测试失败" value={caseStats.failed} tone="rose" icon={XCircle} demo={!usingReal} />
        <TestStat label="阻塞中" value={caseStats.blocked} tone="amber" icon={PauseCircle} demo={!usingReal} />
        <TestStat label="自动化覆盖" value={`${DEMO_TEST_STATS.automationCoverage}%`} tone="violet" icon={Bot} demo />
        <TestStat label="待修复缺陷" value={DEMO_TEST_STATS.openBugs} tone="rose" icon={Bug} demo />
      </div>

      {/* Tabs */}
      <div className="mb-4 flex gap-1 border-b border-slate-200">
        {(
          [
            {key: "cases", label: "测试用例"},
            {key: "auto", label: "自动化测试"},
            {key: "bugs", label: "缺陷跟踪"},
            {key: "reports", label: "测试报告"},
          ] as const
        ).map((t) => (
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
        <CasesTab groups={groups} usingReal={usingReal} loading={loading} />
      )}
      {tab === "auto" && <AutoTab onRun={() => setNotice("演示：已触发全量自动化（未真实执行）。")} />}
      {tab === "bugs" && <BugsTab />}
      {tab === "reports" && <ReportsTab />}
    </div>
  );
}

function TestStat({
  label,
  value,
  tone,
  icon: Icon,
  demo = false,
}: {
  label: string;
  value: string | number;
  tone: "emerald" | "rose" | "amber" | "violet";
  icon: typeof CheckCircle2;
  demo?: boolean;
}) {
  const cls = {
    emerald: "text-emerald-600",
    rose: "text-rose-600",
    amber: "text-amber-600",
    violet: "text-violet-600",
  }[tone];
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 text-center">
      <Icon className={`mx-auto mb-1 h-5 w-5 ${cls}`} />
      <div className={`text-2xl font-bold ${cls}`}>{value}</div>
      <div className="mt-0.5 text-[12px] text-slate-500">
        {label}
        {demo && <DemoFieldTag />}
      </div>
    </div>
  );
}

function CasesTab({
  groups,
  usingReal,
  loading,
}: {
  groups: DemoTestSystemGroup[];
  usingReal: boolean;
  loading: boolean;
}) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(
    () => (groups[0] ? {[groups[0].system]: true} : {}),
  );
  const [openReqs, setOpenReqs] = useState<Record<string, boolean>>({});

  const totals = useMemo(() => {
    let reqCount = 0;
    let caseCount = 0;
    for (const g of groups) {
      reqCount += g.requirements.length;
      caseCount += g.requirements.reduce((s, r) => s + r.cases.length, 0);
    }
    return {sys: groups.length, req: reqCount, cases: caseCount};
  }, [groups]);

  function matchCase(c: DemoTestCase) {
    if (search && !c.name.toLowerCase().includes(search.toLowerCase()))
      return false;
    if (typeFilter && c.type !== typeFilter) return false;
    if (statusFilter && c.status !== statusFilter) return false;
    return true;
  }

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-slate-400">
        加载中...
      </div>
    );
  }

  return (
    <div>
      <FilterBar className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="搜索用例..." />
        <FilterSelect value={typeFilter} onChange={setTypeFilter} aria-label="按类型筛选">
          <option value="">全部类型</option>
          <option value="功能">功能测试</option>
          <option value="接口">接口测试</option>
          <option value="性能">性能测试</option>
        </FilterSelect>
        <FilterSelect value={statusFilter} onChange={setStatusFilter} aria-label="按状态筛选">
          <option value="">全部状态</option>
          <option value="passed">通过</option>
          <option value="failed">失败</option>
          <option value="blocked">阻塞</option>
          <option value="pending">未执行</option>
        </FilterSelect>
        {usingReal ? (
          <span className="ml-auto rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-600">
            用例来自真实任务
          </span>
        ) : (
          <DemoBadge className="ml-auto" label="用例为演示数据" />
        )}
      </FilterBar>

      <div className="space-y-3">
        {groups.map((g) => {
          const open = openGroups[g.system] ?? false;
          const stat = {
            pass: 0,
            fail: 0,
            block: 0,
          };
          g.requirements.forEach((r) =>
            r.cases.forEach((c) => {
              if (c.status === "passed") stat.pass += 1;
              else if (c.status === "failed") stat.fail += 1;
              else if (c.status === "blocked") stat.block += 1;
            }),
          );
          return (
            <div
              key={g.system}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <button
                onClick={() =>
                  setOpenGroups((p) => ({...p, [g.system]: !open}))
                }
                className="flex w-full items-center gap-2.5 border-b border-slate-100 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100/60"
              >
                <ChevronRight
                  className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-90" : ""}`}
                />
                <span className="text-[14px] font-semibold text-slate-700">
                  {g.system}
                </span>
                <span className="ml-auto flex items-center gap-3 text-[12px] text-slate-500">
                  <span>{g.reqCount} 条需求</span>
                  <span className="text-slate-300">|</span>
                  <span>{g.caseCount} 用例</span>
                  <span className="font-medium text-emerald-600">✅ {stat.pass}</span>
                  {stat.fail > 0 && (
                    <span className="font-medium text-rose-600">❌ {stat.fail}</span>
                  )}
                  {stat.block > 0 && (
                    <span className="font-medium text-amber-600">⏸ {stat.block}</span>
                  )}
                </span>
              </button>

              {open && (
                <div>
                  {g.requirements.map((r) => {
                    const reqKey = `${g.system}::${r.reqCode}`;
                    const reqOpen = openReqs[reqKey] ?? false;
                    const visibleCases = r.cases.filter(matchCase);
                    return (
                      <div key={reqKey} className="border-b border-slate-50 last:border-b-0">
                        <button
                          onClick={() =>
                            setOpenReqs((p) => ({...p, [reqKey]: !reqOpen}))
                          }
                          className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13px] hover:bg-slate-50/60"
                        >
                          <ChevronRight
                            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${reqOpen ? "rotate-90" : ""}`}
                          />
                          <span className="w-28 shrink-0 text-[11px] text-slate-400">
                            {r.reqCode}
                          </span>
                          <span className="flex-1 font-medium text-slate-700">
                            {r.reqTitle}
                          </span>
                          <span className="shrink-0 text-[11px] text-slate-400">
                            {r.cases.length} 用例
                          </span>
                        </button>
                        {reqOpen && (
                          <div className="bg-slate-50/40">
                            {visibleCases.length === 0 ? (
                              <div className="px-14 py-2.5 text-[12px] text-slate-400">
                                无匹配用例
                              </div>
                            ) : (
                              visibleCases.map((c) => (
                                <CaseRow key={c.id} c={c} />
                              ))
                            )}
                            {r.moreCount && r.moreCount > 0 && (
                              <div className="px-14 py-2 text-[11px] text-slate-400">
                                ... 还有 {r.moreCount} 个用例（演示省略）
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 text-center text-[12px] text-slate-400">
        共 {totals.sys} 个系统 · {totals.req} 条需求 · {totals.cases} 个用例
      </div>
    </div>
  );
}

function CaseRow({c}: {c: DemoTestCase}) {
  const statusMeta = TEST_CASE_STATUS_META[c.status as TestCaseStatus];
  return (
    <div className="flex items-center gap-2 border-t border-slate-100/70 px-4 py-2 pl-14 text-[12px]">
      <span className="w-24 shrink-0 text-slate-400">{c.id}</span>
      <span className="flex-1 text-slate-600">{c.name}</span>
      <span className={`w-14 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] ${TEST_TYPE_CLS[c.type]}`}>
        {c.type}
      </span>
      <span className={`w-10 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] ${PRIORITY_CLS[c.priority]}`}>
        {c.priority}
      </span>
      <span className={`w-14 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-medium ${statusMeta.cls}`}>
        {statusMeta.label}
      </span>
      <span className="w-14 shrink-0 text-[11px] text-slate-400">{c.executor}</span>
      <span className="w-14 shrink-0 text-right text-[11px] text-slate-400">{c.date}</span>
    </div>
  );
}

function AutoTab({onRun}: {onRun: () => void}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-slate-700">
          自动化测试执行记录 <DemoBadge />
        </h3>
        <Button size="sm" onClick={onRun}>
          <Play className="mr-1.5 h-3.5 w-3.5" />
          执行全量自动化
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
              <th className="px-4 py-2.5">执行批次</th>
              <th className="px-4 py-2.5">项目</th>
              <th className="px-4 py-2.5">用例数</th>
              <th className="px-4 py-2.5">通过</th>
              <th className="px-4 py-2.5">失败</th>
              <th className="px-4 py-2.5">耗时</th>
              <th className="px-4 py-2.5">覆盖率</th>
              <th className="px-4 py-2.5">执行时间</th>
            </tr>
          </thead>
          <tbody>
            {DEMO_AUTOMATION_BATCHES.map((b) => (
              <tr key={b.batch} className="border-t border-slate-50 hover:bg-slate-50/60">
                <td className="px-4 py-3 font-medium text-slate-700">{b.batch}</td>
                <td className="px-4 py-3 text-slate-600">{b.project}</td>
                <td className="px-4 py-3 text-slate-500">{b.total}</td>
                <td className="px-4 py-3 font-semibold text-emerald-600">{b.passed}</td>
                <td className="px-4 py-3 font-semibold text-rose-600">{b.failed}</td>
                <td className="px-4 py-3 text-slate-500">{b.cost}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-cyan-500"
                        style={{width: `${b.coverage}%`}}
                      />
                    </div>
                    <span className="text-[11px] text-slate-500">{b.coverage}%</span>
                  </div>
                </td>
                <td className="px-4 py-3 text-slate-400">{b.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BugsTab() {
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");

  const filtered = DEMO_BUGS.filter((b) => {
    if (search && !b.title.toLowerCase().includes(search.toLowerCase()))
      return false;
    if (severity && b.severity !== severity) return false;
    if (status && b.status !== status) return false;
    return true;
  });

  return (
    <div>
      <FilterBar className="mb-4">
        <SearchInput value={search} onChange={setSearch} placeholder="搜索缺陷..." />
        <FilterSelect value={severity} onChange={setSeverity} aria-label="按严重等级筛选">
          <option value="">全部严重等级</option>
          <option value="致命">致命</option>
          <option value="严重">严重</option>
          <option value="一般">一般</option>
          <option value="建议">建议</option>
        </FilterSelect>
        <FilterSelect value={status} onChange={setStatus} aria-label="按状态筛选">
          <option value="">全部状态</option>
          <option value="待修复">待修复</option>
          <option value="修复中">修复中</option>
          <option value="待验证">待验证</option>
          <option value="已关闭">已关闭</option>
        </FilterSelect>
        <DemoBadge className="ml-auto" />
      </FilterBar>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="bg-slate-50 text-left text-[12px] text-slate-500">
                <th className="px-4 py-2.5">编号</th>
                <th className="px-4 py-2.5">缺陷标题</th>
                <th className="px-4 py-2.5">严重等级</th>
                <th className="px-4 py-2.5">关联用例</th>
                <th className="px-4 py-2.5">所属项目</th>
                <th className="px-4 py-2.5">责任人</th>
                <th className="px-4 py-2.5">状态</th>
                <th className="px-4 py-2.5">发现时间</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((b) => (
                <tr key={b.id} className="border-t border-slate-50 hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-medium text-slate-700">{b.id}</td>
                  <td className="px-4 py-3 text-blue-600">{b.title}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${BUG_SEVERITY_CLS[b.severity]}`}>
                      {b.severity}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{b.relatedCase}</td>
                  <td className="px-4 py-3 text-slate-500">{b.project}</td>
                  <td className="px-4 py-3 text-slate-600">{b.owner}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${BUG_STATUS_CLS[b.status]}`}>
                      {b.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-400">{b.foundAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ReportsTab() {
  const r = DEMO_TEST_REPORT;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-slate-700">
          最新测试报告 — {r.title} <DemoBadge />
        </h3>
        <div className="flex gap-2">
          <Button size="sm" variant="outline">
            导出 PDF
          </Button>
          <Button size="sm" variant="outline">
            分享
          </Button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg bg-emerald-50 py-5 text-center">
          <div className="text-2xl font-bold text-emerald-600">{r.passRate}</div>
          <div className="mt-1 text-[13px] text-slate-500">用例通过率</div>
        </div>
        <div className="rounded-lg bg-amber-50 py-5 text-center">
          <div className="text-2xl font-bold text-amber-600">{r.openCritical}</div>
          <div className="mt-1 text-[13px] text-slate-500">未解决致命/严重缺陷</div>
        </div>
        <div className="rounded-lg bg-blue-50 py-5 text-center">
          <div className="text-2xl font-bold text-blue-600">{r.automationCoverage}</div>
          <div className="mt-1 text-[13px] text-slate-500">自动化覆盖率</div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-[13px] leading-relaxed text-slate-600">
        <p className="mb-2">
          <strong className="text-slate-700">测试结论：</strong>
          {r.conclusion}
        </p>
        <p className="mb-1">
          <strong className="text-slate-700">测试范围：</strong>
          {r.scope}
        </p>
        <p className="mb-1">
          <strong className="text-slate-700">测试环境：</strong>
          {r.env}
        </p>
        <p>
          <strong className="text-slate-700">测试周期：</strong>
          {r.period}
        </p>
      </div>
    </div>
  );
}
