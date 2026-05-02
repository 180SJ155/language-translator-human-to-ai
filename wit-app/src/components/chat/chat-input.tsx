"use client";

import {useState, useRef, useEffect} from "react";
import {Send} from "lucide-react";
import {cn} from "@/lib/utils";

interface ChatInputProps {
  onSend: (message: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

export function ChatInput({onSend, disabled, placeholder}: ChatInputProps) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 120) + "px";
    }
  }, [value]);

  function handleSubmit() {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setValue("");
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }

  return (
    <div className="flex items-end gap-2.5 border-t border-slate-200 px-4 py-3">
      <textarea
        ref={textareaRef}
        className="flex-1 resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-[13px] outline-none transition-colors focus:border-blue-600"
        rows={1}
        placeholder={placeholder || "继续补充需求细节..."}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
      />
      <button
        className={cn(
          "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg transition-colors",
          value.trim() && !disabled
            ? "bg-blue-600 text-white hover:bg-blue-700"
            : "cursor-not-allowed bg-blue-300 text-white",
        )}
        onClick={handleSubmit}
        disabled={!value.trim() || disabled}
      >
        <Send className="h-[18px] w-[18px]" />
      </button>
    </div>
  );
}
