"use client";

import {useRef, useEffect} from "react";
import {
  ChatMessage,
  type ChatMessageProps,
  type ClarifyAnswer,
} from "./chat-message";
import {ChatInput} from "./chat-input";

interface ThinkingIndicatorProps {
  visible: boolean;
}

function ThinkingIndicator({visible}: ThinkingIndicatorProps) {
  if (!visible) return null;
  return (
    <div
      className="flex items-center gap-2.5 self-start"
      style={{maxWidth: "90%"}}
    >
      <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-blue-50 text-sm font-semibold text-blue-600">
        AI
      </div>
      <div className="rounded-xl rounded-tl-sm border border-slate-200 bg-slate-50 px-4 py-3">
        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <span className="italic">AI 正在思考中</span>
          <span className="flex gap-0.5">
            <span className="inline-block h-1 w-1 animate-bounce rounded-full bg-slate-400" />
            <span
              className="inline-block h-1 w-1 animate-bounce rounded-full bg-slate-400"
              style={{animationDelay: "0.2s"}}
            />
            <span
              className="inline-block h-1 w-1 animate-bounce rounded-full bg-slate-400"
              style={{animationDelay: "0.4s"}}
            />
          </span>
        </div>
      </div>
    </div>
  );
}

export interface ChatContainerProps {
  messages: ChatMessageProps[];
  isThinking: boolean;
  onSend: (message: string, attachmentIds?: string[]) => void;
  onConfirm?: () => void;
  /** 用户在最后一条澄清卡片上批量提交作答时触发 */
  onAnswer?: (answers: ClarifyAnswer[]) => void;
  /** 是否正在处理批量作答（true 时禁用卡片交互） */
  answering?: boolean;
  inputDisabled?: boolean;
  headerTitle?: string;
  headerStatus?: string;
  /** 所属需求 ID，传给 ChatInput 用于附件上传 */
  requirementId: string;
}

export function ChatContainer({
  messages,
  isThinking,
  onSend,
  onConfirm,
  onAnswer,
  answering,
  inputDisabled,
  headerTitle,
  headerStatus,
  requirementId,
}: ChatContainerProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({behavior: "smooth"});
  }, [messages, isThinking]);

  // 只在最后一条 AI 消息上挂 onAnswer，避免历史卡片被重复提交
  const lastAssistantIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  })();

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <span className="text-sm font-semibold">
          {headerTitle || "AI 对话"}
        </span>
        {headerStatus && (
          <span className="flex items-center gap-1 text-xs text-emerald-500">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            {headerStatus}
          </span>
        )}
      </div>

      {/* Messages */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        {messages.map((msg, i) => (
          <ChatMessage
            key={i}
            {...msg}
            onConfirm={onConfirm}
            onAnswer={i === lastAssistantIdx ? onAnswer : undefined}
            answering={answering}
          />
        ))}
        <ThinkingIndicator visible={isThinking} />
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <ChatInput
        onSend={onSend}
        disabled={inputDisabled || isThinking}
        requirementId={requirementId}
      />
    </div>
  );
}
