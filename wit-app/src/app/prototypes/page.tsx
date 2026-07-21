"use client";

import {useEffect, useState, useCallback} from "react";
import Link from "next/link";
import {
  Eye,
  Loader2,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Clock,
  LayoutTemplate,
} from "lucide-react";
import {EditableText} from "@/components/ui/editable-text";

interface Prototype {
  id: string;
  sessionId: string | null;
  projectId: string | null;
  title: string;
  description: string | null;
  framework: "html" | "react-standalone";
  status: "pending" | "generating" | "ready" | "error";
  error: string | null;
  version: number;
  previewToken: string;
  updatedAt: string;
}

export default function PrototypesPage() {
  const [list, setList] = useState<Prototype[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/prototypes?limit=100");
      if (res.ok) setList(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // 自动轮询：有 pending/generating 时每 3s 刷新一次
  useEffect(() => {
    const hasPending = list.some(
      (p) => p.status === "pending" || p.status === "generating",
    );
    if (!hasPending) return;
    const timer = setTimeout(() => void load(), 3000);
    return () => clearTimeout(timer);
  }, [list, load]);

  async function regenerate(p: Prototype) {
    await fetch(`/api/prototypes/${p.id}?action=regenerate`, {method: "POST"});
    void load();
  }

  async function remove(p: Prototype) {
    if (!confirm(`删除原型「${p.title}」？`)) return;
    await fetch(`/api/prototypes/${p.id}`, {method: "DELETE"});
    setList((prev) => prev.filter((x) => x.id !== p.id));
  }

  // 局部更新单张卡片的 title/description（避免重拉全表）
  const patchPrototype = useCallback(
    (id: string, patch: Partial<Pick<Prototype, "title" | "description">>) => {
      setList((prev) =>
        prev.map((p) => (p.id === id ? {...p, ...patch} : p)),
      );
    },
    [],
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-6">
      <div className="mb-5">
        <h1 className="flex items-center gap-2 text-[20px] font-semibold text-slate-800">
          <LayoutTemplate className="h-5 w-5 text-violet-600" />
          原型库
        </h1>
        <p className="mt-1 text-[12px] text-slate-500">
          AI 生成的所有单文件原型，点击预览进入 iframe sandbox 演示。
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-12 text-center text-[13px] text-slate-400">
          还没有生成过原型。在 AI 对话里说「帮我画一个登录页原型」试试。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => (
            <PrototypeCard
              key={p.id}
              proto={p}
              onRegenerate={() => regenerate(p)}
              onDelete={() => remove(p)}
              onPatch={(patch) => patchPrototype(p.id, patch)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PrototypeCard({
  proto,
  onRegenerate,
  onDelete,
  onPatch,
}: {
  proto: Prototype;
  onRegenerate: () => void;
  onDelete: () => void;
  onPatch: (
    patch: Partial<Pick<Prototype, "title" | "description">>,
  ) => void;
}) {
  const previewUrl = `/preview/${proto.id}?token=${proto.previewToken}`;
  const isBusy = proto.status === "pending" || proto.status === "generating";

  async function saveField(field: "title" | "description", next: string) {
    const res = await fetch(`/api/prototypes/${proto.id}`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({[field]: next}),
    });
    if (!res.ok) throw new Error("保存失败");
    onPatch({[field]: next});
  }

  return (
    <div className="group flex flex-col rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between">
        <div className="min-w-0 flex-1">
          <EditableText
            value={proto.title}
            multiline={false}
            maxLength={200}
            onSave={(next) => saveField("title", next)}
            displayClassName="truncate text-[14px] font-semibold text-slate-800"
            inputClassName="w-full rounded-md border border-blue-300 px-2 py-1 text-[14px] font-semibold text-slate-800 outline-none focus:border-blue-600"
            disabled={isBusy}
          />
          <div className="mt-1">
            <EditableText
              value={proto.description ?? ""}
              multiline
              maxLength={1000}
              onSave={(next) => saveField("description", next)}
              displayClassName="line-clamp-2 text-[12px] text-slate-500 whitespace-pre-wrap break-words"
              inputClassName="w-full resize-y rounded-md border border-blue-300 px-2 py-1.5 text-[12px] leading-relaxed text-slate-700 outline-none focus:border-blue-600"
              emptyPlaceholder="点击添加描述..."
              disabled={isBusy}
            />
          </div>
        </div>
        <StatusBadge status={proto.status} />
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
        <span className="rounded bg-slate-50 px-1.5 py-0.5">
          {proto.framework}
        </span>
        <span className="rounded bg-slate-50 px-1.5 py-0.5">
          v{proto.version}
        </span>
        <span className="rounded bg-slate-50 px-1.5 py-0.5">
          {new Date(proto.updatedAt).toLocaleString("zh-CN")}
        </span>
      </div>

      {proto.status === "error" && proto.error && (
        <div className="mt-2 rounded bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
          {proto.error.slice(0, 100)}
        </div>
      )}

      <div className="mt-3 flex justify-between border-t border-slate-100 pt-2">
        {proto.status === "ready" ? (
          <Link
            href={previewUrl}
            target="_blank"
            className="flex h-7 items-center gap-1 rounded-md bg-blue-600 px-3 text-[12px] font-medium text-white hover:bg-blue-700"
          >
            <Eye className="h-3.5 w-3.5" />
            预览
          </Link>
        ) : (
          <span className="flex h-7 items-center text-[12px] text-slate-400">
            {proto.status === "error" ? "生成失败" : "生成中..."}
          </span>
        )}
        <div className="flex gap-1">
          <button
            onClick={onRegenerate}
            className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            title="重新生成"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
          <button
            onClick={onDelete}
            className="flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            title="删除"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({status}: {status: Prototype["status"]}) {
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
    <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
      <Clock className="h-3 w-3" />
      pending
    </span>
  );
}
