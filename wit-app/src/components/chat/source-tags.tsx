import {
  Code2,
  MessageCircle,
  BookOpen,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import {Fragment} from "react";
import {cn} from "@/lib/utils";

export const SOURCE_TAG_CONFIG: Record<
  string,
  {label: string; className: string; icon: LucideIcon}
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

export const SOURCE_TAG_PATTERN =
  /(\[代码依据\]|\[用户原话\]|\[知识库\]|\[AI推断\])/g;

export function SourceTag({tag}: {tag: string}) {
  const config = SOURCE_TAG_CONFIG[tag];
  if (!config) return <span>{tag}</span>;
  const Icon = config.icon;
  return (
    <span
      className={cn(
        "mx-0.5 inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 align-middle text-[11px] font-semibold leading-none",
        config.className,
      )}
      title={`来源: ${config.label}`}
    >
      <Icon className="h-3 w-3" />
      {config.label}
    </span>
  );
}

export function renderTextWithSourceTags(text: string) {
  const parts = text.split(SOURCE_TAG_PATTERN);
  if (parts.length <= 1) return text;
  return parts.map((part, i) => {
    if (SOURCE_TAG_CONFIG[part]) {
      return <SourceTag key={i} tag={part} />;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}
