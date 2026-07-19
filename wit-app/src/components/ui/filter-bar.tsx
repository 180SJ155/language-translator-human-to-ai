"use client";

import type {ReactNode} from "react";
import {Search} from "lucide-react";
import {cn} from "@/lib/utils";

/**
 * 筛选栏容器：一行放置搜索框、下拉筛选与操作按钮，对齐原型 search-bar。
 */
export function FilterBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** 带放大镜图标的搜索输入框 */
export function SearchInput({
  value,
  onChange,
  placeholder = "搜索...",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5",
        className,
      )}
    >
      <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      <input
        className="w-40 border-none bg-transparent text-[13px] outline-none placeholder:text-slate-400"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** 统一样式的下拉筛选框 */
export function FilterSelect({
  value,
  onChange,
  children,
  className,
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      className={cn(
        "rounded-lg border border-slate-200 bg-white px-3 py-1.75 text-[13px] text-slate-600 outline-none focus:border-blue-600",
        className,
      )}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </select>
  );
}
