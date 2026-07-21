"use client";

import {useState, useEffect, useCallback} from "react";
import {useParams, useRouter} from "next/navigation";
import Link from "next/link";
import {
  Eye,
  Code2,
  Check,
  ArrowLeft,
  LayoutGrid,
  ImageIcon,
  Paperclip,
  ZoomIn,
  X,
  FileText,
} from "lucide-react";
import {RiskBanner} from "@/components/output/risk-banner";
import {BusinessSummary} from "@/components/output/business-summary";
import {
  CursorInstructions,
  type InstructionTask,
} from "@/components/output/cursor-instructions";
import {
  ConsistencyReportView,
  type ConsistencyReportData,
} from "@/components/output/consistency-report";
import {ConsistencyRunsPanel} from "@/components/spec/consistency-runs-panel";
import {Button} from "@/components/ui/button";

type TabType = "summary" | "instructions";

interface Attachment {
  id: string;
  fileName: string;
  publicUrl: string;
  fileType: string;
  visionAnalysis: string | null;
}

interface OutputData {
  requirementTitle: string;
  riskLevel: "low" | "medium" | "high";
  riskDescription: string;
  businessSummary: string;
  tasks: InstructionTask[];
  consistencyReport: ConsistencyReportData | null;
  confirmed: boolean;
  attachments: Attachment[];
}

