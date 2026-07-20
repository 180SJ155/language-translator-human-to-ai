"use client";

import {useEffect, useState, useCallback} from "react";
import {useParams, useRouter} from "next/navigation";
import {
  ArrowLeft,
  Save,
  Loader2,
  AlertCircle,
  Sparkles,
  Bot,
} from "lucide-react";

interface Agent {
  id: string;
  name: string;
  description: string | null;
  kind: "builtin" | "custom";
  systemPrompt: string;
  modelProvider: string;
  modelName: string | null;
  temperature: number | null;
  skillIds: string[] | null;
  maxToolRounds: number | null;
  isBuiltin: boolean;
  creatorId: string | null;
  updatedAt: string;
}

interface SkillSummary {
  id: string;
  name: string;
  kind: "builtin" | "prompt" | "remote";
  description: string | null;
  isEnabled: boolean;
  isBuiltin: boolean;
}

export default function AgentEditorPage() {
  const params = useParams<{id: string}>();
  const router = useRouter();
  const agentId = params.id;

  const [agent, setAgent] = useState<Agent | null>(null);
  const [skills, setSkills] = useState<SkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Agent>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [agentRes, skillsRes] = await Promise.all([
        fetch(`/api/agents/${agentId}`).then((r) => r.json()),
        fetch("/api/skills?enabled=true").then((r) => r.json()),
      ]);
      if (!agentRes.id) {
        setErrorMsg("Agent 不存在或无权访问");
        return;
      }
      setAgent(agentRes);
      setDraft({});
      setSkills(skillsRes || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function save() {
    if (!agent) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const patch: Record<string, unknown> = {};
      if (draft.name !== undefined) patch.name = draft.name;
      if (draft.description !== undefined) patch.description = draft.description;
      if (draft.systemPrompt !== undefined) patch.systemPrompt = draft.systemPrompt;
      if (draft.modelProvider !== undefined) patch.modelProvider = draft.modelProvider;
      if (draft.modelName !== undefined) patch.modelName = draft.modelName;
      if (draft.temperature !== undefined) patch.temperature = draft.temperature;
      if (draft.skillIds !== undefined) patch.skillIds = draft.skillIds;
      if (draft.maxToolRounds !== undefined) patch.maxToolRounds = draft.maxToolRounds;

      const res = await fetch(`/api/agents/${agentId}`, {
        method: "PATCH",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `保存失败 ${res.status}`);
      }
      const updated = await res.json();
      setAgent(updated);
      setDraft({});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const current: Agent = {...agent, ...draft} as Agent;
  const activeSkillIds = current.skillIds || [];
  const builtinLocked = !!agent?.isBuiltin;

  function toggleSkill(id: string) {
    const cur = new Set(activeSkillIds);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    setDraft({...draft, skillIds: Array.from(cur)});
  }

  if (loading) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] flex-col items-center justify-center gap-3">
        <AlertCircle className="h-10 w-10 text-rose-400" />
        <div className="text-slate-600">{errorMsg || "Agent 不存在"}</div>
        <button
          onClick={() => router.push("/agents")}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] text-white hover:bg-blue-700"
        >
          返回 Agent 列表
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-6">
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            onClick={() => router.push("/agents")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-violet-600" />
            <span className="text-[16px] font-semibold text-slate-800">
              {current.name}
            </span>
            {builtinLocked && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                内置（部分字段只读）
              </span>
            )}
          </div>
        </div>
        <button
          onClick={save}
          disabled={saving || Object.keys(draft).length === 0}
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          保存
        </button>
      </div>

      {errorMsg && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 左侧：基本信息 + System Prompt */}
        <div className="space-y-4 lg:col-span-2">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-3 text-[13px] font-semibold text-slate-700">
              基本信息
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label="名称">
                <input
                  type="text"
                  value={current.name}
                  disabled={builtinLocked}
                  onChange={(e) =>
                    setDraft({...draft, name: e.target.value})
                  }
                  className={inputCls(!!builtinLocked)}
                />
              </Field>
              <Field label="描述">
                <input
                  type="text"
                  value={current.description || ""}
                  disabled={builtinLocked}
                  onChange={(e) =>
                    setDraft({...draft, description: e.target.value})
                  }
                  className={inputCls(!!builtinLocked)}
                />
              </Field>
              <Field label="模型 Provider">
                <select
                  value={current.modelProvider}
                  disabled={builtinLocked}
                  onChange={(e) =>
                    setDraft({...draft, modelProvider: e.target.value})
                  }
                  className={inputCls(!!builtinLocked)}
                >
                  <option value="deepseek">deepseek</option>
                  <option value="ryc">ryc (qwen)</option>
                </select>
              </Field>
              <Field label="模型名（可选，覆盖默认）">
                <input
                  type="text"
                  value={current.modelName || ""}
                  disabled={builtinLocked}
                  placeholder="留空使用 provider 默认"
                  onChange={(e) =>
                    setDraft({...draft, modelName: e.target.value})
                  }
                  className={inputCls(!!builtinLocked)}
                />
              </Field>
              <Field label={`Temperature (${current.temperature ?? 0.5})`}>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.1}
                  value={current.temperature ?? 0.5}
                  onChange={(e) =>
                    setDraft({...draft, temperature: Number(e.target.value)})
                  }
                  className="mt-2 w-full accent-blue-600"
                />
              </Field>
              <Field label={`Max Tool Rounds (${current.maxToolRounds ?? 8})`}>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={current.maxToolRounds ?? 8}
                  onChange={(e) =>
                    setDraft({...draft, maxToolRounds: Number(e.target.value)})
                  }
                  className={inputCls(false)}
                />
              </Field>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2 text-[13px] font-semibold text-slate-700">
              System Prompt
            </h3>
            <div className="mb-2 text-[11px] text-slate-500">
              定义 Agent 的人设与回答风格。项目基因（代码/知识库）会在调用时自动附加在末尾。
              {builtinLocked && (
                <span className="ml-1 text-rose-500">
                  内置 Agent 的 prompt 只读，可「复制」后修改。
                </span>
              )}
            </div>
            <textarea
              value={current.systemPrompt}
              disabled={builtinLocked}
              onChange={(e) =>
                setDraft({...draft, systemPrompt: e.target.value})
              }
              className={inputCls(!!builtinLocked) + " h-72 font-mono text-[12px]"}
            />
          </section>
        </div>

        {/* 右侧：Skill 多选 */}
        <aside className="space-y-3">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13px] font-semibold text-slate-700">
                激活 Skills
              </h3>
              <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] text-violet-700">
                {activeSkillIds.length}
              </span>
            </div>
            <div className="mb-2 flex items-center gap-1 text-[11px] text-slate-500">
              <Sparkles className="h-3 w-3" />
              勾选后，Agent 调用时走 ReAct 循环
            </div>

            {skills.length === 0 ? (
              <div className="rounded border border-dashed border-slate-200 px-2 py-4 text-center text-[11px] text-slate-400">
                暂无可用 Skill
              </div>
            ) : (
              <div className="space-y-1">
                {skills.map((s) => {
                  const active = activeSkillIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 text-[12px] transition-colors ${
                        active
                          ? "border-violet-200 bg-violet-50/40"
                          : "border-transparent hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleSkill(s.id)}
                        className="mt-0.5 h-3.5 w-3.5 accent-violet-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-slate-800">
                            {s.name}
                          </span>
                          {s.isBuiltin && (
                            <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500">
                              内置
                            </span>
                          )}
                        </div>
                        {s.description && (
                          <div className="line-clamp-2 text-[11px] text-slate-500">
                            {s.description}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

function Field({label, children}: {label: string; children: React.ReactNode}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function inputCls(disabled: boolean) {
  return `w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-600 ${
    disabled ? "bg-slate-50 text-slate-400" : ""
  }`;
}
