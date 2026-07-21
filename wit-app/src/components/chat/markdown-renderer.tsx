"use client";

import {isValidElement, useState, type ReactNode} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import {visit} from "unist-util-visit";
import type {Root, Element, Text} from "hast";
import "highlight.js/styles/github-dark.css";
import {Check, Copy} from "lucide-react";
import {cn} from "@/lib/utils";
import {SOURCE_TAG_CONFIG, SOURCE_TAG_PATTERN, SourceTag} from "./source-tags";

/**
 * 流式渲染 AI 回复的 markdown。
 *
 * 关键点：
 *   1. 未闭合的 ``` 代码围栏在流式过程中会出现"整段被当代码块高亮"的视觉抖动。
 *      我们在渲染前检测 ``` 数量是否为奇数，是就追加一个 ``` 让它闭合。
 *   2. block code 用自定义 CodeBlock（含复制按钮 + 横向滚动 + 深色背景），
 *      inline code 用浅色胶囊。
 *   3. 表格包 overflow-x-auto，链接强制新开页签。
 *   4. 源标签 [代码依据] / [用户原话] / [知识库] / [AI推断] 通过 rehype plugin
 *      在 hast 层就地替换成 SourceTag，不会破坏 markdown 结构。
 *   5. 不引入 tailwind typography 插件（项目未装），手写 prose 样式。
 */

function closeUnclosedFences(text: string): string {
  const fenceMatches = text.match(/```/g) || [];
  if (fenceMatches.length % 2 === 1) {
    return text + "\n```";
  }
  return text;
}

/**
 * Rehype plugin：把 text node 里的 [代码依据] 等源标签替换成
 * <span class="source-tag-marker" data-tag="..."> 元素，
 * 再由 components.span 转成 React 的 SourceTag 组件。
 */
function rehypeSourceTags() {
  return (tree: Root) => {
    visit(tree, "text", (node: Text, index, parent) => {
      if (!parent || index == null) return;
      const value = node.value;
      if (!value) return;
      // 重置 lastIndex（global regex 复用安全）
      SOURCE_TAG_PATTERN.lastIndex = 0;
      if (!SOURCE_TAG_PATTERN.test(value)) return;

      const parts = value.split(SOURCE_TAG_PATTERN);
      const newNodes: Array<Text | Element> = [];
      for (const part of parts) {
        if (!part) continue;
        if (SOURCE_TAG_CONFIG[part]) {
          newNodes.push({
            type: "element",
            tagName: "span",
            properties: {className: ["source-tag-marker"], dataTag: part},
            children: [{type: "text", value: part}],
          });
        } else {
          newNodes.push({type: "text", value: part});
        }
      }
      parent.children.splice(index, 1, ...newNodes);
    });
  };
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const lang = /language-(\w+)/.exec(className || "")?.[1];
  const raw = stringify(children).replace(/\n$/, "");

  async function copy() {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 非 https / 旧浏览器：静默
    }
  }

  return (
    <div className="group my-3 overflow-hidden rounded-md border border-slate-700/40 bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-slate-700/60 px-3 py-1.5">
        <span className="font-mono text-[11px] uppercase tracking-wide text-slate-400">
          {lang || "text"}
        </span>
        <button
          type="button"
          onClick={copy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-400 transition-colors hover:bg-slate-700/40 hover:text-slate-100"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" />
              已复制
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              复制
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[12px] leading-[1.55]">
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

function stringify(node: ReactNode): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(stringify).join("");
  if (isValidElement(node)) {
    const props = node.props as {children?: ReactNode};
    return stringify(props.children);
  }
  return "";
}

export function MarkdownRenderer({content}: {content: string}) {
  const safe = closeUnclosedFences(content);
  return (
    <div
      className={cn(
        "markdown-body text-[13px] leading-relaxed text-slate-800",
        "[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
        "[&_h1]:mt-3 [&_h1]:mb-2 [&_h1]:text-[17px] [&_h1]:font-semibold",
        "[&_h2]:mt-3 [&_h2]:mb-2 [&_h2]:text-[15px] [&_h2]:font-semibold",
        "[&_h3]:mt-2.5 [&_h3]:mb-1.5 [&_h3]:text-[14px] [&_h3]:font-semibold",
        "[&_h4]:mt-2 [&_h4]:mb-1 [&_h4]:text-[13px] [&_h4]:font-semibold",
        "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5",
        "[&_li]:my-0.5 [&_li]:marker:text-slate-400",
        "[&_blockquote]:my-2 [&_blockquote]:border-l-[3px] [&_blockquote]:border-slate-300 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600",
        "[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_table]:text-[12.5px]",
        "[&_th]:border [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold",
        "[&_td]:border [&_td]:border-slate-200 [&_td]:px-2.5 [&_td]:py-1.5",
        "[&_hr]:my-3 [&_hr]:border-slate-200",
        "[&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[12.5px] [&_code]:text-pink-600",
        "[&_a]:text-blue-600 [&_a]:underline hover:[&_a]:text-blue-700",
        "[&_strong]:font-semibold [&_strong]:text-slate-900",
        "[&_em]:italic",
        "[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-inherit [&_pre_code]:font-mono",
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          rehypeSourceTags,
          [rehypeHighlight, {detect: true, ignoreMissing: true}],
        ]}
        components={{
          pre: ({children}) => {
            const child = Array.isArray(children) ? children[0] : children;
            if (isValidElement(child)) {
              const props = child.props as {
                className?: string;
                children?: ReactNode;
              };
              return (
                <CodeBlock className={props.className}>
                  {props.children}
                </CodeBlock>
              );
            }
            return <pre>{children}</pre>;
          },
          a: ({href, children}) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          table: ({children}) => (
            <div className="my-3 overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full border-collapse text-[12.5px]">
                {children}
              </table>
            </div>
          ),
          span: ({children, ...rest}) => {
            const dataTag = (rest as {dataTag?: string}).dataTag;
            if (dataTag && SOURCE_TAG_CONFIG[dataTag]) {
              return <SourceTag tag={dataTag} />;
            }
            return <span>{children}</span>;
          },
        }}
      >
        {safe}
      </ReactMarkdown>
    </div>
  );
}
