"use client";

import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { useEffect } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

export function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  
  // 监听 session 中的禁用标记，一旦发现则强制登出
  useEffect(() => {
    if ((session as any)?.error === "Disabled") {
      signOut({ callbackUrl: "/login" });
    }
  }, [session]);
  
  // 登录和注册页面不显示侧边栏和顶栏
  const isAuthPage = pathname === "/login" || pathname === "/register";

  if (isAuthPage) {
    return <div className="min-h-screen w-full bg-white">{children}</div>;
  }

  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className="ml-60 flex-1 min-w-0 flex flex-col">
        <Topbar />
        <div className="p-4">{children}</div>
      </main>
    </div>
  );
}
