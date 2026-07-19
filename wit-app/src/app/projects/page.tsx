"use client";

import {useState, useEffect, useCallback, useMemo} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {
  FolderOpen,
  Plus,
  MoreVertical,
  Pencil,
  Trash2,
  X,
  ArrowRight,
  FileText,
  ListChecks,
  GitBranch,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {PageHeader} from "@/components/ui/page-header";
import {StatCard} from "@/components/ui/stat-card";
import {FilterBar, SearchInput, FilterSelect} from "@/components/ui/filter-bar";

interface Project {
  id: string;
  name: string;
  description: string | null;
  techStack: string[];
  fileTree: string | null;
  createdAt: string;
  repoUrl?: string | null;
}

interface ProjectStat {
  requirementCount: number;
  total: number;
  completionRate: number;
}

const AVATAR_COLORS = [
  "bg-blue-500",
  "bg-violet-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-cyan-500",
  "bg-rose-500",
];

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [stats, setStats] = useState<Record<string, ProjectStat>>({});
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formTech, setFormTech] = useState("");
  const [formTree, setFormTree] = useState("");
  const [saving, setSaving] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const [search, setSearch] = useState("");
  const [techFilter, setTechFilter] = useState("");
  const [repoFilter, setRepoFilter] = useState("");

  const loadProjects = useCallback(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((data: Project[]) => {
        setProjects(Array.isArray(data) ? data : []);
        // 拉取每个项目的统计（真实数据），用于卡片与顶部汇总
        (Array.isArray(data) ? data : []).forEach((p) => {
          fetch(`/api/projects/${p.id}/stats`)
            .then((r) => (r.ok ? r.json() : null))
            .then((s: ProjectStat | null) => {
              if (s)
                setStats((prev) => ({
                  ...prev,
                  [p.id]: {
                    requirementCount: s.requirementCount,
                    total: s.total,
                    completionRate: s.completionRate,
                  },
                }))
            })
            .catch(() => {});
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const techOptions = useMemo(() => {
    const set = new Set<string>();
    projects.forEach((p) => p.techStack?.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [projects]);

  const filtered = useMemo(
    () =>
      projects.filter((p) => {
        if (
          search &&
          !p.name.toLowerCase().includes(search.toLowerCase()) &&
          !(p.description ?? "").toLowerCase().includes(search.toLowerCase())
        )
          return false;
        if (techFilter && !(p.techStack ?? []).includes(techFilter))
          return false;
        if (repoFilter === "with" && !p.repoUrl) return false;
        if (repoFilter === "without" && p.repoUrl) return false;
        return true;
      }),
    [projects, search, techFilter, repoFilter],
  );

  const summary = useMemo(() => {
    const list = Object.values(stats);
    const reqTotal = list.reduce((s, v) => s + v.requirementCount, 0);
    const taskTotal = list.reduce((s, v) => s + v.total, 0);
    const avgRate =
      list.length === 0
        ? 0
        : Math.round(
            list.reduce((s, v) => s + v.completionRate, 0) / list.length,
          );
    return {reqTotal, taskTotal, avgRate};
  }, [stats]);

  function resetForm() {
    setFormName("");
    setFormDesc("");
    setFormTech("");
    setFormTree("");
    setEditingId(null);
    setShowForm(false);
  }

  function buildPayload() {
    return {
      name: formName.trim(),
      description: formDesc.trim() || null,
      techStack: formTech
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      fileTree: formTree.trim() || null,
    };
  }

  async function handleSave(analyze = false) {
    if (!formName.trim() || saving) return;
    setSaving(true);
    try {
      const payload = buildPayload();
      if (editingId) {
        await fetch(`/api/projects/${editingId}`, {
          method: "PATCH",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(payload),
        });
        resetForm();
        loadProjects();
      } else {
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(payload),
        });
        const created = res.ok ? await res.json() : null;
        resetForm();
        loadProjects();
        // 创建并分析语义：跳转到项目详情的「项目基因」，在那里触发仓库语义分析
        if (analyze && created?.id) {
          router.push(`/projects/${created.id}?tab=gene`);
        }
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/projects/${id}`, {method: "DELETE"});
    setMenuId(null);
    setConfirmDelete(null);
    loadProjects();
  }

  function startEdit(p: Project) {
    setEditingId(p.id);
    setFormName(p.name);
    setFormDesc(p.description || "");
    setFormTech(p.techStack?.join(", ") || "");
    setFormTree(p.fileTree || "");
    setShowForm(true);
    setMenuId(null);
  }

  return (
    <div>
      <PageHeader
        title="项目管理"
        subtitle="管理所有业务系统项目及代码仓库，为 AI 分析提供项目基因上下文"
        actions={
          <Button onClick={() => setShowForm(true)}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            新建项目
          </Button>
        }
      />

      {/* Summary stats */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="项目总数" value={projects.length} icon={FolderOpen} tone="blue" />
        <StatCard label="需求总数" value={summary.reqTotal} icon={FileText} tone="violet" />
        <StatCard label="任务总数" value={summary.taskTotal} icon={ListChecks} tone="amber" />
        <StatCard
          label="平均完成率"
          value={`${summary.avgRate}%`}
          icon={GitBranch}
          tone="emerald"
        />
      </div>

      {/* Filters */}
      <FilterBar className="mb-4">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="搜索项目名称/描述..."
        />
        <FilterSelect value={techFilter} onChange={setTechFilter} aria-label="按技术栈筛选">
          <option value="">全部技术栈</option>
          {techOptions.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={repoFilter} onChange={setRepoFilter} aria-label="按仓库状态筛选">
          <option value="">全部仓库状态</option>
          <option value="with">已配置仓库</option>
          <option value="without">未配置仓库</option>
        </FilterSelect>
      </FilterBar>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
          <FolderOpen className="mx-auto mb-3 h-10 w-10 text-slate-200" />
          <p className="text-sm text-slate-400">
            {projects.length === 0 ? "暂无项目，点击右上角创建" : "无匹配项目"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p, i) => {
            const st = stats[p.id];
            return (
              <div
                key={p.id}
                className="group relative overflow-hidden rounded-xl border border-slate-200 bg-white p-4 transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <span className="absolute inset-x-0 top-0 h-1 bg-blue-500" />
                <div className="mb-2 flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl text-lg font-bold text-white ${AVATAR_COLORS[i % AVATAR_COLORS.length]}`}
                    >
                      {p.name.charAt(0)}
                    </div>
                    <div>
                      <div className="text-[14px] font-semibold text-slate-800">
                        {p.name}
                      </div>
                      {p.repoUrl ? (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-600">
                          <GitBranch className="h-3 w-3" />
                          已配置仓库
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          未配置仓库
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    aria-label="更多操作"
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                    onClick={() => setMenuId(menuId === p.id ? null : p.id)}
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                  {menuId === p.id && (
                    <div className="absolute right-4 top-12 z-10 w-32 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                      <button
                        className="flex w-full items-center gap-2 px-3 py-2 text-xs hover:bg-slate-50"
                        onClick={() => startEdit(p)}
                      >
                        <Pencil className="h-3 w-3" />
                        编辑
                      </button>
                      <button
                        className="flex w-full items-center gap-2 px-3 py-2 text-xs text-red-500 hover:bg-red-50"
                        onClick={() => {
                          setConfirmDelete({id: p.id, name: p.name});
                          setMenuId(null);
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                        删除
                      </button>
                    </div>
                  )}
                </div>

                {p.description && (
                  <p className="mb-2 line-clamp-2 text-xs text-slate-500">
                    {p.description}
                  </p>
                )}

                {p.techStack && p.techStack.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    {p.techStack.slice(0, 4).map((t, ti) => (
                      <span
                        key={ti}
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                      >
                        {t}
                      </span>
                    ))}
                    {p.techStack.length > 4 && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-400">
                        +{p.techStack.length - 4}
                      </span>
                    )}
                  </div>
                )}

                {/* Project stats footer (real data) */}
                <div className="flex items-center gap-6 border-t border-slate-100 pt-3">
                  <ProjectMiniStat label="需求" value={st?.requirementCount} />
                  <ProjectMiniStat label="任务" value={st?.total} />
                  <ProjectMiniStat
                    label="完成率"
                    value={st ? `${st.completionRate}%` : undefined}
                  />
                </div>

                <div className="mt-3 border-t border-slate-100 pt-3">
                  <Link
                    href={`/projects/${p.id}`}
                    className="flex items-center gap-1 text-[12px] font-medium text-blue-600 hover:text-blue-700"
                  >
                    查看详情 / 项目基因
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create/Edit Dialog */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingId ? "编辑项目" : "新建项目"}
              </h3>
              <button
                className="rounded-md p-1 text-slate-400 hover:text-slate-600"
                onClick={resetForm}
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4">
              <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                项目名称 <span className="text-red-500">*</span>
              </label>
              <input
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
                placeholder="如：综合业务管理系统"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>

            <div className="mb-4">
              <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                项目描述
              </label>
              <input
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
                placeholder="一句话描述项目"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
              />
            </div>

            <div className="mb-4">
              <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                技术栈
              </label>
              <input
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600"
                placeholder="用逗号分隔，如：React, Next.js, Tailwind CSS"
                value={formTech}
                onChange={(e) => setFormTech(e.target.value)}
              />
              <p className="mt-1 text-xs text-slate-400">
                AI 分析时会参考技术栈约束
              </p>
            </div>

            <div className="mb-5">
              <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
                项目目录结构
              </label>
              <textarea
                className="min-h-20 w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-xs leading-relaxed outline-none focus:border-blue-600"
                placeholder="粘贴项目的目录结构树..."
                value={formTree}
                onChange={(e) => setFormTree(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={resetForm}>
                取消
              </Button>
              {!editingId && (
                <Button
                  variant="outline"
                  onClick={() => handleSave(true)}
                  disabled={!formName.trim() || saving}
                >
                  创建并分析语义
                </Button>
              )}
              <Button
                onClick={() => handleSave(false)}
                disabled={!formName.trim() || saving}
              >
                {editingId ? "保存修改" : "创建项目"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="mb-2 text-base font-semibold">确认删除</h3>
            <p className="mb-5 text-[13px] text-slate-500">
              确定要删除项目「
              <span className="font-medium text-slate-700">
                {confirmDelete.name}
              </span>
              」吗？附属的需求将同时被删除，此操作不可恢复。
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

function ProjectMiniStat({
  label,
  value,
}: {
  label: string;
  value: number | string | undefined;
}) {
  return (
    <div className="text-center">
      <div className="text-[16px] font-bold text-slate-700">
        {value ?? "—"}
      </div>
      <div className="text-[11px] text-slate-400">{label}</div>
    </div>
  );
}
