"use client";

import {cn} from "@/lib/utils";
import {CircleAlert, Code2, MessageCircle, BookOpen, Sparkles} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Fragment, useMemo} from "react";

export interface ClarifyQuestion {
  id: number;
  text: string;
}

export interface ChatMessageProps {
  role: "assistant" | "user";
  content: string;
  thinkingStatus?: string;
  clarifyQuestions?: ClarifyQuestion[];
  /** When true, renders a '生成业务确认单' button that calls onConfirm */
  confirmAction?: boolean;
}

const SOURCE_TAG_CONFIG: Record<
  string,
  {label: string; className: string; icon: typeof Code2}
> = {
  "[代码依据]": {
    label: "代码依据",
    className:
      "bg-violet-100 text-violet-700 border-violet-200",
    icon: Code2,
  },
  "[用户原话]": {
    label: "用户原话",
    className:
      "bg-blue-100 text-blue-700 border-blue-200",
    icon: MessageCircle,
  },
  "[知识库]": {
    label: "知识库",
    className:
      "bg-emerald-100 text-emerald-700 border-emerald-200",
    icon: BookOpen,
  },
  "[AI推断]": {
    label: "AI推断",
    className:
      "bg-amber-100 text-amber-700 border-amber-200",
    icon: Sparkles,
  },
};

const SOURCE_TAG_PATTERN = /(\[代码依据\]|\[用户原话\]|\[知识库\]|\[AI推断\])/g;

function SourceTag({tag}: {tag: string}) {
  const config = SOURCE_TAG_CONFIG[tag];
  if (!config) return <span>{tag}</span>;
  const Icon = config.icon;
  return (
    <span
      className={cn(
        "mx-0.5 inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold leading-none align-middle cursor-default",
        config.className,
      )}
      title={`来源: ${config.label}`}
    >
      <Icon className="h-3 w-3" />
      {config.label}
    </span>
  );
}

function renderContentWithSourceTags(text: string) {
  const parts = text.split(SOURCE_TAG_PATTERN);
  if (parts.length <= 1) return text;

  return parts.map((part, i) => {
    if (SOURCE_TAG_CONFIG[part]) {
      return <SourceTag key={i} tag={part} />;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function ChatMessage({
  role,
  content,
  thinkingStatus,
  clarifyQuestions,
  confirmAction,
  onConfirm,
}: ChatMessageProps & {onConfirm?: () => void}) {
  const isAI = role === "assistant";

  const renderedContent = useMemo(
    () => (isAI ? renderContentWithSourceTags(content) : content),
    [content, isAI],
  );

  // Detect AI inference items that need user confirmation
  const hasInferenceWarning = useMemo(
    () => isAI && content.includes("[AI推断]"),
    [content, isAI],
  );

  return (
    <div
      className={cn(
        "flex gap-2.5",
        isAI ? "self-start" : "self-end flex-row-reverse",
      )}
      style={{maxWidth: "90%"}}
    >
      {/* Avatar */}
      <div
        className={cn(
          "flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-sm font-semibold",
          isAI ? "bg-blue-50 text-blue-600" : "bg-slate-100 text-slate-500",
        )}
      >
        {isAI ? "AI" : "PM"}
      </div>

      {/* Bubble */}
      <div
        className={cn(
          "rounded-xl px-4 py-3 text-[13px] leading-relaxed",
          isAI
            ? "rounded-tl-sm border border-slate-200 bg-slate-50"
            : "rounded-tr-sm bg-blue-600 text-white",
        )}
      >
        {/* Thinking status */}
        {isAI && thinkingStatus && (
          <div className="mb-2 flex items-center gap-1.5 text-xs italic text-slate-400">
            <CircleAlert className="h-3 w-3" />
            {thinkingStatus}
          </div>
        )}

        {/* Message content with source tag highlighting */}
        <div className="whitespace-pre-wrap">{renderedContent}</div>

        {/* AI inference warning banner */}
        {hasInferenceWarning && (
          <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
              <Sparkles className="h-3.5 w-3.5" />
              部分结论标记为「AI推断」，建议在对话中确认这些内容的准确性
            </div>
          </div>
        )}

        {/* Clarify questions card */}
        {isAI && clarifyQuestions && clarifyQuestions.length > 0 && (
          <div className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-amber-800">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              需要澄清的问题
            </div>
            {clarifyQuestions.map((q) => (
              <div
                key={q.id}
                className="flex items-start gap-2 border-b border-amber-100 py-2 text-[13px] text-amber-900 last:border-b-0"
              >
                <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-amber-500 text-[11px] text-white">
                  {q.id}
                </span>
                <span dangerouslySetInnerHTML={{__html: q.text}} />
              </div>
            ))}
          </div>
        )}

        {/* Confirm action button */}
        {isAI && confirmAction && (
          <div className="mt-3">
            <Button size="sm" onClick={onConfirm}>
              生成业务确认单
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
