"use client";

import {useState, useEffect} from "react";
import Link from "next/link";
import {
  FolderOpen,
  FileText,
  ListChecks,
  CheckCircle,
  ArrowRight,
  MessageSquare,
  Code2,
  Gauge,
  TrendingUp,
} from "lucide-react";

const iconMap = [
  {Icon: FolderOpen, color: "bg-blue-50 text-blue-600"},
  {Icon: FileText, color: "bg-green-50 text-emerald-600"},
  {Icon: ListChecks, color: "bg-amber-50 text-amber-600"},
  {Icon: CheckCircle, color: "bg-purple-50 text-purple-600"},
];

interface Stats {
  projects: number;
  pendingRequirements: number;
  inProgressTasks: number;
  compiledOutputs: number;
}

interface KpiData {
  date: string;
  today: {
    chatMessageTotal?: number;
    prototypeTotal?: number;
    analysisTotal?: number;
    toolCallTotal?: number;
    tokensInTotal?: number;
    tokensOutTotal?: number;
    activeSessionCount?: number;
    successCount?: number;
    failureCount?: number;
    ter?: number | null;
    acr?: number | null;
    aoq?: number | null;
  } | null;
}

interface Requirement {
  id: string;
  title: string;
  status: string;
  createdAt: string;
}

const statusLabel: Record<string, string> = {
  draft: "草稿",
  analyzing: "分析中",
  analyzed: "已分析",
  confirmed: "已确认",
  compiled: "已编译",
};

export default function HomePage() {
  const [stats, setStats] = useState<Stats>({
    projects: 0,
    pendingRequirements: 0,
    inProgressTasks: 0,
    compiledOutputs: 0,
  });
  const [recentReqs, setRecentReqs] = useState<Requirement[]>([]);
  const [kpi, setKpi] = useState<KpiData | null>(null);

  useEffect(() => {
    // load stats in parallel
    Promise.all([
      fetch("/api/projects").then((r) => r.json()),
      fetch("/api/requirements").then((r) => r.json()),
      fetch("/api/tasks").then((r) => r.json()),
      fetch("/api/kpis").then((r) => r.json()),
    ])
      .then(([projects, requirements, tasks, kpiData]) => {
        setStats({
          projects: Array.isArray(projects) ? projects.length : 0,
          pendingRequirements: Array.isArray(requirements)
            ? requirements.filter(
                (r: Requirement) =>
                  r.status === "draft" || r.status === "analyzing",
              ).length
            : 0,
          inProgressTasks: Array.isArray(tasks)
            ? tasks.filter((t: {status: string}) => t.status === "in_progress")
                .length
            : 0,
          compiledOutputs: Array.isArray(requirements)
            ? requirements.filter((r: Requirement) => r.status === "compiled")
                .length
            : 0,
        });
        if (Array.isArray(requirements)) {
          setRecentReqs(requirements.slice(0, 5));
        }
        if (kpiData && typeof kpiData === "object" && "date" in kpiData) {
          setKpi(kpiData as KpiData);
        }
      })
      .catch(() => {});
  }, []);

  const statCards = [
    {label: "项目总数", value: stats.projects},
    {label: "待处理需求", value: stats.pendingRequirements},
    {label: "进行中任务", value: stats.inProgressTasks},
    {label: "已完成编译", value: stats.compiledOutputs},
  ];

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold">首页概览</h1>
        <p className="mt-1 text-sm text-slate-500">
          WIT 翻译器 — 人机语言翻译，让 AI 真正理解你的需求
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3">
        {statCards.map((stat, i) => {
          const {Icon, color} = iconMap[i];
          return (
            <div
              key={stat.label}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div
                className={`mb-2.5 flex h-9 w-9 items-center justify-center rounded-lg ${color}`}
              >
                <Icon className="h-4.5 w-4.5" />
              </div>
              <div className="text-2xl font-bold text-slate-900">
                {stat.value}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">{stat.label}</div>
            </div>
          );
        })}
      </div>

      {/* AI KPI today */}
      <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-blue-600" />
            <span className="text-[13px] font-semibold text-slate-700">
              今日 AI 产出度量
            </span>
            {kpi?.date && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                {kpi.date}
              </span>
            )}
          </div>
          <Link
            href="/prototypes"
            className="flex items-center gap-0.5 text-[12px] text-blue-600 hover:underline"
          >
            查看全部产出
            <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="grid grid-cols-4 gap-3">
          {[
            {
              label: "对话消息数",
              value: kpi?.today?.chatMessageTotal ?? 0,
              icon: MessageSquare,
              color: "bg-blue-50 text-blue-600",
            },
            {
              label: "生成原型数",
              value: kpi?.today?.prototypeTotal ?? 0,
              icon: Code2,
              color: "bg-green-50 text-emerald-600",
            },
            {
              label: "Token 效率 (TER)",
              value:
                kpi?.today?.ter != null
                  ? kpi.today.ter.toFixed(2)
                  : "—",
              hint: "出 / 入",
              icon: TrendingUp,
              color: "bg-amber-50 text-amber-600",
            },
            {
              label: "AI 输出质量 (AOQ)",
              value:
                kpi?.today?.aoq != null
                  ? `${(kpi.today.aoq * 100).toFixed(0)}%`
                  : "—",
              hint: "成功率",
              icon: CheckCircle,
              color: "bg-purple-50 text-purple-600",
            },
          ].map((k) => {
            const Icon = k.icon;
            return (
              <div
                key={k.label}
                className="flex items-center gap-3 rounded-lg border border-slate-100 bg-slate-50/40 p-3"
              >
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-md ${k.color}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-lg font-bold text-slate-900">
                    {k.value}
                  </div>
                  <div className="truncate text-[11px] text-slate-500">
                    {k.label}
                    {"hint" in k && k.hint ? ` · ${k.hint}` : ""}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Panels */}
      <div className="mt-4 grid grid-cols-2 gap-4">
        {/* Recent Requirements */}
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-[13px] font-semibold text-slate-700">
              最近需求
            </span>
            <Link
              href="/requirements"
              className="flex items-center gap-0.5 text-[12px] text-blue-600 hover:underline"
            >
              查看全部
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="p-4">
            {recentReqs.length === 0 ? (
              <p className="text-[13px] text-slate-400">暂无需求</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {recentReqs.map((req) => (
                  <Link
                    key={req.id}
                    href={`/requirements/${req.id}/chat`}
                    className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-50"
                  >
                    <span className="text-[13px] text-slate-700">
                      {req.title}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                      {statusLabel[req.status] || req.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Actions */}
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-[13px] font-semibold text-slate-700">
              快捷操作
            </span>
          </div>
          <div className="flex flex-col gap-2 p-4">
            <Link
              href="/requirements/new"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 text-blue-500" />
              新建需求
            </Link>
            <Link
              href="/projects"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <FolderOpen className="h-4 w-4 text-emerald-500" />
              管理项目
            </Link>
            <Link
              href="/tasks"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <ListChecks className="h-4 w-4 text-amber-500" />
              查看任务看板
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
