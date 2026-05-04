"use client";

import {useState, useRef, useEffect} from "react";
import {Send, Paperclip, X, Loader2, AlertCircle} from "lucide-react";
import {cn} from "@/lib/utils";

interface PendingAttachment {
  localFile: File;
  attachmentId?: string;
  publicUrl?: string;
  /** 上传+解析中 */
  loading: boolean;
  /** 错误信息 */
  error?: string;
  /** 错误类型 */
  errorKind?: "config" | "network" | "model" | "system";
}

interface ChatInputProps {
  onSend: (message: string, attachmentIds?: string[]) => void;
  disabled?: boolean;
  placeholder?: string;
  /** 所属的需求 ID，上传附件时需要 */
  requirementId: string;
}

export function ChatInput({
  onSend,
  disabled,
  placeholder,
  requirementId,
}: ChatInputProps) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 120) + "px";
    }
  }, [value]);

  function handleSubmit() {
    const trimmed = value.trim();
    const hasAttachments = attachments.some((a) => a.attachmentId);
    if ((!trimmed && !hasAttachments) || disabled) return;

    const attachmentIds = attachments
      .filter((a) => a.attachmentId)
      .map((a) => a.attachmentId!);

    onSend(trimmed, attachmentIds.length > 0 ? attachmentIds : undefined);
    setValue("");
    setAttachments([]);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;

    // Add optimistic entries
    const newEntries: PendingAttachment[] = files.map((f) => ({
      localFile: f,
      loading: true,
    }));
    setAttachments((prev) => [...prev, ...newEntries]);

    await Promise.all(
      files.map(async (file) => {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("requirementId", requirementId);

        try {
          const res = await fetch("/api/attachments/upload", {
            method: "POST",
            body: fd,
          });
          const data = await res.json();

          if (!res.ok) {
            const kind = (data.kind ??
              "system") as PendingAttachment["errorKind"];
            const msg =
              kind === "config"
                ? `⚙️ 配置错误：${data.error}`
                : `❌ 上传失败：${data.error}`;
            setAttachments((prev) =>
              prev.map((a) =>
                a.localFile === file
                  ? {...a, loading: false, error: msg, errorKind: kind}
                  : a,
              ),
            );
            return;
          }

          setAttachments((prev) =>
            prev.map((a) =>
              a.localFile === file
                ? {
                    ...a,
                    loading: false,
                    attachmentId: data.id,
                    publicUrl: data.publicUrl,
                    // visionWarning 不阻断发送，仅记录
                    ...(data.visionWarning && {
                      error:
                        data.visionWarning.kind === "config"
                          ? `⚙️ 视觉解析配置错误：${data.visionWarning.error}`
                          : `⚠️ 视觉解析失败：${data.visionWarning.error}`,
                      errorKind: data.visionWarning
                        .kind as PendingAttachment["errorKind"],
                    }),
                  }
                : a,
            ),
          );
        } catch {
          setAttachments((prev) =>
            prev.map((a) =>
              a.localFile === file
                ? {
                    ...a,
                    loading: false,
                    error: "❌ 网络错误，上传请求失败",
                    errorKind: "network",
                  }
                : a,
            ),
          );
        }
      }),
    );
  }

  function removeAttachment(index: number) {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }

  const canSend =
    !disabled &&
    !attachments.some((a) => a.loading) &&
    (value.trim() !== "" || attachments.some((a) => a.attachmentId));

  return (
    <div className="border-t border-slate-200 px-4 py-3">
      {/* Attachment pills */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((a, i) => (
            <div
              key={i}
              className={cn(
                "flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[12px]",
                a.loading
                  ? "border-blue-200 bg-blue-50 text-blue-600"
                  : a.error && !a.attachmentId
                    ? "border-red-200 bg-red-50 text-red-600"
                    : a.error
                      ? "border-amber-200 bg-amber-50 text-amber-700"
                      : "border-slate-200 bg-slate-50 text-slate-600",
              )}
              title={a.error ?? a.localFile.name}
            >
              {a.loading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : a.error && !a.attachmentId ? (
                <AlertCircle className="h-3 w-3 shrink-0" />
              ) : // eslint-disable-next-line @next/next/no-img-element
              a.publicUrl && a.localFile.type.startsWith("image/") ? (
                <img
                  src={a.publicUrl}
                  alt=""
                  className="h-5 w-5 rounded object-cover"
                />
              ) : (
                <Paperclip className="h-3 w-3 shrink-0" />
              )}
              <span className="max-w-30 truncate">
                {a.loading ? "上传中..." : a.localFile.name}
              </span>
              <button
                className="ml-0.5 text-current opacity-60 hover:opacity-100"
                onClick={() => removeAttachment(i)}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2">
        {/* Attachment button */}
        <button
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled}
          title="上传附件（图片/PDF/Word/Excel/HTML/Markdown），AI 将自动解析内容"
        >
          <Paperclip className="h-4.5 w-4.5" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          multiple
          accept="image/*,.pdf,.doc,.docx,.xlsx,.xls,.html,.htm,.md,.markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/html,text/markdown"
          onChange={handleFileChange}
        />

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
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors",
            canSend
              ? "bg-blue-600 text-white hover:bg-blue-700"
              : "cursor-not-allowed bg-blue-300 text-white",
          )}
          onClick={handleSubmit}
          disabled={!canSend}
        >
          <Send className="h-4.5 w-4.5" />
        </button>
      </div>
    </div>
  );
}
