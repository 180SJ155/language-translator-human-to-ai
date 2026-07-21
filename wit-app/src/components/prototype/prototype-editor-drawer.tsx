"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {
  X,
  MousePointerClick,
  History,
  ExternalLink,
  Send,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Info,
  CornerDownLeft,
  RotateCcw,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {
  EDIT_SCRIPT,
  VisualEditor,
  type ElementInfo,
} from "@/lib/prototype/visual-editor";
import {EditableText} from "@/components/ui/editable-text";

interface PrototypeRow {
  id: string;
  title: string;
  description: string | null;
  framework: string;
  source: string;
  status: "pending" | "generating" | "ready" | "error";
  error: string | null;
  version: number;
}

interface VersionRow {
  id: string;
  version: number;
  changeType: "initial" | "revise" | "manual" | "rollback";
  instruction: string | null;
  selectedElement: {tagName?: string; id?: string; className?: string} | null;
  createdAt: string;
  sourceChars: number;
}

export interface PrototypeEditorDrawerProps {
  prototypeId: string;
  title: string;
  framework: string;
  previewToken: string;
  initialStatus: "pending" | "generating" | "ready" | "error";
  initialVersion: number;
  onClose: () => void;
  onVersionChange?: () => void;
}

export function PrototypeEditorDrawer({
  prototypeId,
  title: initialTitle,
  framework: initialFramework,
  previewToken,
  initialStatus,
  initialVersion,
  onClose,
  onVersionChange,
}: PrototypeEditorDrawerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const editorRef = useRef<VisualEditor | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editModeRef = useRef(false);
  const prevStatusRef = useRef<"pending" | "generating" | "ready" | "error">(
    initialStatus,
  );

  const [proto, setProto] = useState<PrototypeRow>({
    id: prototypeId,
    title: initialTitle,
    description: null,
    framework: initialFramework,
    source: "",
    status: initialStatus,
    error: null,
    version: initialVersion,
  });
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [editMode, setEditMode] = useState(false);
  const [selected, setSelected] = useState<ElementInfo | null>(null);
  const [instruction, setInstruction] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [previewingVersionId, setPreviewingVersionId] = useState<string | null>(
    null,
  );
  const [previewSource, setPreviewSource] = useState<string | null>(null);

  const stopPoll = useCallback(() => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const refresh = useCallback(async () => {
    const [protoRes, verRes] = await Promise.all([
      fetch(`/api/prototypes/${prototypeId}`, {cache: "no-store"}),
      fetch(`/api/prototypes/${prototypeId}/versions`, {cache: "no-store"}),
    ]);
    if (!protoRes.ok || !verRes.ok) {
      throw new Error(`加载失败 (${protoRes.status}/${verRes.status})`);
    }
    const protoData = (await protoRes.json()) as PrototypeRow;
    const verData = (await verRes.json()) as VersionRow[];
    setProto(protoData);
    setVersions(verData);

    // 状态转换检测：generating/pending → ready/error 时清 tip 并暴露错误
    const prev = prevStatusRef.current;
    const now = protoData.status;
    if (
      (now === "ready" || now === "error") &&
      (prev === "generating" || prev === "pending")
    ) {
      if (now === "error" || protoData.error) {
        // worker 失败：status='error'，或 revise 失败时 status='ready' + error 非空
        setTip(null);
        setError(protoData.error || "AI 修改失败");
      } else {
        setTip(`已更新到 v${protoData.version}`);
        const t = setTimeout(() => setTip(null), 3000);
        void t;
      }
    }
    prevStatusRef.current = now;

    // 轮询自驱动：还在 generating 就继续调度
    stopPoll();
    if (now === "generating" || now === "pending") {
      pollRef.current = setTimeout(() => {
        void refresh().catch((err) => {
          setError(err instanceof Error ? err.message : String(err));
        });
      }, 1500);
    }
    return protoData;
  }, [prototypeId, stopPoll]);

  // 初次加载（轮询在 refresh 内部自驱动）
  useEffect(() => {
    let cancelled = false;
    void refresh()
      .then(() => {
        if (!cancelled) setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [refresh, stopPoll]);

  // 初始化 VisualEditor（version/preview 变化时 iframe 重建，editor 跟着重 init）
  useEffect(() => {
    if (!iframeRef.current) return;
    const ed = new VisualEditor({
      iframe: iframeRef.current,
      onSelected: (i) => setSelected(i),
    });
    editorRef.current = ed;
    ed.init();
    // iframe 重建后，若之前是编辑模式则同步开启
    if (editModeRef.current) ed.enable();
    return () => ed.destroy();
  }, [proto.version, previewingVersionId]);

  // ESC 关闭抽屉（非编辑模式下）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editMode) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editMode, onClose]);

  function toggleEdit() {
    const en = editorRef.current?.toggle() ?? false;
    editModeRef.current = en;
    setEditMode(en);
    if (!en) setSelected(null);
  }

  function clearSel() {
    editorRef.current?.clear();
    setSelected(null);
  }

  async function submitInstruction() {
    if (!instruction.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/prototypes/${prototypeId}?action=revise`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          instruction: instruction.trim(),
          selectedElement: selected || null,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {error?: string};
        throw new Error(body.error || `revise 失败 (${res.status})`);
      }
      setInstruction("");
      setSelected(null);
      if (editorRef.current?.isEnabled()) {
        editorRef.current.disable();
        editModeRef.current = false;
        setEditMode(false);
      }
      setTip("AI 正在修改中…");
      // 立即拉一次；refresh 内部会根据 status 自驱动轮询
      await refresh();
      onVersionChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function previewVersion(v: VersionRow) {
    if (previewingVersionId === v.id) {
      exitPreview();
      return;
    }
    try {
      const res = await fetch(
        `/api/prototypes/${prototypeId}/versions/${v.id}`,
        {cache: "no-store"},
      );
      if (!res.ok) throw new Error(`加载版本失败 (${res.status})`);
      const data = (await res.json()) as {source: string};
      setPreviewingVersionId(v.id);
      setPreviewSource(data.source);
      // 切到 srcDoc 时退出编辑模式（视觉编辑器状态重置）
      if (editorRef.current?.isEnabled()) {
        editorRef.current.disable();
        editModeRef.current = false;
        setEditMode(false);
        setSelected(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function exitPreview() {
    setPreviewingVersionId(null);
    setPreviewSource(null);
  }

  async function rollbackToVersion(v: VersionRow) {
    if (!confirm(`确定回滚到 v${v.version}？当前版本会被归档，主版本 +1。`)) return;
    setError(null);
    try {
      const res = await fetch(
        `/api/prototypes/${prototypeId}/versions/${v.id}?action=rollback`,
        {method: "POST"},
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {error?: string};
        throw new Error(body.error || `回滚失败 (${res.status})`);
      }
      exitPreview();
      await refresh();
      onVersionChange?.();
      setTip(`已回滚到 v${v.version}`);
      setTimeout(() => setTip(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const editUrl = `/prototype-edit/${prototypeId}`;
  const previewSrcDoc = previewSource
    ? previewSource.includes("</body>")
      ? previewSource.replace("</body>", `<script>${EDIT_SCRIPT}</script></body>`)
      : previewSource + `<script>${EDIT_SCRIPT}</script>`
    : undefined;

  const isGenerating = proto.status === "generating" || proto.status === "pending";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
      <div className="flex h-full w-full max-w-[min(70vw,1100px)] flex-col bg-white shadow-2xl">
        {/* Header — min-h 自适应：编辑 title/description 时会撑高，避免按钮被挤出视口 */}
        <div className="flex min-h-14 shrink-0 items-center gap-3 border-b border-slate-100 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <EditableText
              value={proto.title}
              onSave={async (next) => {
                const res = await fetch(`/api/prototypes/${prototypeId}`, {
                  method: "PATCH",
                  headers: {"Content-Type": "application/json"},
                  body: JSON.stringify({title: next}),
                });
                if (!res.ok) throw new Error("保存失败");
                setProto((p) => ({...p, title: next}));
                onVersionChange?.();
              }}
              multiline={false}
              maxLength={200}
              displayClassName="truncate text-[14px] font-semibold text-slate-800"
              inputClassName="w-full rounded border border-blue-300 px-2 py-0.5 text-[14px] font-semibold text-slate-800 outline-none focus:border-blue-600"
            />
            <EditableText
              value={proto.description ?? ""}
              onSave={async (next) => {
                const res = await fetch(`/api/prototypes/${prototypeId}`, {
                  method: "PATCH",
                  headers: {"Content-Type": "application/json"},
                  body: JSON.stringify({description: next}),
                });
                if (!res.ok) throw new Error("保存失败");
                setProto((p) => ({...p, description: next}));
              }}
              multiline
              maxLength={1000}
              emptyPlaceholder="点击添加描述..."
              displayClassName="truncate text-[11px] text-slate-500"
              inputClassName="mt-0.5 w-full resize-y rounded border border-blue-300 px-2 py-1 text-[11px] text-slate-700 outline-none focus:border-blue-600"
            />
          </div>
          <StatusBadge status={proto.status} />
          <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-500">
            v{proto.version}
          </span>
          <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-500">
            {proto.framework}
          </span>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            title="关闭（Esc）"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex h-10 shrink-0 items-center gap-1 border-b border-slate-100 px-4 text-[12px]">
          <button
            onClick={toggleEdit}
            disabled={loading || isGenerating || !!previewingVersionId}
            className={cn(
              "flex items-center gap-1 rounded-lg px-2.5 py-1",
              editMode
                ? "bg-violet-600 text-white hover:bg-violet-700"
                : "text-slate-600 hover:bg-slate-100",
              (loading || isGenerating || previewingVersionId) &&
                "cursor-not-allowed opacity-50",
            )}
            title={
              previewingVersionId
                ? "退出历史预览后才能编辑"
                : "开启后可点击 iframe 内的元素进行选中"
            }
          >
            <MousePointerClick className="h-3.5 w-3.5" />
            {editMode ? "退出编辑模式" : "编辑模式"}
          </button>
          <button
            onClick={() => setShowHistory((v) => !v)}
            className={cn(
              "flex items-center gap-1 rounded-lg px-2.5 py-1 text-slate-600 hover:bg-slate-100",
              showHistory && "bg-slate-100",
            )}
          >
            <History className="h-3.5 w-3.5" />
            历史（{versions.length}）
          </button>
          {previewingVersionId && (
            <button
              onClick={exitPreview}
              className="flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-amber-700 hover:bg-amber-100"
              title="返回当前版本"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              返回当前
            </button>
          )}
          <a
            href={`/preview/${prototypeId}?token=${previewToken}`}
            target="_blank"
            rel="noreferrer"
            className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1 text-slate-600 hover:bg-slate-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            新窗口打开
          </a>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col">
          {/* iframe 区域 */}
          <div className="relative min-h-0 flex-1 bg-slate-100">
            <iframe
              key={`v${proto.version}-${previewingVersionId ?? "current"}`}
              ref={iframeRef}
              src={previewingVersionId ? undefined : editUrl}
              srcDoc={previewingVersionId ? previewSrcDoc ?? undefined : undefined}
              title="prototype-preview"
              className="h-full w-full border-0 bg-white"
              sandbox="allow-scripts allow-same-origin"
            />
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-white text-[12px] text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                加载中…
              </div>
            )}
            {editMode && !previewingVersionId && (
              <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1 rounded-md bg-violet-600/95 px-2.5 py-1 text-[11px] text-white shadow">
                <MousePointerClick className="h-3 w-3" />
                编辑模式：点击元素选中（Esc 清除选中）
              </div>
            )}
            {previewingVersionId && (
              <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1 rounded-md bg-amber-600/95 px-2.5 py-1 text-[11px] text-white shadow">
                <History className="h-3 w-3" />
                正在预览历史版本
              </div>
            )}
            {isGenerating && !loading && (
              <div className="absolute right-3 top-3 flex items-center gap-1 rounded-md bg-slate-900/90 px-2.5 py-1 text-[11px] text-white shadow">
                <Loader2 className="h-3 w-3 animate-spin" />
                AI 修改中…
              </div>
            )}
          </div>

          {/* 错误提示 */}
          {error && (
            <div className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 text-[11px] text-rose-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">{error}</span>
                <button
                  onClick={() => setError(null)}
                  className="rounded p-0.5 hover:bg-rose-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}
          {proto.status === "error" && proto.error && (
            <div className="shrink-0 border-t border-rose-200 bg-rose-50 px-4 py-2 text-[11px] text-rose-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">上次操作失败：{proto.error}</span>
              </div>
            </div>
          )}

          {/* 已选中元素 bar */}
          {selected && (
            <div className="flex shrink-0 items-center gap-2 border-t border-violet-200 bg-violet-50 px-4 py-2 text-[11px]">
              <span className="text-violet-700">已选中：</span>
              <code className="rounded bg-white px-1.5 py-0.5 text-[11px] text-slate-700">
                {selected.tagName.toLowerCase()}
                {selected.id && `#${selected.id}`}
                {selected.className &&
                  `.${selected.className.trim().split(/\s+/).slice(0, 2).join(".")}`}
              </code>
              {selected.textContent && (
                <span className="truncate text-slate-500">
                  「{selected.textContent.slice(0, 30)}」
                </span>
              )}
              <button
                onClick={clearSel}
                className="ml-auto rounded p-0.5 text-violet-700 hover:bg-violet-100"
                title="清除选中"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {/* History 折叠区 */}
          {showHistory && (
            <div className="max-h-64 shrink-0 overflow-auto border-t border-slate-100 bg-slate-50 p-3">
              <div className="mb-2 text-[11px] font-semibold text-slate-700">
                历史版本（共 {versions.length} 条）
              </div>
              {versions.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-slate-400">
                  暂无历史
                </div>
              ) : (
                versions.map((h) => (
                  <div
                    key={h.id}
                    className={cn(
                      "mb-1 flex items-center gap-2 rounded px-2 py-1.5 text-[11px] hover:bg-white",
                      previewingVersionId === h.id && "bg-amber-100/60",
                    )}
                  >
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                      v{h.version}
                    </span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px]",
                        h.changeType === "initial" && "bg-slate-100 text-slate-600",
                        h.changeType === "revise" && "bg-blue-50 text-blue-700",
                        h.changeType === "rollback" && "bg-amber-50 text-amber-700",
                        h.changeType === "manual" && "bg-violet-50 text-violet-700",
                      )}
                    >
                      {h.changeType}
                    </span>
                    <span className="flex-1 truncate text-slate-600">
                      {h.instruction || changeTypeLabel(h.changeType)}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {h.sourceChars}B
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {formatTime(h.createdAt)}
                    </span>
                    <button
                      onClick={() => previewVersion(h)}
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px]",
                        previewingVersionId === h.id
                          ? "bg-amber-200 text-amber-900"
                          : "text-slate-500 hover:bg-slate-200",
                      )}
                    >
                      {previewingVersionId === h.id ? "预览中" : "预览"}
                    </button>
                    {h.version !== proto.version && (
                      <button
                        onClick={() => rollbackToVersion(h)}
                        disabled={isGenerating}
                        className="rounded px-1.5 py-0.5 text-[10px] text-amber-700 hover:bg-amber-100 disabled:opacity-40"
                      >
                        回滚
                      </button>
                    )}
                  </div>
                ))
              )}
              <div className="mt-2 flex items-center gap-1 text-[10px] text-slate-400">
                <Info className="h-3 w-3" />
                预览历史版本时不可编辑；回滚会归档当前版本，主版本号 +1。
              </div>
            </div>
          )}

          {/* 提示 toast */}
          {tip && (
            <div className="shrink-0 border-t border-blue-200 bg-blue-50 px-4 py-2 text-[11px] text-blue-800">
              {tip}
            </div>
          )}

          {/* 指令输入区 */}
          <div className="shrink-0 border-t border-slate-100 p-3">
            <div className="flex gap-2">
              <textarea
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitInstruction();
                  }
                }}
                placeholder={
                  selected
                    ? "针对选中元素的修改指令（如：把这个按钮改成红色）"
                    : "修改指令（如：增加一个忘记密码的链接）"
                }
                className="min-h-[44px] flex-1 resize-none rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-400"
                disabled={isGenerating || submitting || !!previewingVersionId}
                maxLength={2000}
              />
              <button
                onClick={submitInstruction}
                disabled={
                  !instruction.trim() || submitting || isGenerating || !!previewingVersionId
                }
                className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 text-[12px] font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {submitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {isGenerating ? "修改中" : "修改"}
              </button>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
              <CornerDownLeft className="h-3 w-3" />
              Enter 发送 · Shift+Enter 换行 · AI 将基于当前源码做最小改动
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function changeTypeLabel(t: VersionRow["changeType"]): string {
  switch (t) {
    case "initial":
      return "（首次生成）";
    case "manual":
      return "（手动修改）";
    case "rollback":
      return "（回滚产生）";
    default:
      return "—";
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function StatusBadge({
  status,
}: {
  status: "pending" | "generating" | "ready" | "error";
}) {
  if (status === "ready") {
    return (
      <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] text-emerald-700">
        <CheckCircle2 className="h-3 w-3" />
        ready
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] text-rose-700">
        <AlertCircle className="h-3 w-3" />
        error
      </span>
    );
  }
  if (status === "generating") {
    return (
      <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] text-amber-700">
        <Loader2 className="h-3 w-3 animate-spin" />
        generating
      </span>
    );
  }
  return (
    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
      pending
    </span>
  );
}
