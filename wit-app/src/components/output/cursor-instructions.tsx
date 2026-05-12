"use client";

import {useState} from "react";
import {Copy, Check} from "lucide-react";
import {copyToClipboard} from "@/lib/utils";

export interface InstructionTask {
  id: string;
  title: string;
  tag?: string;
  tagColor?: string;
  content: string;
}

interface CursorInstructionsProps {
  tasks: InstructionTask[];
  onCopyAll?: () => void;
}

function CopyButton({text}: {text: string}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await copyToClipboard(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      className="flex items-center gap-1 text-[11px] text-blue-300 transition-colors hover:text-blue-200"
      onClick={handleCopy}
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
  );
}

export function CursorInstructions({
  tasks,
  onCopyAll,
}: CursorInstructionsProps) {
  const [allCopied, setAllCopied] = useState(false);

  async function handleCopyAll() {
    const allText = tasks.map((t) => t.content).join("\n\n---\n\n");
    await copyToClipboard(allText);
    setAllCopied(true);
    setTimeout(() => setAllCopied(false), 2000);
    onCopyAll?.();
  }

  return (
    <div>
      {/* Copy All Button */}
      <div className="mb-1 flex">
        <button
          className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700"
          onClick={handleCopyAll}
        >
          {allCopied ? (
            <>
              <Check className="h-3 w-3" />
              已复制全部
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              一键复制全部
            </>
          )}
        </button>
      </div>

      {/* Task blocks */}
      {tasks.map((task) => (
        <div
          key={task.id}
          className="mb-4 overflow-hidden rounded-lg bg-slate-900"
        >
          <div className="flex items-center justify-between bg-slate-800 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-200">
                {task.title}
              </span>
              {task.tag && (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: task.tagColor || "#DBEAFE",
                    color: task.tagColor ? "#000" : "#1D4ED8",
                  }}
                >
                  {task.tag}
                </span>
              )}
            </div>
            <CopyButton text={task.content} />
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-300">
            {task.content}
          </pre>
        </div>
      ))}
    </div>
  );
}
