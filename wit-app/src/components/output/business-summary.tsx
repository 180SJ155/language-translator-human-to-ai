"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {Fragment} from "react";
import {Code2, MessageCircle, BookOpen, Sparkles} from "lucide-react";

interface BusinessSummaryProps {
  content: string;
}

const SOURCE_TAG_CONFIG: Record<
  string,
  {label: string; className: string; icon: typeof Code2}
> = {
  "[代码依据]": {
    label: "代码依据",
    className: "bg-violet-100 text-violet-700 border-violet-200",
    icon: Code2,
  },
  "[用户原话]": {
    label: "用户原话",
    className: "bg-blue-100 text-blue-700 border-blue-200",
    icon: MessageCircle,
  },
  "[知识库]": {
    label: "知识库",
    className: "bg-emerald-100 text-emerald-700 border-emerald-200",
    icon: BookOpen,
  },
  "[AI推断]": {
    label: "AI推断",
    className: "bg-amber-100 text-amber-700 border-amber-200",
    icon: Sparkles,
  },
};

const SOURCE_TAG_PATTERN = /(\[代码依据\]|\[用户原话\]|\[知识库\]|\[AI推断\])/g;

function renderTextWithSourceTags(text: string) {
  const parts = text.split(SOURCE_TAG_PATTERN);
  if (parts.length <= 1) return text;

  return parts.map((part, i) => {
    const config = SOURCE_TAG_CONFIG[part];
    if (config) {
      const Icon = config.icon;
      return (
        <span
          key={i}
          className={`mx-0.5 inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-none align-middle cursor-default ${config.className}`}
          title={`来源: ${config.label}`}
        >
          <Icon className="h-2.5 w-2.5" />
          {config.label}
        </span>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function processChildren(children: React.ReactNode): React.ReactNode {
  if (typeof children === "string") {
    return renderTextWithSourceTags(children);
  }
  if (Array.isArray(children)) {
    return children.map((child, i) => (
      <Fragment key={i}>{processChildren(child)}</Fragment>
    ));
  }
  return children;
}

export function BusinessSummary({content}: BusinessSummaryProps) {
  return (
    <div className="prose prose-sm max-w-none text-slate-700 leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h3: ({children}) => (
            <h3 className="mt-4 mb-2 text-[15px] font-semibold text-slate-900 first:mt-0">
              {processChildren(children)}
            </h3>
          ),
          ul: ({children}) => (
            <ul className="my-1.5 list-disc pl-5">{children}</ul>
          ),
          li: ({children}) => (
            <li className="mb-1 text-[13px]">{processChildren(children)}</li>
          ),
          p: ({children}) => (
            <p className="mb-2 text-[13px] leading-relaxed">
              {processChildren(children)}
            </p>
          ),
          code: ({children}) => (
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
              {children}
            </code>
          ),
        }}
      >
        {content}
      </ReactMarkdown>

      {/* Pending confirmation items warning */}
      {content.includes("[AI推断]") && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-amber-700">
            <Sparkles className="h-4 w-4" />
            部分结论为 AI 推断，标记为「AI推断」的内容建议与产品经理确认后再确认业务逻辑
          </div>
        </div>
      )}
    </div>
  );
}
