"use client";

import {useEffect, useState, useCallback} from "react";
import {Wrench, Plus, Trash2, Loader2, Sparkles} from "lucide-react";

interface Skill {
  id: string;
  name: string;
  kind: "builtin" | "prompt" | "remote";
  description: string | null;
  promptTemplate: string | null;
  isEnabled: boolean;
  isBuiltin: boolean;
  config: Record<string, unknown>;
  updatedAt: string;
}

export default function SkillsPage() {
  const [list, setList] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/skills");
      if (res.ok) setList(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function remove(s: Skill) {
    if (!confirm(`删除 skill "${s.name}"？`)) return;
    await fetch(`/api/skills/${s.id}`, {method: "DELETE"});
    setList((prev) => prev.filter((x) => x.id !== s.id));
  }

  const builtin = list.filter((s) => s.isBuiltin);
  const custom = list.filter((s) => !s.isBuiltin);

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-[20px] font-semibold text-slate-800">
            <Wrench className="h-5 w-5 text-violet-600" />
            Skill 市场
          </h1>
          <p className="mt-1 text-[12px] text-slate-500">
            内置工具 + 自定义 prompt skill。在 Agent 编辑器或对话右侧面板中勾选激活。
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          新建 prompt skill
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <div className="space-y-6">
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
              <Sparkles className="h-3.5 w-3.5 text-violet-600" />
              内置 Skill
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {builtin.map((s) => (
                <SkillCard key={s.id} skill={s} />
              ))}
            </div>
          </section>

          <section>
            <div className="mb-2 text-[13px] font-semibold text-slate-700">
              自定义 Skill
              <span className="ml-1 text-[11px] text-slate-400">
                （共 {custom.length} 个）
              </span>
            </div>
            {custom.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">
                暂无自定义 Skill
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {custom.map((s) => (
                  <SkillCard key={s.id} skill={s} onDelete={() => remove(s)} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {showCreate && (
        <CreateSkillDialog
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            load();
          }}
        />
      )}
    </div>
  );
}

function SkillCard({skill, onDelete}: {skill: Skill; onDelete?: () => void}) {
  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Wrench className="h-3.5 w-3.5 text-violet-600" />
            <span className="font-mono text-[13px] font-semibold text-slate-800">
              {skill.name}
            </span>
            <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
              {skill.kind}
            </span>
          </div>
          {skill.description && (
            <div className="mt-1 text-[12px] text-slate-500">
              {skill.description}
            </div>
          )}
        </div>
        {onDelete && (
          <button
            onClick={onDelete}
            className="ml-2 flex h-6 w-6 items-center justify-center rounded text-rose-500 hover:bg-rose-50"
            title="删除"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
      {skill.promptTemplate && (
        <pre className="mt-2 max-h-32 overflow-y-auto rounded bg-slate-50 p-2 text-[11px] text-slate-600">
          {skill.promptTemplate.slice(0, 500)}
          {skill.promptTemplate.length > 500 && "..."}
        </pre>
      )}
    </div>
  );
}

function CreateSkillDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [promptTemplate, setPromptTemplate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({name, description, promptTemplate, kind: "prompt"}),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `创建失败 ${res.status}`);
      }
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30">
      <div className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl">
        <h3 className="mb-3 text-[14px] font-semibold text-slate-800">
          新建 prompt skill
        </h3>
        {error && (
          <div className="mb-2 rounded bg-rose-50 px-2 py-1 text-[12px] text-rose-700">
            {error}
          </div>
        )}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] text-slate-500">
              名称（snake_case，如 fetch_user_profile）
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my_skill"
              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-500">
              描述（给 LLM 看的，说明何时该调这个 skill）
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="当用户问 X 时调用"
              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-500">
              Prompt 模板（被执行时返回给 LLM 的字符串）
            </label>
            <textarea
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              placeholder="根据以下规则回答：..."
              className="h-40 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-mono outline-none focus:border-blue-600"
            />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100"
          >
            取消
          </button>
          <button
            onClick={submit}
            disabled={saving || !name.trim() || !promptTemplate.trim()}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {saving ? "创建中..." : "创建"}
          </button>
        </div>
      </div>
    </div>
  );
}
