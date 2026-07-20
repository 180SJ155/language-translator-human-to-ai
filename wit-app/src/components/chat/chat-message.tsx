"use client";

import {cn} from "@/lib/utils";
import {
  CircleAlert,
  Code2,
  MessageCircle,
  BookOpen,
  Sparkles,
  HelpCircle,
  AlertTriangle,
  Settings2,
  Check,
  Pencil,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Fragment, useMemo, useState} from "react";

export type ClarifyCategory = "business" | "edgeCase" | "techChoice";

export interface ClarifyOption {
  label: string;
  value: string;
  recommended?: boolean;
}

export interface ClarifyQuestion {
  id: number;
  text: string;
  category?: ClarifyCategory;
  options?: ClarifyOption[];
  allowOther?: boolean;
}

/** 一条问题的作答结果。optionValue 与 otherText 互斥：选了"其他"用 otherText。 */
export interface ClarifyAnswer {
  question: ClarifyQuestion;
  option?: ClarifyOption;
  otherText?: string;
}

const CATEGORY_CONFIG: Record<
  ClarifyCategory,
  {
    label: string;
    icon: typeof HelpCircle;
    badge: string;
    rowBorder: string;
    bullet: string;
    text: string;
  }
> = {
  business: {
    label: "业务歧义",
    icon: HelpCircle,
    badge: "text-amber-800",
    rowBorder: "border-amber-100",
    bullet: "bg-amber-500",
    text: "text-amber-900",
  },
  edgeCase: {
    label: "边界与异常",
    icon: AlertTriangle,
    badge: "text-rose-800",
    rowBorder: "border-rose-100",
    bullet: "bg-rose-500",
    text: "text-rose-900",
  },
  techChoice: {
    label: "技术选择",
    icon: Settings2,
    badge: "text-indigo-800",
    rowBorder: "border-indigo-100",
    bullet: "bg-indigo-500",
    text: "text-indigo-900",
  },
};

