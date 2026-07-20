"use client";

import {useState, useCallback, useEffect} from "react";
import {useParams, useRouter} from "next/navigation";
import {ArrowLeft, Eye, Code2, MessageCircle, BookOpen, Sparkles} from "lucide-react";
import Link from "next/link";
import {ChatContainer} from "@/components/chat/chat-container";
import {Button} from "@/components/ui/button";
import type {
  ChatMessageProps,
  ClarifyCategory,
  ClarifyOption,
  ClarifyAnswer,
} from "@/components/chat/chat-message";

interface CategorizedQuestion {
  category: ClarifyCategory;
  text: string;
  options?: ClarifyOption[];
  allowOther?: boolean;
}

interface AnalysisResult {
  requirementTitle?: string;
  businessLogic?: string;
  hasAmbiguity?: boolean;
  questions?: Array<CategorizedQuestion | string>;
  riskHints?: string[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const CATEGORY_LABEL: Record<ClarifyCategory, string> = {
  business: "业务歧义",
  edgeCase: "边界与异常",
  techChoice: "技术选择",
};

/**
 * 把后端返回的 questions 规范化成前端渲染需要的形式。
 * 兼容旧的字符串数组格式（统一归入 business 分类，无 options）。
 */
function toClarifyQuestions(
  raw: Array<CategorizedQuestion | string> | undefined,
): ChatMessageProps["clarifyQuestions"] {
  if (!Array.isArray(raw)) return undefined;
  const valid: ClarifyCategory[] = ["business", "edgeCase", "techChoice"];
  return raw
    .map((q, i): NonNullable<ChatMessageProps["clarifyQuestions"]>[number] => {
      if (typeof q === "string") {
        return {id: i + 1, text: q, category: "business", allowOther: true};
      }
      const category: ClarifyCategory = valid.includes(q.category)
        ? q.category
        : "business";
      const allowOther =
        typeof q.allowOther === "boolean" ? q.allowOther : true;
      const result: NonNullable<ChatMessageProps["clarifyQuestions"]>[number] = {
        id: i + 1,
        text: q.text,
        category,
        allowOther,
      };
      if (q.options && q.options.length > 0) result.options = q.options;
      return result;
    })
    .filter((q) => q.text.trim().length > 0);
}

/**
 * 把用户在卡片上的批量作答拼成一条结构化 user message。
 * AI 在下一轮 clarifyPrompt 中能据此精准识别每题答案。
 */
function answersToUserMessage(answers: ClarifyAnswer[]): string {
  const lines: string[] = ["关于本轮澄清问题的回答：", ""];
  for (const ans of answers) {
    const cat = ans.question.category ?? "business";
    const label = CATEGORY_LABEL[cat];
    lines.push(`[${label}] ${ans.question.text}`);
    if (ans.option) {
      const tag = ans.option.recommended ? "（推荐）" : "";
      lines.push(`→ ${ans.option.label}${tag}：${ans.option.value}`);
    } else if (ans.otherText) {
      lines.push(`→ 其他：${ans.otherText}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

/**
 * 轮询 bullmq 任务状态，直到完成拿到 returnvalue、失败或超时。
 */
async function pollJobResult(
  jobId: string,
  {intervalMs = 1500, timeoutMs = 5 * 60 * 1000} = {},
): Promise<AnalysisResult> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const res = await fetch(`/api/jobs/${jobId}`);
    if (!res.ok) {
      throw new Error(`job status request failed: ${res.status}`);
    }

    const job = await res.json();

    if (job.state === "completed") {
      return (job.returnvalue ?? {}) as AnalysisResult;
    }

    if (job.state === "failed") {
      throw new Error(job.failedReason || "analysis job failed");
    }

    await sleep(intervalMs);
  }

  throw new Error("analysis job timed out");
}

export default function ChatPage() {
  const params = useParams();
  const router = useRouter();
  const requirementId = params.id as string;

  const [messages, setMessages] = useState<ChatMessageProps[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [requirementTitle, setRequirementTitle] = useState("需求分析");
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [canConfirm, setCanConfirm] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(false);

  // Load existing conversation history on mount
  useEffect(() => {
    async function loadHistory() {
      try {
        const res = await fetch(`/api/requirements/${requirementId}/chat`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.messages?.length > 0) {
          setMessages(data.messages);
          setRequirementTitle(data.requirementTitle || "需求分析");
          setHasAnalyzed(true);
          if (data.canConfirm) {
            setCanConfirm(true);
          }
          if (["confirmed", "compiled"].includes(data.requirementStatus)) {
            setIsConfirmed(true);
            setCanConfirm(false);
          }
        }
      } catch {
        // ignore — page will show empty state
      }
    }
    loadHistory();
  }, [requirementId]);

  // Trigger initial analysis (异步队列：入队后轮询任务状态)
  const handleStartAnalysis = useCallback(async () => {
    setIsThinking(true);
    try {
      const res = await fetch(`/api/requirements/${requirementId}/analyze`, {
        method: "POST",
      });

      if (!res.ok && res.status !== 202) {
        throw new Error(`analyze request failed: ${res.status}`);
      }

      const {jobId} = await res.json();
      if (!jobId) {
        throw new Error("missing jobId");
      }

      const data = await pollJobResult(jobId);

      if (data.requirementTitle) {
        setRequirementTitle(data.requirementTitle);
      }

      const hasAmbiguity = !!data.hasAmbiguity;
      const aiMessage: ChatMessageProps = {
        role: "assistant",
        content: data.businessLogic || "已完成需求分析。",
        thinkingStatus: "DeepSeek 思考完成",
        clarifyQuestions: hasAmbiguity
          ? toClarifyQuestions(data.questions)
          : undefined,
        confirmAction: !hasAmbiguity,
      };

      setMessages((prev) => [...prev, aiMessage]);
      setHasAnalyzed(true);

      if (!hasAmbiguity) {
        setCanConfirm(true);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "分析过程中出现错误，请重试。",
        },
      ]);
    } finally {
      setIsThinking(false);
    }
  }, [requirementId]);

  // Handle user sending a message (reply to clarification)
  const handleSend = useCallback(
    async (content: string, attachmentIds?: string[]) => {
      // Add user message
      setMessages((prev) => [...prev, {role: "user", content}]);
      setIsThinking(true);

      try {
        const res = await fetch(`/api/requirements/${requirementId}/chat`, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify({message: content, attachmentIds}),
        });
        const data = await res.json();

        const hasAmbiguity = !!data.hasAmbiguity;
        const aiMessage: ChatMessageProps = {
          role: "assistant",
          content: data.businessLogic || data.content || "已收到你的回复。",
          thinkingStatus: "结合对话历史重新分析中",
          clarifyQuestions: hasAmbiguity
            ? toClarifyQuestions(data.questions as Array<CategorizedQuestion | string> | undefined)
            : undefined,
          confirmAction: !hasAmbiguity,
        };

        setMessages((prev) => [...prev, aiMessage]);

        if (!hasAmbiguity) {
          setCanConfirm(true);
        }
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: "回复处理出现错误，请重试。",
          },
        ]);
      } finally {
        setIsThinking(false);
      }
    },
    [requirementId],
  );

  // Handle batch answer submit from the clarify card.
  // 把结构化答案拼成一条 user message，复用 handleSend 走 /api/chat 流程，
  // 让 AI 在下一轮 clarifyPrompt 中能精准识别每题答案。
  const handleAnswer = useCallback(
    async (answers: ClarifyAnswer[]) => {
      const content = answersToUserMessage(answers);
      if (!content) return;
      setAnswering(true);
      try {
        await handleSend(content);
      } finally {
        setAnswering(false);
      }
    },
    [handleSend],
  );

  // Handle confirm → call confirm API then go to output page
  const handleConfirm = useCallback(async () => {
    setIsThinking(true);
    try {
      await fetch(`/api/requirements/${requirementId}/confirm`, {
        method: "POST",
      });
      setIsConfirmed(true);
      setCanConfirm(false);
      router.push(`/requirements/${requirementId}/output`);
    } catch {
      setMessages((prev) => [
        ...prev,
        {role: "assistant", content: "确认失败，请重试。"},
      ]);
    } finally {
      setIsThinking(false);
    }
  }, [requirementId, router]);

  return (
    <div className="flex flex-col" style={{height: "calc(100vh - 90px)"}}>
      <div className="mb-3 flex items-center gap-3">
        <button
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold">AI 驯化引擎</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            交互式澄清需求细节，确保业务逻辑完整无误
          </p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        {/* Main chat area */}
        <div className="min-h-0 flex-1">
          <ChatContainer
            messages={messages}
            isThinking={isThinking}
            onSend={handleSend}
            onConfirm={handleConfirm}
            onAnswer={handleAnswer}
            answering={answering}
            inputDisabled={!hasAnalyzed}
            headerTitle={`AI 对话 — ${requirementTitle}`}
            headerStatus="AI 在线"
            requirementId={requirementId}
          />
        </div>

        {/* Right sidebar actions */}
        <div className="w-56 shrink-0">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[13px] font-semibold text-slate-700">操作</div>

            {!hasAnalyzed && (
              <Button
                className="mt-3 w-full"
                onClick={handleStartAnalysis}
                disabled={isThinking}
              >
                开始 AI 分析
              </Button>
            )}

            {canConfirm && (
              <Button
                className="mt-3 w-full bg-emerald-500 hover:bg-emerald-600"
                onClick={handleConfirm}
                disabled={isThinking}
              >
                确认，生成指令
              </Button>
            )}

            {isConfirmed && (
              <Link
                href={`/requirements/${requirementId}/output`}
                className="block mt-3"
              >
                <Button variant="outline" className="w-full">
                  <Eye className="mr-1.5 h-3.5 w-3.5" />
                  查看确认单
                </Button>
              </Link>
            )}

            {/* Source tag legend */}
            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="text-[13px] font-semibold text-slate-700 mb-2">
                溯源标注说明
              </div>
              <div className="flex flex-col gap-1.5">
                {[
                  {
                    icon: Code2,
                    label: "代码依据",
                    desc: "来自已有代码",
                    className: "bg-violet-100 text-violet-700",
                  },
                  {
                    icon: MessageCircle,
                    label: "用户原话",
                    desc: "来自用户描述",
                    className: "bg-blue-100 text-blue-700",
                  },
                  {
                    icon: BookOpen,
                    label: "知识库",
                    desc: "来自项目知识",
                    className: "bg-emerald-100 text-emerald-700",
                  },
                  {
                    icon: Sparkles,
                    label: "AI推断",
                    desc: "AI 推理结论",
                    className: "bg-amber-100 text-amber-700",
                  },
                ].map((tag) => (
                  <div key={tag.label} className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${tag.className}`}
                    >
                      <tag.icon className="h-2.5 w-2.5" />
                      {tag.label}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {tag.desc}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Status timeline */}
            <div className="mt-5 border-t border-slate-100 pt-4 flex flex-col gap-0">
              {[
                {
                  label: "素材解析",
                  desc: "已完成",
                  done: hasAnalyzed,
                  current: !hasAnalyzed && isThinking,
                },
                {
                  label: "逻辑分析",
                  desc: hasAnalyzed ? "已完成" : "等待中",
                  done: hasAnalyzed,
                  current: false,
                },
                {
                  label: "交互澄清",
                  desc: isConfirmed
                    ? "已完成"
                    : canConfirm
                      ? "无歧义"
                      : "进行中",
                  done: isConfirmed || canConfirm,
                  current: hasAnalyzed && !canConfirm && !isConfirmed,
                },
                {
                  label: "确认输出",
                  desc: isConfirmed ? "已确认" : "等待确认",
                  done: isConfirmed,
                  current: canConfirm && !isConfirmed,
                },
              ].map((step, i) => (
                <div key={i} className="flex gap-3 pb-4 last:pb-0">
                  <div className="flex flex-col items-center">
                    <div
                      className={`h-2.5 w-2.5 rounded-full ${
                        step.done
                          ? "bg-emerald-500"
                          : step.current
                            ? "bg-blue-600"
                            : "bg-slate-200"
                      }`}
                    />
                    {i < 3 && (
                      <div className="mt-1 w-0.5 flex-1 bg-slate-200" />
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-700">
                      {step.label}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {step.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
