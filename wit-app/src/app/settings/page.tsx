"use client";

import React, {useEffect, useState} from "react";
import {
  KeyRound,
  Bell,
  Tags,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  ShieldAlert,
} from "lucide-react";

export default function SettingsPage() {
  // ── PAT state ──────────────────────────────────────
  const [hasToken, setHasToken] = useState(false);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [patLoading, setPatLoading] = useState(false);

  // ── Profile state ──────────────────────────────────
  const [skillsInput, setSkillsInput] = useState("");
  const [notifyProvider, setNotifyProvider] = useState("");
  const [notifyTargetId, setNotifyTargetId] = useState("");
  const [profileLoading, setProfileLoading] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const loadAll = async () => {
    try {
      const [tokRes, profRes] = await Promise.all([
        fetch("/api/settings/tokens"),
        fetch("/api/settings/profile"),
      ]);
      const tok = await tokRes.json();
      setHasToken(!!tok.hasToken);
      const prof = await profRes.json();
      setSkillsInput(Array.isArray(prof.skills) ? prof.skills.join(", ") : "");
      setNotifyProvider(prof.notifyProvider || "");
      setNotifyTargetId(prof.notifyTargetId || "");
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleGenerate = async () => {
    setPatLoading(true);
    try {
      const res = await fetch("/api/settings/tokens", {method: "POST"});
      const data = await res.json();
      if (data.token) {
        setNewToken(data.token);
        setHasToken(true);
        setCopied(false);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setPatLoading(false);
    }
  };

  const handleRevoke = async () => {
    if (!confirm("确定要吊销当前 Token 吗？使用它的本地 Scheduler 将立即无法拉取任务。")) {
      return;
    }
    setPatLoading(true);
    try {
      await fetch("/api/settings/tokens", {method: "DELETE"});
      setHasToken(false);
      setNewToken(null);
    } catch (e) {
      console.error(e);
    } finally {
      setPatLoading(false);
    }
  };

  const handleCopy = () => {
    if (!newToken) return;
    navigator.clipboard.writeText(newToken);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveProfile = async () => {
    setProfileLoading(true);
    try {
      const skills = skillsInput
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await fetch("/api/settings/profile", {
        method: "PUT",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          skills,
          notifyProvider: notifyProvider || null,
          notifyTargetId: notifyTargetId || null,
        }),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } catch (e) {
      console.error(e);
    } finally {
      setProfileLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 mb-1">个人设置</h1>
        <p className="text-sm text-slate-500">
          管理本地 Scheduler 接入令牌、消息通知偏好与技能标签
        </p>
      </div>

      {/* PAT Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <KeyRound className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-800">
            个人访问令牌 (PAT)
          </h2>
        </div>
        <p className="text-[13px] text-slate-500 mb-4">
          本地 Scheduler 在 <code className="px-1 rounded bg-slate-100">.env</code>{" "}
          中配置{" "}
          <code className="px-1 rounded bg-slate-100">WIT_API_TOKEN</code>{" "}
          后，即可安全拉取分配给你的任务。令牌仅在生成时显示一次，请妥善保存。
        </p>

        {newToken && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-center gap-1.5 text-[13px] font-medium text-amber-700 mb-2">
              <ShieldAlert className="h-4 w-4" />
              请立即复制并保存，关闭后将无法再次查看
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded bg-white border border-amber-200 px-3 py-2 text-[13px] text-slate-700 font-mono">
                {newToken}
              </code>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[13px] font-medium text-white hover:bg-blue-700"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" /> 已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" /> 复制
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              hasToken
                ? "bg-emerald-50 text-emerald-700 border border-emerald-100"
                : "bg-slate-100 text-slate-500 border border-slate-200"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hasToken ? "bg-emerald-500" : "bg-slate-400"
              }`}
            />
            {hasToken ? "已配置令牌" : "尚未配置令牌"}
          </span>

          <button
            onClick={handleGenerate}
            disabled={patLoading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            {hasToken ? "重新生成" : "生成令牌"}
          </button>

          {hasToken && (
            <button
              onClick={handleRevoke}
              disabled={patLoading}
              className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-[13px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              吊销
            </button>
          )}
        </div>
      </section>

      {/* Notification Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <Bell className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-800">消息通知偏好</h2>
        </div>
        <p className="text-[13px] text-slate-500 mb-4">
          任务由 AI 执行完成后，系统将按此偏好把结果精准推送给你。
        </p>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              推送渠道
            </label>
            <select
              value={notifyProvider}
              onChange={(e) => setNotifyProvider(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-500 bg-white"
            >
              <option value="">不接收通知</option>
              <option value="wecom_app">企业微信（自建应用）</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
              企业微信 UserId
            </label>
            <input
              type="text"
              value={notifyTargetId}
              onChange={(e) => setNotifyTargetId(e.target.value)}
              placeholder="例如：ZhangSan"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-500"
            />
          </div>
        </div>
      </section>

      {/* Skills Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <Tags className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-semibold text-slate-800">技能标签</h2>
        </div>
        <p className="text-[13px] text-slate-500 mb-4">
          用逗号分隔。AI 在拆解需求时会参考团队成员的技能标签，智能推荐最合适的执行人。
        </p>
        <input
          type="text"
          value={skillsInput}
          onChange={(e) => setSkillsInput(e.target.value)}
          placeholder="例如：React, Next.js, PostgreSQL, 后端接口"
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-500"
        />
      </section>

      <div className="flex items-center justify-end gap-3">
        {savedFlash && (
          <span className="text-[13px] text-emerald-600 flex items-center gap-1">
            <Check className="h-4 w-4" /> 已保存
          </span>
        )}
        <button
          onClick={handleSaveProfile}
          disabled={profileLoading}
          className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {profileLoading ? "保存中..." : "保存偏好与技能"}
        </button>
      </div>
    </div>
  );
}
