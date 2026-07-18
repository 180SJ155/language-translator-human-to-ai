"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {useSession} from "next-auth/react";
import {Bell, CheckCheck, Loader2} from "lucide-react";
import {formatDistanceToNow} from "date-fns";
import {zhCN} from "date-fns/locale";
import {cn} from "@/lib/utils";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const {status} = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (status !== "authenticated") return;
    try {
      const res = await fetch("/api/notifications");
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.notifications ?? []);
      setUnread(data.unreadCount ?? 0);
    } catch {
      // ignore transient errors
    }
  }, [status]);

  // Initial load + 30s polling while authenticated.
  useEffect(() => {
    if (status !== "authenticated") return;
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [status, load]);

  // Close dropdown on outside click.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function markAllRead() {
    setLoading(true);
    try {
      await fetch("/api/notifications/read", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({}),
      });
      setItems((prev) =>
        prev.map((n) => ({...n, readAt: n.readAt ?? new Date().toISOString()})),
      );
      setUnread(0);
    } finally {
      setLoading(false);
    }
  }

  async function handleItemClick(n: NotificationItem) {
    if (!n.readAt) {
      fetch("/api/notifications/read", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ids: [n.id]}),
      }).catch(() => {});
      setItems((prev) =>
        prev.map((x) =>
          x.id === n.id
            ? {...x, readAt: new Date().toISOString()}
            : x,
        ),
      );
      setUnread((c) => Math.max(0, c - 1));
    }
    setOpen(false);
    if (n.link) router.push(n.link);
  }

  if (status !== "authenticated") return null;

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700"
        title="通知"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-96 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-[13px] font-semibold text-slate-700">
              通知
              {unread > 0 && (
                <span className="ml-1.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-600">
                  {unread} 未读
                </span>
              )}
            </span>
            <button
              onClick={markAllRead}
              disabled={loading || unread === 0}
              className="flex items-center gap-1 text-[12px] text-blue-600 hover:underline disabled:cursor-not-allowed disabled:text-slate-300 disabled:no-underline"
            >
              {loading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <CheckCheck className="h-3 w-3" />
              )}
              全部已读
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-10 text-center text-[13px] text-slate-400">
                暂无通知
              </div>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  onClick={() => handleItemClick(n)}
                  className={cn(
                    "flex w-full flex-col items-start gap-0.5 border-b border-slate-50 px-4 py-3 text-left transition-colors hover:bg-slate-50",
                    !n.readAt && "bg-blue-50/40",
                  )}
                >
                  <div className="flex w-full items-start gap-2">
                    {!n.readAt && (
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                    )}
                    <span
                      className={cn(
                        "flex-1 text-[13px] leading-snug",
                        n.readAt
                          ? "text-slate-600"
                          : "font-medium text-slate-800",
                      )}
                    >
                      {n.title}
                    </span>
                  </div>
                  {n.body && (
                    <span className="line-clamp-2 pl-3.5 text-[12px] text-slate-400">
                      {n.body}
                    </span>
                  )}
                  <span className="pl-3.5 text-[11px] text-slate-300">
                    {formatDistanceToNow(new Date(n.createdAt), {
                      addSuffix: true,
                      locale: zhCN,
                    })}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
