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
  Settings,
  Users,
  Activity,
  BookOpen,
} from "lucide-react";
import {cn} from "@/lib/utils";

const navSections = [
  {
    title: "工作台",
    items: [{label: "首页概览", href: "/", icon: LayoutDashboard}],
  },
  {
    title: "项目管理",
    items: [{label: "全部项目", href: "/projects", icon: FolderOpen}],
  },
  {
    title: "需求",
    items: [{label: "需求列表", href: "/requirements", icon: FileText}],
  },
  {
    title: "知识库",
    items: [{label: "知识管理", href: "/knowledge", icon: BookOpen}],
  },
  {
    title: "执行",
    items: [
      {label: "任务看板", href: "/tasks", icon: LayoutGrid},
      {label: "调度中心", href: "/scheduler", icon: Activity},
    ],
  },
  {
    title: "系统设置",
    items: [
      {label: "个人设置", href: "/settings", icon: Settings},
      {label: "用户管理", href: "/settings/users", icon: Users},
    ],
  },
];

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

  return (
    <aside className="fixed inset-y-0 left-0 z-10 flex w-60 flex-col bg-slate-800 text-white">
      {/* Logo */}
      <div className="flex items-center gap-2.5 border-b border-slate-700 px-5 py-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold">
          W
        </div>
        <span className="text-base font-semibold">WIT 翻译器</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        {navSections.map((section) => {
          // 过滤掉当前用户无权访问的菜单项
          const filteredItems = section.items.filter((item) => {
            if (item.label === "用户管理") {
              return (session?.user as any)?.role?.name === "超级管理员";
            }
            return true;
          });

          if (filteredItems.length === 0) return null;

          return (
            <div key={section.title}>
              <div className="mb-2 px-3 text-[11px] uppercase tracking-wider text-slate-400">
                {section.title}
              </div>
              {filteredItems.map((item) => {
                const isActive =
                  item.href === "/" || item.href === "/settings"
                    ? pathname === item.href
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors",
                      isActive
                        ? "bg-blue-600 text-white"
                        : "text-slate-300 hover:bg-slate-700 hover:text-white",
                    )}
                  >
                    <item.icon className="h-[18px] w-[18px] flex-shrink-0" />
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
        className="border-t border-slate-700 px-4 py-4 relative"
        ref={profileRef}
      >
        {session?.user ? (
          <div
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="flex items-center justify-between cursor-pointer hover:bg-slate-700/50 p-2 -mx-2 rounded-lg transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-600 text-[13px] uppercase shrink-0">
                {session.user.name?.[0] || "U"}
              </div>
              <div className="flex-1 overflow-hidden">
                <div className="truncate text-[13px] font-medium">
                  {session.user.name}
                </div>
                <div className="truncate text-[11px] text-slate-400">
                  {session.user.email}
                </div>
              </div>
            </div>
            {/* 弹出菜单 */}
            {isProfileOpen && (
              <div className="absolute bottom-16 left-16 -right-16 mb-2 flex flex-col rounded-lg bg-slate-800 border border-slate-700 p-1 shadow-xl">
                <div className="px-3 py-2 border-b border-slate-700 mb-1">
                  <div className="text-xs font-semibold text-slate-300">
                    当前用户详情
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    角色: {(session.user as any).role?.name || "未知"}
                  </div>
                </div>
                <button
                  onClick={() => signOut()}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-rose-400 hover:bg-slate-700 hover:text-rose-300 text-left transition-colors"
                >
                  退出登录
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2.5 p-2 -mx-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-600 text-[13px] shrink-0">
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