export interface ChatMessageProps {
  role: "assistant" | "user";
  content: string;
  thinkingStatus?: string;
  clarifyQuestions?: ClarifyQuestion[];
  /** When true, renders a '生成业务确认单' button that calls onConfirm */
  confirmAction?: boolean;
  /** 用户提交批量作答时触发；仅最后一条 AI 消息的卡片会渲染提交按钮 */
  onAnswer?: (answers: ClarifyAnswer[]) => void;
  /** 提交流程进行中（前端 → /api/chat），用于禁用按钮 */
  answering?: boolean;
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
  onAnswer,
  answering,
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
          <ClarifyQuestionsCard
            questions={clarifyQuestions}
            onAnswer={onAnswer}
            answering={answering}
          />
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

const CATEGORY_ORDER: ClarifyCategory[] = ["business", "edgeCase", "techChoice"];

type CategoryCfg = (typeof CATEGORY_CONFIG)[ClarifyCategory];

type Selection =
  | {type: "option"; optionIndex: number}
  | {type: "other"; text: string};

interface ClarifyQuestionsCardProps {
  questions: ClarifyQuestion[];
  onAnswer?: (answers: ClarifyAnswer[]) => void;
  answering?: boolean;
}

function ClarifyQuestionsCard({
  questions,
  onAnswer,
  answering,
}: ClarifyQuestionsCardProps) {
  const [selections, setSelections] = useState<Record<number, Selection>>({});
  const [submitted, setSubmitted] = useState(false);

  const groups = useMemo(() => {
    const map: Record<ClarifyCategory, ClarifyQuestion[]> = {
      business: [],
      edgeCase: [],
      techChoice: [],
    };
    for (const q of questions) {
      const cat = q.category && CATEGORY_CONFIG[q.category] ? q.category : "business";
      map[cat].push({...q, category: cat});
    }
    return CATEGORY_ORDER.filter((c) => map[c].length > 0).map((c) => ({
      category: c,
      items: map[c],
    }));
  }, [questions]);

  const answeredCount = questions.filter((q) => {
    const sel = selections[q.id];
    if (!sel) return false;
    return sel.type === "option" || sel.text.trim().length > 0;
  }).length;
  const total = questions.length;
  const isLocked = submitted || answering || !onAnswer;
  const canSubmit = !isLocked && answeredCount > 0;

  function selectOption(qId: number, optionIndex: number) {
    if (isLocked) return;
    setSelections((prev) => ({...prev, [qId]: {type: "option", optionIndex}}));
  }

  function selectOther(qId: number) {
    if (isLocked) return;
    setSelections((prev) => ({
      ...prev,
      [qId]:
        prev[qId]?.type === "other"
          ? prev[qId]
          : {type: "other", text: ""},
    }));
  }

  function setOtherText(qId: number, text: string) {
    if (isLocked) return;
    setSelections((prev) => ({...prev, [qId]: {type: "other", text}}));
  }

  function handleSubmit() {
    if (!canSubmit || !onAnswer) return;
    const answers: ClarifyAnswer[] = [];
    for (const q of questions) {
      const sel = selections[q.id];
      if (!sel) continue;
      if (sel.type === "option") {
        const opt = q.options?.[sel.optionIndex];
        if (opt) answers.push({question: q, option: opt});
      } else {
        const text = sel.text.trim();
        if (text) answers.push({question: q, otherText: text});
      }
    }
    if (answers.length === 0) return;
    setSubmitted(true);
    onAnswer(answers);
  }

  return (
    <div className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5">
      <div className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-amber-800">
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
        <span className="ml-auto text-[11px] font-normal opacity-70">
          已答 {answeredCount}/{total}
        </span>
      </div>

      <div className="flex flex-col gap-4">
        {groups.map(({category, items}) => {
          const cfg = CATEGORY_CONFIG[category];
          const Icon = cfg.icon;
          return (
            <div key={category}>
              <div
                className={`mb-2 flex items-center gap-1.5 text-[12px] font-semibold ${cfg.badge}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {cfg.label}
              </div>
              <div className="flex flex-col gap-2.5">
                {items.map((q, i) => (
                  <QuestionItem
                    key={q.id ?? i}
                    question={q}
                    index={i + 1}
                    cfg={cfg}
                    selection={selections[q.id]}
                    locked={isLocked}
                    onSelectOption={(idx) => selectOption(q.id, idx)}
                    onSelectOther={() => selectOther(q.id)}
                    onOtherTextChange={(t) => setOtherText(q.id, t)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {onAnswer && (
        <div className="mt-3.5 flex justify-end border-t border-amber-200 pt-3">
          <Button
            size="sm"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className={submitted ? "opacity-70" : ""}
          >
            {submitted ? (
              <>
                <Check className="mr-1 h-3.5 w-3.5" />已提交
              </>
            ) : answering ? (
              "提交中..."
            ) : (
              `提交答案（${answeredCount}/${total}）`
            )}
          </Button>
        </div>
      )}
    </div>
  );
}

interface QuestionItemProps {
  question: ClarifyQuestion;
  index: number;
  cfg: CategoryCfg;
  selection?: Selection;
  locked: boolean;
  onSelectOption: (optionIndex: number) => void;
  onSelectOther: () => void;
  onOtherTextChange: (text: string) => void;
}

function QuestionItem({
  question,
  index,
  cfg,
  selection,
  locked,
  onSelectOption,
  onSelectOther,
  onOtherTextChange,
}: QuestionItemProps) {
  const allowOther = question.allowOther !== false;
  const hasOptions = !!question.options && question.options.length > 0;
  const otherSelected = selection?.type === "other";
  const otherText = otherSelected ? selection.text : "";
  const isAnswered =
    !!selection &&
    (selection.type === "option" || selection.text.trim().length > 0);

  return (
    <div
      className={cn(
        "rounded-lg border bg-white p-3",
        isAnswered ? "border-emerald-200" : "border-slate-200",
      )}
    >
      <div className="mb-2 flex items-start gap-2 text-[13px] text-slate-800">
        <span
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${cfg.bullet} text-[11px] text-white`}
        >
          {index}
        </span>
        <span className="flex-1">{question.text}</span>
        {isAnswered && <Check className="mt-0.5 h-4 w-4 text-emerald-500" />}
      </div>

      {hasOptions ? (
        <div className="flex flex-wrap gap-1.5 pl-7">
          {question.options!.map((opt, i) => {
            const selected =
              selection?.type === "option" && selection.optionIndex === i;
            return (
              <button
                key={i}
                type="button"
                disabled={locked}
                onClick={() => onSelectOption(i)}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                  selected
                    ? "border-blue-600 bg-blue-600 text-white"
                    : opt.recommended
                      ? "border-amber-300 bg-amber-50 text-amber-800 hover:border-amber-400 hover:bg-amber-100"
                      : "border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50",
                  locked && "cursor-not-allowed opacity-60",
                )}
              >
                {opt.label}
                {opt.recommended && (
                  <span
                    className={cn(
                      "ml-1 inline-flex items-center gap-0.5 rounded px-1 py-0 text-[10px] font-semibold",
                      selected
                        ? "bg-white/20 text-white"
                        : "bg-amber-200 text-amber-800",
                    )}
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    推荐
                  </span>
                )}
                {selected && <Check className="ml-1 inline h-3 w-3" />}
              </button>
            );
          })}
          {allowOther && (
            <button
              type="button"
              disabled={locked}
              onClick={onSelectOther}
              className={cn(
                "rounded-md border px-2.5 py-1 text-[12px] transition-colors",
                otherSelected
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50",
                locked && "cursor-not-allowed opacity-60",
              )}
            >
              <Pencil className="mr-0.5 inline h-3 w-3" />
              其他
            </button>
          )}
        </div>
      ) : (
        allowOther && (
          <div className="pl-7">
            <textarea
              disabled={locked}
              value={otherText}
              onChange={(e) => onOtherTextChange(e.target.value)}
              placeholder="请输入你的回答..."
              className="min-h-15 w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-500"
            />
          </div>
        )
      )}

      {otherSelected && hasOptions && (
        <div className="mt-2 pl-7">
          <textarea
            disabled={locked}
            value={otherText}
            onChange={(e) => onOtherTextChange(e.target.value)}
            placeholder="请描述你的回答..."
            className="min-h-15 w-full resize-y rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] outline-none focus:border-blue-500"
          />
        </div>
      )}
    </div>
  );
}
