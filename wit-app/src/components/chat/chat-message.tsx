"use client";

import {cn} from "@/lib/utils";
import {CircleAlert} from "lucide-react";
import {Button} from "@/components/ui/button";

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

export function ChatMessage({
  role,
  content,
  thinkingStatus,
  clarifyQuestions,
  confirmAction,
  onConfirm,
}: ChatMessageProps & {onConfirm?: () => void}) {
  const isAI = role === "assistant";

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

        {/* Message content */}
        <div className="whitespace-pre-wrap">{content}</div>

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
