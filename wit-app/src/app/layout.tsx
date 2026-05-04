import type {Metadata} from "next";
import {Geist, Geist_Mono} from "next/font/google";
import { NextAuthProvider } from "@/components/providers/session-provider";
import { LayoutWrapper } from "@/components/layout/layout-wrapper";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "WIT - 人机语言翻译器",
  description: "将产品经理的非结构化需求编译为 Cursor 可执行的开发指令",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-slate-100 text-slate-900 text-sm">
        <NextAuthProvider>
          <LayoutWrapper>{children}</LayoutWrapper>
        </NextAuthProvider>
      </body>
    </html>
  );
}
