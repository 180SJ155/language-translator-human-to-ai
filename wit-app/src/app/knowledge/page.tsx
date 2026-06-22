"use client";

import {useState, useEffect, useCallback, useRef} from "react";
import {
  Search,
  Plus,
  Trash2,
  Upload,
  FileText,
  Code2,
  BookOpen,
  Lightbulb,
  FileCode,
  Image,
  PenLine,
  RefreshCw,
  ChevronDown,
  ExternalLink,
  X,
} from "lucide-react";
import {Button} from "@/components/ui/button";

interface KnowledgeEntry {
  id: string;
  title: string;
  content: string;
  sourceType: string;
  sourceRef: string | null;
  embeddingStatus: string;
  createdAt: string;
  updatedAt: string;
}

interface Project {
  id: string;
  name: string;
}

const SOURCE_TYPE_CONFIG: Record<
  string,
  {label: string; icon: typeof FileText; className: string}
> = {
  code_pattern: {
    label: "代码模式",
    icon: Code2,
    className: "bg-violet-50 text-violet-700",
  },
  business_rule: {
    label: "业务规则",
    icon: BookOpen,
    className: "bg-emerald-50 text-emerald-700",
  },
  api_doc: {
    label: "API 文档",
    icon: FileCode,
    className: "bg-blue-50 text-blue-700",
  },
  decision: {
    label: "架构决策",
    icon: Lightbulb,
    className: "bg-amber-50 text-amber-700",
  },
  requirement_doc: {
    label: "需求文档",
    icon: FileText,
    className: "bg-rose-50 text-rose-700",
  },
  prototype: {
    label: "原型设计",
    icon: Image,
    className: "bg-pink-50 text-pink-700",
  },
  design_spec: {
    label: "设计规范",
    icon: PenLine,
    className: "bg-cyan-50 text-cyan-700",
  },
  manual: {
    label: "手册/其他",
    icon: FileText,
    className: "bg-slate-100 text-slate-600",
  },
};

const EMBEDDING_STATUS_CONFIG: Record<string, {label: string; className: string}> = {
  pending: {label: "索引中", className: "bg-amber-50 text-amber-600"},
  done: {label: "已索引", className: "bg-emerald-50 text-emerald-600"},
  error: {label: "索引失败", className: "bg-red-50 text-red-600"},
};

