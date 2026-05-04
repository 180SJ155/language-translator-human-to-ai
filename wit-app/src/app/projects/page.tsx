"use client";

import {useState, useEffect, useCallback} from "react";
import Link from "next/link";
import {
  FolderOpen,
  Plus,
  MoreVertical,
  Pencil,
  Trash2,
  X,
  ArrowRight,
} from "lucide-react";
import {Button} from "@/components/ui/button";

interface Project {
  id: string;
  name: string;
  description: string | null;
  techStack: string[];
  fileTree: string | null;
  createdAt: string;
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formTech, setFormTech] = useState("");
  const [formTree, setFormTree] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const loadProjects = useCallback(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then(setProjects)
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  function resetForm() {
    setFormName("");
    setFormDesc("");
    setFormTech("");
    setFormTree("");
    setEditingId(null);
    setShowForm(false);
  }

  async function handleSave() {
    if (!formName.trim()) return;

    const payload = {
      name: formName.trim(),
      description: formDesc.trim() || null,
      techStack: formTech
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      fileTree: formTree.trim() || null,
    };

    if (editingId) {
      await fetch(`/api/projects/${editingId}`, {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload),
      });
    } else {
      await fetch("/api/projects", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(payload),
      });
    }

    resetForm();
    loadProjects();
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
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">全部项目</h1>
          <p className="mt-1 text-sm text-slate-500">
            管理项目基因（技术栈、目录结构），为 AI 分析提供上下文
          </p>
        </div>
        <Button onClick={() => setShowForm(true)}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          新建项目
        </Button>
      </div>

      {/* Project Grid */}
      {projects.length === 0 && !showForm ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
          <FolderOpen className="mx-auto mb-3 h-10 w-10 text-slate-200" />
          <p className="text-sm text-slate-400">暂无项目，点击右上角创建</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <div
              key={p.id}
              className="relative rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="mb-2 flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-sm font-bold text-blue-600">
                    {p.name.charAt(0)}
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold">{p.name}</div>
                    {p.description && (
                      <div className="mt-0.5 text-xs text-slate-400">
                        {p.description}
                      </div>
                    )}
                  </div>
                </div>
                <button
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
              {p.techStack && p.techStack.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.techStack.map((t, i) => (
                    <span
                      key={i}
                      className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-3 text-[11px] text-slate-400">
                {new Date(p.createdAt).toLocaleDateString("zh-CN")}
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
          ))}
        </div>
      )}

      {/* Create/Edit Dialog */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                {editingId ? "编辑项目" : "新建项目"}
              </h3>
              <button
                className="rounded-md p-1 text-slate-400 hover:text-slate-600"
                onClick={resetForm}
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
                placeholder="如：电商平台 v2.0"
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
              <Button onClick={handleSave} disabled={!formName.trim()}>
                {editingId ? "保存修改" : "创建项目"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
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
