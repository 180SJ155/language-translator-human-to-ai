"use client";

import {useState, useEffect, useCallback} from "react";
import {useParams, useRouter} from "next/navigation";
import {Eye, Code2, Check, ArrowLeft, LayoutGrid} from "lucide-react";
import {RiskBanner} from "@/components/output/risk-banner";
import {BusinessSummary} from "@/components/output/business-summary";
import {
  CursorInstructions,
  type InstructionTask,
} from "@/components/output/cursor-instructions";
import {Button} from "@/components/ui/button";

type TabType = "summary" | "instructions";

interface OutputData {
  requirementTitle: string;
  riskLevel: "low" | "medium" | "high";
  riskDescription: string;
  businessSummary: string;
  tasks: InstructionTask[];
  confirmed: boolean;
}

export default function OutputPage() {
  const params = useParams();
  const router = useRouter();
  const requirementId = params.id as string;

  const [activeTab, setActiveTab] = useState<TabType>("summary");
  const [data, setData] = useState<OutputData | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [generating, setGenerating] = useState(false);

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
        prev ? {...prev, tasks: json.tasks, confirmed: true} : prev,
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
    try {
      await fetch(`/api/requirements/${requirementId}/kanban`, {
        method: "POST",
      });
      router.push("/tasks");
    } catch {
      // Handle error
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
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold">双面输出</h1>
        <p className="mt-1 text-sm text-slate-500">
          业务确认单（人读） + 开发指令（AI 读）
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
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
        <div className="flex border-b border-slate-200">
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
        <div className="p-5">
          {activeTab === "summary" && (
            <>
              <RiskBanner
                riskLevel={data.riskLevel}
                description={data.riskDescription}
              />
              <div className="mt-5">
                <BusinessSummary content={data.businessSummary} />
              </div>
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
                    >
                      <LayoutGrid className="mr-1.5 h-4 w-4" />
                      生成任务看板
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
    </div>
  );
}
