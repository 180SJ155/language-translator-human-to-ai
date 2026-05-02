"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FolderOpen,
  Settings,
  FileText,
  LayoutGrid,
} from "lucide-react";
import { cn } from "@/lib/utils";

const navSections = [
  {
    title: "工作台",
    items: [
      { label: "首页概览", href: "/", icon: LayoutDashboard },
    ],
  },
  {
    title: "项目管理",
    items: [
      { label: "全部项目", href: "/projects", icon: FolderOpen },
      { label: "基因配置", href: "/projects/gene", icon: Settings },
    ],
  },
  {
    title: "需求",
    items: [
      { label: "需求列表", href: "/requirements", icon: FileText },
    ],
  },
  {
    title: "执行",
    items: [
      { label: "任务看板", href: "/tasks", icon: LayoutGrid },
    ],
  },
];

export function Sidebar() {
  const pathname = usePathname();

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
        {navSections.map((section) => (
          <div key={section.title}>
            <div className="mb-2 px-3 text-[11px] uppercase tracking-wider text-slate-400">
              {section.title}
            </div>
            {section.items.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm transition-colors",
                    isActive
                      ? "bg-blue-600 text-white"
                      : "text-slate-300 hover:bg-slate-700 hover:text-white"
                  )}
                >
                  <item.icon className="h-[18px] w-[18px] flex-shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="border-t border-slate-700 px-4 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-600 text-[13px]">
            PM
          </div>
          <div>
            <div className="text-[13px] font-medium">产品经理</div>
            <div className="text-[11px] text-slate-400">PM@company.com</div>
          </div>
        </div>
      </div>
    </aside>
  );
}
