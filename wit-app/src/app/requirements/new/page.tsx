"use client";

import {useState, useEffect} from "react";
import {useRouter} from "next/navigation";
import {Upload, X, Search, FileText} from "lucide-react";
import {Button} from "@/components/ui/button";

interface ProjectOption {
  id: string;
  name: string;
  description: string | null;
}

export default function NewRequirementPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectOption | null>(
    null,
  );
  const [projectSearch, setProjectSearch] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [title, setTitle] = useState("");
  const [rawText, setRawText] = useState("");
  /** 待上传的本地文件列表（提交时才上传） */
  const [localFiles, setLocalFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Load projects
  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then(setProjects)
      .catch(() => {});
  }, []);

  const filteredProjects = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(projectSearch.toLowerCase()) ||
      p.description?.toLowerCase().includes(projectSearch.toLowerCase()),
  );

  /** 选文件后仅存到本地状态，不立即上传 */
  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const newFiles = Array.from(e.target.files || []);
    e.target.value = "";
    if (newFiles.length === 0) return;
    setLocalFiles((prev) => [...prev, ...newFiles]);
  }

  function removeFile(index: number) {
    setLocalFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (!selectedProject || !title.trim()) return;
    setSubmitting(true);

    try {
      // 1. 创建需求
      const res = await fetch("/api/requirements", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          projectId: selectedProject.id,
          title: title.trim(),
          rawText: rawText.trim() || null,
        }),
      });
      if (!res.ok) throw new Error("创建需求失败");
      const requirement = await res.json();
      const requirementId: string = requirement.id;

      // 2. 并行上传所有本地文件（视觉分析在服务端完成）
      if (localFiles.length > 0) {
        await Promise.all(
          localFiles.map((file) => {
            const fd = new FormData();
            fd.append("file", file);
            fd.append("requirementId", requirementId);
            return fetch("/api/attachments/upload", {method: "POST", body: fd});
          }),
        );
      }

      router.push(`/requirements/${requirementId}/chat`);
    } catch {
      // ignore — submitting state resets
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold">新建需求</h1>
        <p className="mt-1 text-sm text-slate-500">
          录入原始需求素材，关联项目，启动 AI 分析
        </p>
      </div>

      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-6">
        {/* Project selector */}
        <div className="mb-5">
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            关联项目 <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <div className="flex items-center rounded-lg border border-slate-200 bg-white px-3 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                className="flex-1 border-none bg-transparent px-2 py-2.5 text-[13px] outline-none placeholder:text-slate-400"
                placeholder="搜索或选择项目..."
                value={selectedProject ? selectedProject.name : projectSearch}
                onChange={(e) => {
                  setProjectSearch(e.target.value);
                  setSelectedProject(null);
                  setShowDropdown(true);
                }}
                onFocus={() => setShowDropdown(true)}
              />
              {selectedProject && (
                <button
                  className="flex h-4.5 w-4.5 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  onClick={() => {
                    setSelectedProject(null);
                    setProjectSearch("");
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {showDropdown && !selectedProject && (
              <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                {filteredProjects.length === 0 ? (
                  <div className="px-5 py-5 text-center text-[13px] text-slate-400">
                    无匹配项目
                  </div>
                ) : (
                  filteredProjects.map((p) => (
                    <div
                      key={p.id}
                      className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50"
                      onClick={() => {
                        setSelectedProject(p);
                        setShowDropdown(false);
                        setProjectSearch("");
                      }}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[13px] font-semibold text-blue-600">
                        {p.name.charAt(0)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium">{p.name}</div>
                        {p.description && (
                          <div className="truncate text-[11px] text-slate-400">
                            {p.description}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            项目基因（技术栈、目录结构）将用于 AI 分析
          </p>
        </div>

        {/* Title */}
        <div className="mb-5">
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            需求标题 <span className="text-red-500">*</span>
          </label>
          <input
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            placeholder="如：用户登录页重构"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        {/* Raw text */}
        <div className="mb-5">
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            需求描述
          </label>
          <textarea
            className="min-h-25 w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] leading-relaxed outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            placeholder="用自然语言描述你的需求，可以很口语化..."
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />
          <p className="mt-1 text-xs text-slate-400">
            支持口语化描述、会议记录、PRD 片段等
          </p>
        </div>

        {/* File upload */}
        <div className="mb-5">
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            附件上传
          </label>
          <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-6 text-center transition-colors hover:border-blue-600 hover:bg-slate-50">
            <Upload className="mb-2 h-6 w-6 text-slate-400" />
            <span className="text-[13px] text-slate-500">
              拖拽文件到这里，或{" "}
              <strong className="text-blue-600">点击上传</strong>
            </span>
            <span className="mt-1 text-xs text-slate-400">
              图片（JPG/PNG）、PDF、Word（.docx）、Excel（.xlsx/.xls）、HTML、Markdown（.md）
            </span>
            <input
              type="file"
              className="hidden"
              multiple
              accept="image/*,.pdf,.doc,.docx,.xlsx,.xls,.html,.htm,.md,.markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/html,text/markdown"
              onChange={handleFileSelect}
            />
          </label>

          {/* Local file list — shown before submit */}
          {localFiles.length > 0 && (
            <div className="mt-3 flex flex-col gap-2">
              {localFiles.map((file, i) => {
                const isImage = file.type.startsWith("image/");
                const ext = file.name.split(".").pop()?.toUpperCase() ?? "FILE";
                return (
                  <div
                    key={i}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
                  >
                    {/* File type icon */}
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-blue-50 to-indigo-50 text-[10px] font-bold text-blue-400">
                      {isImage ? (
                        <Upload className="h-4 w-4" />
                      ) : (
                        <FileText className="h-4 w-4" />
                      )}
                    </div>
                    {/* File name + size */}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-slate-700">
                        {file.name}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {ext} · {(file.size / 1024).toFixed(0)} KB
                        {(isImage || ["pdf", "docx", "doc", "xlsx", "xls", "html", "htm", "md", "markdown"].includes(ext.toLowerCase())) && (
                          <span className="ml-2 text-blue-500">
                            · 提交后 AI 自动解析
                          </span>
                        )}
                      </div>
                    </div>
                    {/* Remove button */}
                    <button
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                      onClick={() => removeFile(i)}
                      title="移除文件"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">
          <Button variant="outline" onClick={() => router.back()}>
            取消
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={!selectedProject || !title.trim() || submitting}
          >
            {submitting ? "创建中..." : "创建并开始 AI 分析"}
          </Button>
        </div>
      </div>
    </div>
  );
}
