"use client";

import {useState, useEffect} from "react";
import {useRouter} from "next/navigation";
import {Upload, X, Search} from "lucide-react";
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
  const [files, setFiles] = useState<File[]>([]);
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

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const newFiles = Array.from(e.target.files || []);
    setFiles((prev) => [...prev, ...newFiles]);
    e.target.value = "";
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (!selectedProject || !title.trim()) return;
    setSubmitting(true);

    try {
      // Create requirement
      const res = await fetch("/api/requirements", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          projectId: selectedProject.id,
          title: title.trim(),
          rawText: rawText.trim() || null,
        }),
      });
      const requirement = await res.json();

      // TODO: Upload files to Supabase Storage and create attachment records

      // Navigate to chat page
      router.push(`/requirements/${requirement.id}/chat`);
    } catch {
      // Handle error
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
              <Search className="h-4 w-4 flex-shrink-0 text-slate-400" />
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
                      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[13px] font-semibold text-blue-600">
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
            className="min-h-[100px] w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] leading-relaxed outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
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
              支持 PNG、JPG、PDF、Figma 截图
            </span>
            <input
              type="file"
              className="hidden"
              multiple
              accept="image/*,.pdf"
              onChange={handleFileUpload}
            />
          </label>

          {/* Uploaded files */}
          {files.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2.5">
              {files.map((file, i) => (
                <div
                  key={i}
                  className="relative h-20 w-20 overflow-hidden rounded-lg border border-slate-200"
                >
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-50 text-[11px] text-slate-500">
                    {file.name.split(".").pop()?.toUpperCase()}
                  </div>
                  <div className="absolute bottom-0 left-0 right-0 truncate bg-black/60 px-1.5 py-0.5 text-center text-[10px] text-white">
                    {file.name}
                  </div>
                  <button
                    className="absolute right-1 top-1 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-black/50 text-white"
                    onClick={() => removeFile(i)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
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
