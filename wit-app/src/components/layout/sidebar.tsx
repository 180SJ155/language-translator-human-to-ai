"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
import {useSession, signOut} from "next-auth/react";
import {useState, useRef, useEffect} from "react";
import {
  LayoutDashboard,
  FolderOpen,
  FileText,
  LayoutGrid,
  Rocket,
  FlaskConical,
  Settings,
  Users,
  Activity,
  BookOpen,
  MessageCircle,
  Bot,
  Wrench,
  LayoutTemplate,
  Plug,
  type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** 仅超级管理员可见 */
  adminOnly?: boolean;
}

const navSections: {title: string; items: NavItem[]}[] = [
  {
    title: "工作台",
    items: [
      {label: "首页概览", href: "/", icon: LayoutDashboard},
      {label: "AI 对话", href: "/chat", icon: MessageCircle},
    ],
  },
  {
    title: "核心模块",
    items: [
      {label: "项目管理", href: "/projects", icon: FolderOpen},
      {label: "需求管理", href: "/requirements", icon: FileText},
      {label: "任务管理", href: "/tasks", icon: LayoutGrid},
      {label: "版本管理", href: "/versions", icon: Rocket},
      {label: "测试管理", href: "/testing", icon: FlaskConical},
    ],
  },
  {
    title: "协作与调度",
    items: [
      {label: "知识库", href: "/knowledge", icon: BookOpen},
      {label: "调度中心", href: "/scheduler", icon: Activity},
    ],
  },
  {
    title: "AI 资产",
    items: [
      {label: "Agent 管理", href: "/agents", icon: Bot},
      {label: "Skill 市场", href: "/skills", icon: Wrench},
      {label: "MCP 连接", href: "/mcps", icon: Plug},
      {label: "原型库", href: "/prototypes", icon: LayoutTemplate},
    ],
  },
  {
    title: "系统设置",
    items: [
      {label: "个人设置", href: "/settings", icon: Settings},
      {label: "用户管理", href: "/settings/users", icon: Users, adminOnly: true},
    ],
  },
];

const EXACT_MATCH = new Set(["/", "/settings"]);

export function Sidebar() {
  const pathname = usePathname();
  const {data: session} = useSession();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        profileRef.current &&
        !profileRef.current.contains(event.target as Node)
      ) {
        setIsProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isAdmin = (session?.user as {role?: {name?: string}})?.role?.name ===
    "超级管理员";

  return (
    <aside className="fixed inset-y-0 left-0 z-10 flex w-55 flex-col bg-[#001529] text-white">
      {/* Logo */}
      <div className="flex items-center gap-2.5 border-b border-white/8 px-5 py-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-sm font-black">
          W
        </div>
        <span className="text-[15px] font-bold">WIT 研发管理</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-1 overflow-y-auto py-3">
        {navSections.map((section) => {
          const filteredItems = section.items.filter(
            (item) => !item.adminOnly || isAdmin,
          );
          if (filteredItems.length === 0) return null;

          return (
            <div key={section.title} className="py-1">
              <div className="px-5 pb-1 pt-2 text-[11px] uppercase tracking-wider text-white/35">
                {section.title}
              </div>
              {filteredItems.map((item) => {
                const isActive = EXACT_MATCH.has(item.href)
                  ? pathname === item.href
                  : pathname === item.href ||
                    pathname.startsWith(item.href + "/");
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 border-l-[3px] px-5 py-2.5 text-sm transition-colors",
                      isActive
                        ? "border-blue-500 bg-blue-600/20 text-white"
                        : "border-transparent text-white/65 hover:bg-white/6 hover:text-white",
                    )}
                  >
                    <Icon className="h-[18px] w-[18px] flex-shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Footer */}
      <div
        className="relative border-t border-white/8 px-4 py-4"
        ref={profileRef}
      >
        {session?.user ? (
          <div
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="-mx-2 flex cursor-pointer items-center justify-between rounded-lg p-2 transition-colors hover:bg-white/6"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-600 text-[13px] uppercase">
                {session.user.name?.[0] || "U"}
              </div>
              <div className="flex-1 overflow-hidden">
                <div className="truncate text-[13px] font-medium">
                  {session.user.name}
                </div>
                <div className="truncate text-[11px] text-white/45">
                  {session.user.email}
                </div>
              </div>
            </div>
            {isProfileOpen && (
              <div className="absolute bottom-16 left-16 -right-16 mb-2 flex flex-col rounded-lg border border-slate-700 bg-slate-800 p-1 shadow-xl">
                <div className="mb-1 border-b border-slate-700 px-3 py-2">
                  <div className="text-xs font-semibold text-slate-300">
                    当前用户详情
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    角色:{" "}
                    {(session.user as {role?: {name?: string}}).role?.name ||
                      "未知"}
                  </div>
                </div>
                <button
                  onClick={() => signOut()}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-rose-400 transition-colors hover:bg-slate-700 hover:text-rose-300"
                >
                  退出登录
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="-mx-2 flex items-center gap-2.5 p-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-600 text-[13px]">
              -
            </div>
            <div>
              <div className="text-[13px] font-medium">未登录</div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
