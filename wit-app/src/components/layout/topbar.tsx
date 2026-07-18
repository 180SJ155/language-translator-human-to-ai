"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { NotificationBell } from "@/components/layout/notification-bell";

const routeLabels: Record<string, string> = {
  "/": "首页概览",
  "/projects": "项目管理",
  "/projects/gene": "基因配置",
  "/requirements": "需求列表",
  "/tasks": "任务看板",
  "/knowledge": "知识库管理",
};

function getBreadcrumbs(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  const crumbs: { label: string; href: string }[] = [];

  let path = "";
  for (const seg of segments) {
    path += `/${seg}`;
    const label = routeLabels[path];
    if (label) {
      crumbs.push({ label, href: path });
    }
  }

  return crumbs;
}

export function Topbar() {
  const pathname = usePathname();
  const crumbs = getBreadcrumbs(pathname);
  const currentLabel = routeLabels[pathname] || "WIT";

  return (
    <header className="sticky top-0 z-5 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-6">
      <nav className="flex items-center gap-2 text-sm">
        <Link href="/" className="text-slate-500 hover:text-blue-600">
          WIT
        </Link>
        {crumbs.map((crumb, i) => (
          <span key={crumb.href} className="flex items-center gap-2">
            <span className="text-slate-300">/</span>
            {i === crumbs.length - 1 ? (
              <span className="font-medium text-slate-900">{crumb.label}</span>
            ) : (
              <Link
                href={crumb.href}
                className="text-slate-500 hover:text-blue-600"
              >
                {crumb.label}
              </Link>
            )}
          </span>
        ))}
        {crumbs.length === 0 && pathname === "/" && (
          <>
            <span className="text-slate-300">/</span>
            <span className="font-medium text-slate-900">首页概览</span>
          </>
        )}
      </nav>
      <NotificationBell />
    </header>
  );
}