export default function KnowledgePage() {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [filterSourceType, setFilterSourceType] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  // Dialog states
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showUploadDialog, setShowUploadDialog] = useState(false);
  const [showDetailDialog, setShowDetailDialog] = useState<KnowledgeEntry | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<KnowledgeEntry | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then(setProjects);
  }, []);

  const loadEntries = useCallback(async () => {
    if (!selectedProjectId) {
      setEntries([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({projectId: selectedProjectId});
      if (filterSourceType) params.set("sourceType", filterSourceType);
      if (search) params.set("q", search);
      const res = await fetch(`/api/knowledge?${params}`);
      const data = await res.json();
      setEntries(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId, filterSourceType, search]);

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  async function handleDelete(entry: KnowledgeEntry) {
    setDeletingId(entry.id);
    await fetch(`/api/knowledge/${entry.id}`, {method: "DELETE"});
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    setDeletingId(null);
    setConfirmDelete(null);
  }

  return (
    <div className="flex flex-col h-[calc(100vh-90px)] overflow-hidden">
      <div className="mb-6 shrink-0">
        <h1 className="text-xl font-bold">知识库管理</h1>
        <p className="mt-1 text-sm text-slate-500">
          管理项目知识，包括代码模式、业务规则、需求文档、原型、设计规范等
        </p>
      </div>

      <div className="flex flex-col flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <select
            className="min-w-45 rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] font-medium outline-none focus:border-blue-600"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
          >
            <option value="">选择项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] text-slate-500 outline-none focus:border-blue-600"
            value={filterSourceType}
            onChange={(e) => setFilterSourceType(e.target.value)}
          >
            <option value="">全部类型</option>
            {Object.entries(SOURCE_TYPE_CONFIG).map(([value, cfg]) => (
              <option key={value} value={value}>
                {cfg.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              className="w-40 border-none bg-transparent text-[13px] outline-none placeholder:text-slate-400"
              placeholder="搜索知识条目..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex-1" />

          {selectedProjectId && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowUploadDialog(true)}
              >
                <Upload className="h-3.5 w-3.5" />
                上传文档
              </Button>
              <Button size="sm" onClick={() => setShowCreateDialog(true)}>
                <Plus className="h-3.5 w-3.5" />
                新增知识
              </Button>
            </>
          )}
        </div>

        {/* Table header */}
        <div className="grid shrink-0 grid-cols-[1fr_100px_100px_120px_80px] gap-4 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-500">
          <span>知识标题</span>
          <span className="text-center">类型</span>
          <span className="text-center">索引状态</span>
          <span>更新时间</span>
          <span>操作</span>
        </div>

        {/* Table rows */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          {!selectedProjectId ? (
            <div className="px-4 py-16 text-center text-sm text-slate-400">
              <BookOpen className="mx-auto mb-3 h-10 w-10 text-slate-300" />
              <p>请先选择一个项目查看知识库</p>
            </div>
          ) : loading ? (
            <div className="px-4 py-16 text-center text-sm text-slate-400">
              <RefreshCw className="mx-auto mb-3 h-6 w-6 animate-spin text-slate-300" />
              加载中...
            </div>
          ) : entries.length === 0 ? (
            <div className="px-4 py-16 text-center text-sm text-slate-400">
              <BookOpen className="mx-auto mb-3 h-10 w-10 text-slate-300" />
              <p>暂无知识条目</p>
              <p className="mt-1 text-xs">
                知识库会在项目分析、需求确认、文档上传时自动填充
              </p>
            </div>
          ) : (
            entries.map((entry) => {
              const typeCfg =
                SOURCE_TYPE_CONFIG[entry.sourceType] || SOURCE_TYPE_CONFIG.manual;
              const statusCfg =
                EMBEDDING_STATUS_CONFIG[entry.embeddingStatus] ||
                EMBEDDING_STATUS_CONFIG.pending;
              const TypeIcon = typeCfg.icon;
              return (
                <div
                  key={entry.id}
                  className="grid grid-cols-[1fr_100px_100px_120px_80px] items-center gap-4 border-b border-slate-50 px-4 py-3 transition-colors hover:bg-slate-50"
                >
                  <button
                    className="flex items-center gap-2 text-left truncate"
                    onClick={() => setShowDetailDialog(entry)}
                  >
                    <TypeIcon className="h-4 w-4 shrink-0 text-slate-400" />
                    <span
                      className="truncate text-[13px] font-medium hover:text-blue-600"
                      title={entry.title}
                    >
                      {entry.title}
                    </span>
                  </button>
                  <div className="flex justify-center">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${typeCfg.className}`}
                    >
                      {typeCfg.label}
                    </span>
                  </div>
                  <div className="flex justify-center">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${statusCfg.className}`}
                    >
                      {statusCfg.label}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400">
                    {new Date(entry.updatedAt).toLocaleDateString("zh-CN", {
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:border-red-300 hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
                      disabled={deletingId === entry.id}
                      onClick={() => setConfirmDelete(entry)}
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        {entries.length > 0 && (
          <div className="flex shrink-0 items-center justify-between border-t border-slate-100 px-4 py-2.5">
            <span className="text-xs text-slate-500">
              共 <strong className="text-slate-700">{entries.length}</strong> 条知识
            </span>
          </div>
        )}
      </div>

      {/* ── Create Dialog ── */}
      {showCreateDialog && selectedProjectId && (
        <CreateKnowledgeDialog
          projectId={selectedProjectId}
          onClose={() => setShowCreateDialog(false)}
          onCreated={() => {
            setShowCreateDialog(false);
            loadEntries();
          }}
        />
      )}

      {/* ── Upload Dialog ── */}
      {showUploadDialog && selectedProjectId && (
        <UploadDocumentDialog
          projectId={selectedProjectId}
          onClose={() => setShowUploadDialog(false)}
          onUploaded={() => {
            setShowUploadDialog(false);
            loadEntries();
          }}
        />
      )}

      {/* ── Detail Dialog ── */}
      {showDetailDialog && (
        <DetailDialog
          entry={showDetailDialog}
          onClose={() => setShowDetailDialog(null)}
        />
      )}

      {/* ── Delete Confirm ── */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="mb-2 text-base font-semibold">确认删除</h3>
            <p className="mb-5 text-[13px] text-slate-500">
              确定要删除「
              <span className="font-medium text-slate-700">
                {confirmDelete.title}
              </span>
              」吗？关联的嵌入向量也会被一并删除。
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
                onClick={() => handleDelete(confirmDelete)}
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

// ── Create Knowledge Dialog ───────────────────────────

function CreateKnowledgeDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [sourceType, setSourceType] = useState("manual");
  const [sourceRef, setSourceRef] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    if (!title.trim() || !content.trim()) {
      setError("标题和内容不能为空");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          projectId,
          title: title.trim(),
          content: content.trim(),
          sourceType,
          sourceRef: sourceRef.trim() || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "创建失败");
      }
      onCreated();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="mx-4 w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold">新增知识条目</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-[13px] font-medium text-slate-700">
              标题
            </label>
            <input
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-600"
              placeholder="例：用户权限控制规则"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium text-slate-700">
              类型
            </label>
            <select
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] outline-none focus:border-blue-600"
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value)}
            >
              {Object.entries(SOURCE_TYPE_CONFIG).map(([value, cfg]) => (
                <option key={value} value={value}>
                  {cfg.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium text-slate-700">
              来源引用
              <span className="ml-1 text-xs text-slate-400">(可选)</span>
            </label>
            <input
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-600"
              placeholder="例：PRD v2.0 第3章 / Jira-1234"
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-[13px] font-medium text-slate-700">
              内容
              <span className="ml-1 text-xs text-slate-400">
                (支持 Markdown 格式)
              </span>
            </label>
            <textarea
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-600 min-h-[160px] resize-y"
              placeholder="在这里输入知识内容..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>
        </div>

        {error && (
          <p className="mt-3 text-xs text-red-500">{error}</p>
        )}

        <div className="mt-5 flex gap-3">
          <button
            className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
            onClick={onClose}
          >
            取消
          </button>
          <button
            className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={submitting}
            onClick={handleSubmit}
          >
            {submitting ? "创建中..." : "创建并索引"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Upload Document Dialog ────────────────────────────

function UploadDocumentDialog({
  projectId,
  onClose,
  onUploaded,
}: {
  projectId: string;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/projects/${projectId}/knowledge`, {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "上传失败");
      }
      onUploaded();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) setFile(droppedFile);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="mx-4 w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold">上传项目文档</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-4 text-[13px] text-slate-500">
          上传需求文档、原型设计、设计规范等文件，系统将自动提取文本并向量化索引。
        </p>

        <div
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 transition-colors ${
            dragOver
              ? "border-blue-400 bg-blue-50"
              : file
                ? "border-emerald-300 bg-emerald-50"
                : "border-slate-200 bg-slate-50 hover:border-slate-300"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          {file ? (
            <>
              <FileText className="mb-2 h-8 w-8 text-emerald-500" />
              <p className="text-[13px] font-medium text-emerald-700">
                {file.name}
              </p>
              <p className="mt-1 text-xs text-emerald-500">
                {(file.size / 1024).toFixed(1)} KB
              </p>
            </>
          ) : (
            <>
              <Upload className="mb-2 h-8 w-8 text-slate-400" />
              <p className="text-[13px] font-medium text-slate-600">
                点击或拖拽文件到此处
              </p>
              <p className="mt-1 text-xs text-slate-400">
                支持 PDF、Word、PPT、Markdown、文本、图片等
              </p>
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept=".pdf,.docx,.pptx,.xlsx,.md,.txt,.html,.png,.jpg,.jpeg,.webp"
            onChange={(e) => {
              const selected = e.target.files?.[0];
              if (selected) setFile(selected);
            }}
          />
        </div>

        {error && (
          <p className="mt-3 text-xs text-red-500">{error}</p>
        )}

        <div className="mt-5 flex gap-3">
          <button
            className="flex-1 rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
            onClick={onClose}
          >
            取消
          </button>
          <button
            className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={!file || uploading}
            onClick={handleUpload}
          >
            {uploading ? "上传索引中..." : "上传并索引"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Detail Dialog ─────────────────────────────────────

function DetailDialog({
  entry,
  onClose,
}: {
  entry: KnowledgeEntry;
  onClose: () => void;
}) {
  const typeCfg =
    SOURCE_TYPE_CONFIG[entry.sourceType] || SOURCE_TYPE_CONFIG.manual;
  const statusCfg =
    EMBEDDING_STATUS_CONFIG[entry.embeddingStatus] ||
    EMBEDDING_STATUS_CONFIG.pending;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="mx-4 w-full max-w-2xl max-h-[80vh] flex flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between p-6 pb-4 shrink-0">
          <div className="flex-1 pr-4">
            <h3 className="text-base font-semibold">{entry.title}</h3>
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${typeCfg.className}`}
              >
                {typeCfg.label}
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${statusCfg.className}`}
              >
                {statusCfg.label}
              </span>
              {entry.sourceRef && (
                <span className="text-xs text-slate-400">
                  来源: {entry.sourceRef}
                </span>
              )}
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 shrink-0">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 pb-6">
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4 text-[13px] leading-relaxed whitespace-pre-wrap text-slate-700">
            {entry.content}
          </div>
          <div className="mt-3 text-xs text-slate-400">
            创建于 {new Date(entry.createdAt).toLocaleString("zh-CN")} · 更新于{" "}
            {new Date(entry.updatedAt).toLocaleString("zh-CN")}
          </div>
        </div>
      </div>
    </div>
  );
}
