"use client";

import {usePathname} from "next/navigation";
import Link from "next/link";
import {NotificationBell} from "@/components/layout/notification-bell";

/** 静态路由段 → 中文标签 */
const routeLabels: Record<string, string> = {
  projects: "项目管理",
  requirements: "需求管理",
  tasks: "任务管理",
  versions: "版本管理",
  testing: "测试管理",
  knowledge: "知识库",
  scheduler: "调度中心",
  settings: "系统设置",
  users: "用户管理",
  new: "新建",
  chat: "AI 对话",
  output: "确认单",
};

interface Crumb {
  label: string;
  href: string;
}

/**
 * 生成深层面包屑：
 * - 已知静态段翻译为中文标签
 * - 动态 id 段（形如 uuid / 较长随机串）显示为「详情」，避免暴露原始 id
 */
function getBreadcrumbs(pathname: string): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  const crumbs: Crumb[] = [];
  let path = "";
  segments.forEach((seg, i) => {
    path += `/${seg}`;
    const known = routeLabels[seg];
    if (known) {
      crumbs.push({label: known, href: path});
    } else {
      // 动态段（id）：紧跟在已知模块段之后显示为「详情」
      const prev = segments[i - 1];
      const label = prev && routeLabels[prev] ? "详情" : seg;
      crumbs.push({label, href: path});
    }
  });
  return crumbs;
}

export function Topbar() {
  const pathname = usePathname();
  const crumbs = getBreadcrumbs(pathname);

  return (
    <header className="sticky top-0 z-5 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-6">
      <nav className="flex items-center gap-2 text-sm">
        <Link href="/" className="text-slate-500 hover:text-blue-600">
          WIT
        </Link>
        {crumbs.length === 0 ? (
          <>
            <span className="text-slate-300">/</span>
            <span className="font-medium text-slate-900">首页概览</span>
          </>
        ) : (
          crumbs.map((crumb, i) => (
            <span key={crumb.href} className="flex items-center gap-2">
              <span className="text-slate-300">/</span>
              {i === crumbs.length - 1 ? (
                <span className="font-medium text-slate-900">
                  {crumb.label}
                </span>
              ) : (
                <Link
                  href={crumb.href}
                  className="text-slate-500 hover:text-blue-600"
                >
                  {crumb.label}
                </Link>
              )}
            </span>
          ))
        )}
      </nav>
      <NotificationBell />
    </header>
  );
}
