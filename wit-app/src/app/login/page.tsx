"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  MessageSquare,
  Sparkles,
  Command,
} from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await signIn("credentials", {
        redirect: false,
        identifier,
        password,
      });

      if (res?.error) {
        setError(res.error);
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (err: any) {
      setError("An unexpected error occurred");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Left: Brand */}
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-slate-800 to-slate-950 p-12 text-white lg:p-20">
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-blue-600/15 mix-blend-screen blur-3xl"></div>
        <div className="absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-blue-600/10 mix-blend-screen blur-2xl"></div>

        <div className="relative z-10 max-w-md text-center">
          <div className="mx-auto mb-8 flex h-20 w-20 items-center justify-center rounded-2xl bg-blue-600 text-3xl font-bold shadow-2xl shadow-blue-600/30">
            W
          </div>
          <h1 className="mb-4 text-3xl font-bold tracking-tight">WIT 翻译器</h1>
          <p className="mb-12 text-base text-slate-400">
            将人类语言翻译为 AI 可执行的开发指令，
            <br />
            让需求沟通零损耗
          </p>

          <div className="flex flex-col gap-6 text-left">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-400">
                <MessageSquare className="h-5 w-5" />
              </div>
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-200">
                  多模态需求输入
                </h3>
                <p className="text-xs text-slate-400">
                  支持文字、图片、附件，AI 自动理解
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-200">
                  交互式需求澄清
                </h3>
                <p className="text-xs text-slate-400">
                  AI 主动提问，补全业务细节
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/20 text-purple-400">
                <Command className="h-5 w-5" />
              </div>
              <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-200">
                  高保真开发指令
                </h3>
                <p className="text-xs text-slate-400">
                  一键生成 Cursor 可执行的开发任务
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Form */}
      <div className="flex flex-1 items-center justify-center p-8 bg-white lg:p-20">
        <div className="w-full max-w-sm">
          <div className="mb-8">
            <h2 className="mb-2 text-2xl font-bold text-slate-900">欢迎回来</h2>
            <p className="text-sm text-slate-500">
              登录你的 WIT 账号，继续需求翻译工作
            </p>
          </div>

          {error && (
            <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-800">
              <AlertCircle className="h-5 w-5 shrink-0 text-amber-500" />
              <p className="text-sm">{error}</p>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                邮箱 / 用户名
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-900 outline-none transition-colors focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10"
                  placeholder="请输入邮箱或用户名"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-700">
                密码
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-10 text-sm text-slate-900 outline-none transition-colors focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10"
                  placeholder="请输入密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between py-1">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600/20"
                />
                <span className="text-sm text-slate-600">记住我</span>
              </label>
              <a
                href="#"
                className="text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline"
              >
                忘记密码？
              </a>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-medium text-white transition-all hover:bg-blue-700 focus:ring-4 focus:ring-blue-600/20 disabled:opacity-70"
            >
              <LogIn className="h-4 w-4" />
              {loading ? "登录中..." : "登录"}
            </button>
          </form>

          <div className="mt-8 text-center text-sm text-slate-500">
            还没有账号？{" "}
            <Link
              href="/register"
              className="font-medium text-blue-600 hover:underline"
            >
              立即注册
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
