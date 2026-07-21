"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Pencil, X } from "lucide-react";

/**
 * 行内可编辑文本：默认显示 value + hover 时的铅笔按钮，
 * 点击进入编辑态（input 或 textarea），Enter/✓ 保存、Esc/✗ 取消。
 *
 * - 多行模式下 textarea，Shift+Enter 换行，Ctrl/Cmd+Enter 提交
 * - 保存时调用 onSave(newText)；抛错则保持编辑态
 */
export function EditableText({
  value,
  onSave,
  multiline = false,
  placeholder = "（未填写）",
  emptyPlaceholder = "点击编辑",
  maxLength,
  inputClassName,
  displayClassName,
  showEditOnHover = true,
  disabled = false,
}: {
  value: string;
  onSave: (next: string) => Promise<void> | void;
  multiline?: boolean;
  placeholder?: string;
  emptyPlaceholder?: string;
  maxLength?: number;
  inputClassName?: string;
  displayClassName?: string;
  showEditOnHover?: boolean;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) {
      setDraft(value);
      // focus 在下一个 tick，确保 DOM 已挂载
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
    // 仅在 editing 状态切换时触发；value 在编辑期间变化（如轮询）不应覆盖 draft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  async function commit() {
    const next = draft.trim();
    if (next === value) {
      setEditing(false);
      return;
    }
    if (!next && !multiline) {
      // 单行模式下不允许清空（保持原值）
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    setDraft(value);
    setEditing(false);
  }

  if (editing) {
    const commitBtn = (
      <button
        type="button"
        onClick={() => void commit()}
        disabled={saving}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
        title="保存（Ctrl/⌘+Enter）"
      >
        <Check className="h-3 w-3" />
      </button>
    );
    const cancelBtn = (
      <button
        type="button"
        onClick={cancel}
        disabled={saving}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-200 text-slate-600 hover:bg-slate-300 disabled:opacity-50"
        title="取消（Esc）"
      >
        <X className="h-3 w-3" />
      </button>
    );

    if (multiline) {
      return (
        <div className="flex flex-col gap-1">
          <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                cancel();
              } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void commit();
              }
            }}
            maxLength={maxLength}
            rows={2}
            disabled={saving}
            className={
              inputClassName ??
              "w-full resize-y rounded-md border border-blue-300 px-2 py-1.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            }
            placeholder={placeholder}
          />
          <div className="flex justify-end gap-1">{commitBtn}{cancelBtn}</div>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1">
        <input
          ref={inputRef as React.RefObject<HTMLInputElement>}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          maxLength={maxLength}
          disabled={saving}
          className={
            (inputClassName ??
              "w-full rounded-md border border-blue-300 px-2 py-1 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10") +
            " min-w-0 flex-1"
          }
          placeholder={placeholder}
        />
        {commitBtn}
        {cancelBtn}
      </div>
    );
  }

  const isEmpty = !value || value.trim() === "";

  return (
    <div
      className={`group/edit flex items-start gap-1 ${
        disabled ? "" : "cursor-text"
      }`}
      onClick={disabled ? undefined : () => setEditing(true)}
    >
      <div className={displayClassName ?? "min-w-0 flex-1"}>
        {isEmpty ? (
          <span className="text-slate-300 italic">{emptyPlaceholder}</span>
        ) : (
          value
        )}
      </div>
      {!disabled && showEditOnHover && (
        <button
          type="button"
          className="mt-0.5 shrink-0 text-slate-300 opacity-0 transition-opacity hover:text-slate-600 group-hover/edit:opacity-100"
          title="编辑"
          onClick={(e) => {
            e.stopPropagation();
            setEditing(true);
          }}
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