export default function OutputPage() {
  const params = useParams();
  const router = useRouter();
  const requirementId = params.id as string;

  const [activeTab, setActiveTab] = useState<TabType>("summary");
  const [lightbox, setLightbox] = useState<{
    index: number;
    images: Attachment[];
  } | null>(null);
  const [data, setData] = useState<OutputData | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [kanbanLoading, setKanbanLoading] = useState(false);

  // Fetch output data
  useEffect(() => {
    async function fetchOutput() {
      try {
        const res = await fetch(`/api/requirements/${requirementId}/output`);
        const json = await res.json();
        setData(json);
        setConfirmed(json.confirmed);
      } catch {
        // Handle error
      } finally {
        setLoading(false);
      }
    }
    fetchOutput();
  }, [requirementId]);

  // Confirm and compile instructions
  const handleConfirm = useCallback(async () => {
    setGenerating(true);
    try {
      const res = await fetch(`/api/requirements/${requirementId}/compile`, {
        method: "POST",
      });
      const json = await res.json();
      setData((prev) =>
        prev
          ? {
              ...prev,
              tasks: json.tasks,
              consistencyReport: json.consistencyReport ?? null,
              confirmed: true,
            }
          : prev,
      );
      setConfirmed(true);
      setShowConfirmDialog(false);
      setActiveTab("instructions");
    } catch {
      // Handle error
    } finally {
      setGenerating(false);
    }
  }, [requirementId]);

  // Generate kanban
  const handleGenerateKanban = useCallback(async () => {
    setKanbanLoading(true);
    try {
      await fetch(`/api/requirements/${requirementId}/kanban`, {
        method: "POST",
      });
      router.push("/tasks");
    } catch {
      // Handle error
    } finally {
      setKanbanLoading(false);
    }
  }, [requirementId, router]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        加载中...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        暂无输出数据
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-90px)] overflow-hidden min-w-0">
      <div className="mb-3 flex shrink-0 items-center gap-3">
        <button
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold">双面输出</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            业务确认单（人读） + 开发指令（AI 读）
          </p>
        </div>
      </div>

      <div className="flex flex-col flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white min-w-0">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-3">
          <span className="text-sm font-semibold">
            双面输出 — {data.requirementTitle}
          </span>
          <div className="flex items-center gap-2">
            {confirmed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                <Check className="h-3 w-3" />
                已确认
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                无歧义
              </span>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 border-b border-slate-200">
          <button
            className={`flex items-center gap-1.5 border-b-2 px-5 py-3 text-[13px] font-medium transition-colors ${
              activeTab === "summary"
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
            onClick={() => setActiveTab("summary")}
          >
            <Eye className="h-3.5 w-3.5" />
            业务确认单
            {confirmed && <Check className="h-3 w-3 text-emerald-500" />}
          </button>
          <button
            className={`flex items-center gap-1.5 border-b-2 px-5 py-3 text-[13px] font-medium transition-colors ${
              activeTab === "instructions"
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
            onClick={() => setActiveTab("instructions")}
          >
            <Code2 className="h-3.5 w-3.5" />
            开发指令
            {!confirmed && (
              <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                确认后生成
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-5 min-w-0">
          {activeTab === "summary" && (
            <>
              <RiskBanner
                riskLevel={data.riskLevel}
                description={data.riskDescription}
              />
              {/* 正式业务确认单 — 红头文件版式 */}
              <div className="mt-5 rounded-lg border-2 border-double border-red-700/70 bg-white px-8 py-7">
                <div className="border-b-2 border-red-700/70 pb-4 text-center">
                  <h2 className="text-2xl font-bold tracking-wide text-red-700">
                    业务逻辑确认单
                  </h2>
                  <p className="mt-1 text-[12px] tracking-widest text-slate-400">
                    BUSINESS LOGIC CONFIRMATION
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 border-b border-slate-200 py-3 text-[12px] text-slate-600">
                  <div className="flex gap-2">
                    <span className="text-slate-400">需求名称：</span>
                    <span className="font-medium text-slate-700">
                      {data.requirementTitle}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-slate-400">风险等级：</span>
                    <span className="font-medium text-slate-700">
                      {data.riskLevel === "high"
                        ? "高"
                        : data.riskLevel === "medium"
                          ? "中"
                          : "低"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-slate-400">文档状态：</span>
                    <span className="font-medium text-slate-700">
                      {confirmed ? "已确认" : "待确认"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-slate-400">生成方式：</span>
                    <span className="font-medium text-slate-700">
                      WIT AI 自动编译
                    </span>
                  </div>
                </div>
                <div className="pt-4">
                  <BusinessSummary content={data.businessSummary} />
                </div>
              </div>

              {/* Attachments section */}
              {data.attachments && data.attachments.length > 0 && (
                <div className="mt-5 rounded-xl border border-slate-200 p-4">
                  <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
                    <Paperclip className="h-4 w-4 text-blue-500" />
                    附件素材
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                      {data.attachments.length}
                    </span>
                    <Link
                      href={`/requirements/${requirementId}`}
                      className="ml-auto text-[11px] text-blue-500 hover:underline"
                    >
                      查看需求详情 →
                    </Link>
                  </div>
                  {/* Image grid */}
                  {data.attachments.filter((a) =>
                    a.fileType.startsWith("image/"),
                  ).length > 0 && (
                    <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {data.attachments
                        .filter((a) => a.fileType.startsWith("image/"))
                        .map((att, i, arr) => (
                          <div
                            key={att.id}
                            className="group relative cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                            onClick={() => setLightbox({index: i, images: arr})}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={att.publicUrl}
                              alt={att.fileName}
                              className="h-20 w-full object-cover transition-transform duration-200 group-hover:scale-105"
                            />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-200 group-hover:bg-black/30">
                              <ZoomIn className="h-5 w-5 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
                            </div>
                            <div className="border-t border-slate-100 px-1.5 py-1">
                              <p className="truncate text-[10px] text-slate-500">
                                {att.fileName}
                              </p>
                              {att.visionAnalysis && (
                                <p className="text-[10px] text-amber-500">
                                  ✦ AI 已解析
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                  {/* File list */}
                  {data.attachments
                    .filter((a) => !a.fileType.startsWith("image/"))
                    .map((att) => {
                      const ext =
                        att.fileName.split(".").pop()?.toUpperCase() ?? "FILE";
                      return (
                        <a
                          key={att.id}
                          href={att.publicUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mb-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 hover:border-blue-300 hover:bg-blue-50"
                        >
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white text-[10px] font-bold text-blue-500 shadow-sm">
                            {ext}
                          </div>
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-700">
                            {att.fileName}
                          </span>
                          <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </a>
                      );
                    })}
                  {/* Vision analysis summary */}
                  {data.attachments.some((a) => a.visionAnalysis) && (
                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-amber-700">
                        <ImageIcon className="h-3.5 w-3.5" />
                        AI 视觉解析结果
                      </div>
                      {data.attachments
                        .filter((a) => a.visionAnalysis)
                        .map((att) => (
                          <div key={att.id} className="mb-2 last:mb-0">
                            <p className="text-[11px] font-medium text-amber-600">
                              {att.fileName}
                            </p>
                            <p className="text-[12px] leading-relaxed text-amber-900">
                              {att.visionAnalysis}
                            </p>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 pt-4">
                <Button
                  variant="outline"
                  onClick={() =>
                    router.push(`/requirements/${requirementId}/chat`)
                  }
                >
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  返回修改
                </Button>
                {!confirmed && (
                  <Button
                    className="bg-emerald-500 hover:bg-emerald-600"
                    size="lg"
                    onClick={() => setShowConfirmDialog(true)}
                  >
                    <Check className="mr-1.5 h-4 w-4" />
                    确认业务逻辑，生成指令
                  </Button>
                )}
              </div>
            </>
          )}

          {activeTab === "instructions" && (
            <>
              {confirmed ? (
                <>
                  <ConsistencyRunsPanel
                    requirementId={requirementId}
                    fallbackReport={data.consistencyReport}
                  />
                  <CursorInstructions tasks={data.tasks} />
                  <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 pt-4">
                    <Button
                      variant="outline"
                      onClick={() =>
                        router.push(`/requirements/${requirementId}/chat`)
                      }
                    >
                      <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                      返回修改
                    </Button>
                    <Button
                      className="bg-emerald-500 hover:bg-emerald-600"
                      size="lg"
                      onClick={handleGenerateKanban}
                      disabled={kanbanLoading}
                    >
                      <LayoutGrid className="mr-1.5 h-4 w-4" />
                      {kanbanLoading ? "生成中..." : "生成任务看板"}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex h-48 flex-col items-center justify-center text-sm text-slate-400">
                  <Code2 className="mb-3 h-10 w-10 text-slate-200" />
                  <p>请先确认业务确认单后，系统将自动编译开发指令</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Confirmation Dialog */}
      {showConfirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="mx-4 w-full max-w-md rounded-2xl bg-white p-7 shadow-2xl">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50">
              <Check className="h-6 w-6 text-blue-600" />
            </div>
            <h3 className="mb-2 text-center text-lg font-semibold">
              确认业务逻辑？
            </h3>
            <p className="mb-5 text-center text-[13px] leading-relaxed text-slate-500">
              确认后，系统将基于此业务逻辑自动编译高保真 Cursor
              开发指令。请确保以上内容与你的业务意图一致。
            </p>
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => setShowConfirmDialog(false)}
              >
                再看看
              </Button>
              <Button
                className="flex-1"
                onClick={handleConfirm}
                disabled={generating}
              >
                {generating ? "编译中..." : "确认，开始编译"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox for attachment images */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80"
          onClick={() => setLightbox(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-700 px-4 py-3">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-blue-400" />
                <span className="text-[13px] font-medium text-slate-200">
                  {lightbox.images[lightbox.index].fileName}
                </span>
                {lightbox.images[lightbox.index].visionAnalysis && (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-400">
                    Qwen-VL 已解析
                  </span>
                )}
              </div>
              <button
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-700 hover:text-white"
                onClick={() => setLightbox(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1">
              <div className="flex flex-1 items-center justify-center overflow-hidden bg-slate-950 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={lightbox.images[lightbox.index].publicUrl}
                  alt={lightbox.images[lightbox.index].fileName}
                  className="max-h-[60vh] max-w-full rounded object-contain"
                />
              </div>
              {lightbox.images[lightbox.index].visionAnalysis && (
                <div className="w-64 shrink-0 overflow-y-auto border-l border-slate-700 p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-amber-400">
                    <Eye className="h-3.5 w-3.5" />
                    Qwen-VL 视觉解析
                  </div>
                  <p className="text-[13px] leading-relaxed text-slate-300">
                    {lightbox.images[lightbox.index].visionAnalysis}
                  </p>
                </div>
              )}
            </div>
            {lightbox.images.length > 1 && (
              <div className="flex items-center justify-center gap-4 border-t border-slate-700 px-4 py-3">
                <button
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-600 text-slate-400 hover:border-slate-400 hover:text-white disabled:opacity-30"
                  disabled={lightbox.index === 0}
                  onClick={() =>
                    setLightbox((lb) =>
                      lb ? {...lb, index: lb.index - 1} : null,
                    )
                  }
                >
                  ‹
                </button>
                <span className="text-[12px] text-slate-400">
                  {lightbox.index + 1} / {lightbox.images.length}
                </span>
                <button
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-600 text-slate-400 hover:border-slate-400 hover:text-white disabled:opacity-30"
                  disabled={lightbox.index === lightbox.images.length - 1}
                  onClick={() =>
                    setLightbox((lb) =>
                      lb ? {...lb, index: lb.index + 1} : null,
                    )
                  }
                >
                  ›
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
