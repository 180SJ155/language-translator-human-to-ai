"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface BusinessSummaryProps {
  content: string;
}

export function BusinessSummary({content}: BusinessSummaryProps) {
  return (
    <div className="prose prose-sm max-w-none text-slate-700 leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h3: ({children}) => (
            <h3 className="mt-4 mb-2 text-[15px] font-semibold text-slate-900 first:mt-0">
              {children}
            </h3>
          ),
          ul: ({children}) => (
            <ul className="my-1.5 list-disc pl-5">{children}</ul>
          ),
          li: ({children}) => <li className="mb-1 text-[13px]">{children}</li>,
          p: ({children}) => (
            <p className="mb-2 text-[13px] leading-relaxed">{children}</p>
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
    </div>
  );
}
