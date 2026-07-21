"use client";

import {useState, useEffect} from "react";
import {useParams, useRouter} from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  FileText,
  ImageIcon,
  MessageSquare,
  Eye,
  CheckCircle2,
  Clock,
  Loader2,
  ZoomIn,
  X,
  Paperclip,
  ClipboardList,
  ListChecks,
  History,
  LayoutTemplate,
  ExternalLink,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {ConvergePanel} from "@/components/spec/converge-panel";
import {SpecItemsPanel} from "@/components/spec/spec-items-panel";
import {SpecSnapshotsTimeline} from "@/components/spec/spec-snapshots-timeline";

interface Attachment {
  id: string;
  fileName: string;
  publicUrl: string;
  fileType: string;
  visionAnalysis: string | null;
  createdAt: string;
}

interface LinkedTask {
  id: string;
  title: string;
  status: string;
  requirementId: string | null;
}

interface LinkedPrototype {
  id: string;
  title: string;
  framework: string;
  status: string;
  version: number;
  previewToken: string;
}

const taskStatusLabel: Record<string, string> = {
  pending: "待处理",
  in_progress: "开发中",
  ai_completed: "AI 完成",
  to_test: "待测试",
  testing: "测试中",
  completed: "已完成",
};

interface HistoryEntry {
  id: string;
  action: string;
  changes: Record<string, {from: unknown; to: unknown}> | null;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
}

interface RequirementDetail {
  id: string;
  title: string;
  rawText: string | null;
  status: string;
  createdAt: string;
  projectId: string;
  projectName?: string;
  reqNo: string | null;
  priority: string;
  department: string | null;
  contact: string | null;
  ownerId: string | null;
  ownerName: string | null;
  approvedHours: number | null;
  testDate: string | null;
  releaseDate: string | null;
  history?: HistoryEntry[];
  linkedPrototypes?: LinkedPrototype[];
}

const priorityLabelMap: Record<string, string> = {
  p0: "🔴 P0",
  p1: "🟠 P1",
  p2: "🔵 P2",
  p3: "🟢 P3",
};

const historyFieldLabel: Record<string, string> = {
  reqNo: "需求编号",
  title: "标题",
  rawText: "原始描述",
  status: "状态",
  priority: "优先级",
  department: "归属部门",
  contact: "对接人",
  ownerId: "经办人",
  approvedHours: "核定工时",
  testDate: "计划提测",
  releaseDate: "计划发版",
  prototypeIds: "关联原型",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("zh-CN", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
}

const statusConfig: Record<
  string,
  {label: string; step: number; color: string}
> = {
  draft: {label: "草稿", step: 0, color: "text-slate-500"},
  analyzing: {label: "AI 分析中", step: 2, color: "text-blue-600"},
  clarifying: {label: "待澄清", step: 3, color: "text-amber-600"},
  confirmed: {label: "已确认", step: 4, color: "text-emerald-600"},
  compiled: {label: "已编译", step: 5, color: "text-violet-600"},
};

export default function RequirementDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [req, setReq] = useState<RequirementDetail | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [linkedTasks, setLinkedTasks] = useState<LinkedTask[]>([]);
  const [loading, setLoading] = useState(true);
  /** Lightbox state */
  const [lightbox, setLightbox] = useState<{
    index: number;
    images: Attachment[];
  } | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [reqRes, attRes] = await Promise.all([
          fetch(`/api/requirements/${id}`),
          fetch(`/api/requirements/${id}/attachments`),
        ]);
        const reqData = await reqRes.json();
        const attData = await attRes.json();

        setReq(reqData);
        setHistory(Array.isArray(reqData.history) ? reqData.history : []);
        setAttachments(Array.isArray(attData) ? attData : []);

        // 关联任务（真实数据）：由服务端按 requirementId 限定返回范围
        try {
          const tasksRes = await fetch(
            `/api/tasks?requirementId=${encodeURIComponent(id)}`,
          );
          if (tasksRes.ok) {
            const tasksData = await tasksRes.json();
            const list: LinkedTask[] = Array.isArray(tasksData)
              ? tasksData
              : (tasksData?.tasks ?? []);
            setLinkedTasks(list);
          }
        } catch {
          // ignore — linked tasks optional
        }
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        加载中...
      </div>
    );
  }

  if (!req) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        需求不存在
      </div>
    );
  }

  const status = statusConfig[req.status] ?? statusConfig.draft;
  const imageAttachments = attachments.filter((a) =>
    a.fileType.startsWith("image/"),
  );
  const fileAttachments = attachments.filter(
    (a) => !a.fileType.startsWith("image/"),
  );

  const timelineSteps = [
    {label: "素材上传", desc: `${attachments.length} 个附件`, step: 1},
    {
      label: "视觉解析",
      desc:
        imageAttachments.length > 0
          ? `Qwen-VL 已解析 ${imageAttachments.length} 张图片`
          : "无图片附件",
      step: 1,
    },
    {label: "AI 分析", desc: "DeepSeek-R1 推理", step: 2},
    {label: "交互澄清", desc: "需求对话确认", step: 3},
    {label: "确认输出", desc: "生成开发指令", step: 5},
  ];

  return (
    <div>
      {/* Breadcrumb + Back */}
      <div className="mb-5 flex items-center gap-3">
        <button
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600"
          onClick={() => router.back()}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-xl font-bold">{req.title}</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            {req.projectName && (
              <span className="mr-2 text-slate-500">{req.projectName}</span>
            )}
            创建于{" "}
            {new Date(req.createdAt).toLocaleDateString("zh-CN", {
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {attachments.length > 0 && (
              <span className="ml-2">· 附件：{attachments.length} 个</span>
            )}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
              req.status === "draft"
                ? "bg-slate-100 text-slate-600"
                : req.status === "analyzing"
                  ? "bg-blue-50 text-blue-700"
                  : req.status === "clarifying"
                    ? "bg-amber-50 text-amber-700"
                    : req.status === "confirmed"
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-violet-50 text-violet-700"
            }`}
          >
            {status.label}
          </span>
          <Link href={`/requirements/${id}/chat`}>
            <Button size="sm">
              <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
              进入 AI 对话
            </Button>
          </Link>
          {(req.status === "confirmed" || req.status === "compiled") && (
            <Link href={`/requirements/${id}/output`}>
              <Button size="sm" variant="outline">
                <Eye className="mr-1.5 h-3.5 w-3.5" />
                查看确认单
              </Button>
            </Link>
          )}
        </div>
      </div>

      <div className="flex gap-5">
        {/* Main content */}
        <div className="min-w-0 flex-1 space-y-4">
          {/* Raw description */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
              <FileText className="h-4 w-4 text-blue-500" />
              原始描述
            </div>
            {req.rawText ? (
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-600">
                {req.rawText}
              </p>
            ) : (
              <p className="text-[13px] text-slate-400">（无文字描述）</p>
            )}
          </div>

          {/* Management info (real fields) */}
          {(() => {
            const items = [
              {label: "需求编号", value: req.reqNo ?? "—"},
              {
                label: "优先级",
                value: priorityLabelMap[req.priority] ?? req.priority,
              },
              {label: "经办人", value: req.ownerName ?? "—"},
              {label: "归属部门", value: req.department ?? "—"},
              {label: "对接人", value: req.contact ?? "—"},
              {
                label: "核定工时",
                value:
                  req.approvedHours != null ? `${req.approvedHours}h` : "—",
              },
              {label: "计划提测", value: formatDate(req.testDate)},
              {label: "计划发版", value: formatDate(req.releaseDate)},
            ];
            return (
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
                  <ClipboardList className="h-4 w-4 text-blue-500" />
                  管理信息
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                  {items.map((it) => (
                    <div key={it.label}>
                      <div className="text-[11px] text-slate-400">
                        {it.label}
                      </div>
                      <div className="mt-0.5 text-[13px] font-medium text-slate-700">
                        {it.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Linked prototypes */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
              <LayoutTemplate className="h-4 w-4 text-blue-500" />
              关联原型
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                {req.linkedPrototypes?.length ?? 0}
              </span>
            </div>
            {(req.linkedPrototypes?.length ?? 0) > 0 ? (
              <div className="space-y-2">
                {req.linkedPrototypes!.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5"
                  >
                    <LayoutTemplate className="h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-slate-700">
                        {p.title}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {p.framework} · v{p.version}
                      </div>
                    </div>
                    <a
                      href={`/preview/${p.id}?token=${p.previewToken}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[12px] text-slate-600 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3 w-3" />
                      预览
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-slate-400">
                未关联原型（创建时可在材料步骤选择，或在 chat 中生成原型后回到这里关联）
              </p>
            )}
          </div>

          {/* Change history (real data) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
              <History className="h-4 w-4 text-blue-500" />
              变更历史
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                {history.length}
              </span>
            </div>
            {history.length > 0 ? (
              <div className="space-y-3">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-slate-700">
                        {h.action === "created" ? "创建需求" : "更新字段"}
                        <span className="ml-2 text-slate-400">
                          {h.actorName ?? "系统"}
                        </span>
                      </span>
                      <span className="text-slate-400">
                        {new Date(h.createdAt).toLocaleString("zh-CN", {
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    {h.changes && Object.keys(h.changes).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {Object.entries(h.changes).map(([field, diff]) => (
                          <span
                            key={field}
                            className="rounded bg-white px-2 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-100"
                          >
                            {historyFieldLabel[field] ?? field}
                            {h.action !== "created" && (
                              <>
                                ：
                                <span className="text-slate-400">
                                  {String(diff.from ?? "—")}
                                </span>
                                {" → "}
                                <span className="text-slate-600">
                                  {String(diff.to ?? "—")}
                                </span>
                              </>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-slate-400">暂无变更记录</p>
            )}
          </div>

          {/* Linked tasks (real data) */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
              <ListChecks className="h-4 w-4 text-blue-500" />
              关联任务
              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                {linkedTasks.length}
              </span>
            </div>
            {linkedTasks.length > 0 ? (
              <div className="space-y-2">
                {linkedTasks.map((t) => (
                  <Link
                    key={t.id}
                    href={`/tasks/${t.id}`}
                    className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/50"
                  >
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-700">
                      {t.title}
                    </span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                      {taskStatusLabel[t.status] ?? t.status}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-slate-400">
                暂无关联任务（确认需求并生成看板后，任务会显示在此处）
              </p>
            )}
          </div>

          {(req.status === "compiled" || req.status === "confirmed") && (
            <>
              <SpecItemsPanel requirementId={id} />
              <ConvergePanel requirementId={id} />
              <SpecSnapshotsTimeline requirementId={id} />
            </>
          )}

          {/* Image attachments */}
          {imageAttachments.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
                <ImageIcon className="h-4 w-4 text-blue-500" />
                图片附件
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                  {imageAttachments.length}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {imageAttachments.map((att, i) => (
                  <div
                    key={att.id}
                    className="group relative cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                    onClick={() =>
                      setLightbox({index: i, images: imageAttachments})
                    }
                  >
                    {/* Thumbnail */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={att.publicUrl}
                      alt={att.fileName}
                      className="h-32 w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    {/* Zoom overlay */}
                    <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-200 group-hover:bg-black/30">
                      <ZoomIn className="h-6 w-6 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
                    </div>
                    {/* Filename bar */}
                    <div className="border-t border-slate-100 px-2 py-1.5">
                      <p className="truncate text-[11px] font-medium text-slate-600">
                        {att.fileName}
                      </p>
                      {att.visionAnalysis && (
                        <p className="mt-0.5 truncate text-[10px] text-amber-600">
                          ✦ AI 已解析
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* File attachments */}
          {fileAttachments.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-slate-700">
                <Paperclip className="h-4 w-4 text-blue-500" />
                文件附件
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                  {fileAttachments.length}
                </span>
              </div>
              <div className="space-y-2">
                {fileAttachments.map((att) => {
                  const ext =
                    att.fileName.split(".").pop()?.toUpperCase() ?? "FILE";
                  return (
                    <a
                      key={att.id}
                      href={att.publicUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white text-[10px] font-bold text-blue-500 shadow-sm">
                        {ext}
                      </div>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-700">
                        {att.fileName}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        点击查看 ↗
                      </span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {/* Vision analysis results */}
          {imageAttachments.some((a) => a.visionAnalysis) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
              <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-amber-800">
                <Eye className="h-4 w-4" />
                视觉解析结果（Qwen-VL）
              </div>
              <div className="space-y-3">
                {imageAttachments
                  .filter((a) => a.visionAnalysis)
                  .map((att) => (
                    <div key={att.id}>
                      <p className="mb-1 text-[11px] font-medium text-amber-700">
                        {att.fileName}
                      </p>
                      <p className="text-[13px] leading-relaxed text-amber-900">
                        {att.visionAnalysis}
                      </p>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {attachments.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-[13px] text-slate-400">
              暂无附件
            </div>
          )}
        </div>

        {/* Sidebar — status timeline */}
        <div className="w-56 shrink-0">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-4 text-[12px] font-semibold text-slate-500">
              处理进度
            </p>
            <div className="space-y-0">
              {timelineSteps.map((step, i) => {
                const done = status.step >= step.step;
                const current = status.step === step.step;
                const isLast = i === timelineSteps.length - 1;
                return (
                  <div key={i} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                          done && !current
                            ? "border-emerald-500 bg-emerald-500"
                            : current
                              ? "border-blue-500 bg-blue-50"
                              : "border-slate-200 bg-white"
                        }`}
                      >
                        {done && !current ? (
                          <CheckCircle2 className="h-3 w-3 text-white" />
                        ) : current ? (
                          <Loader2 className="h-3 w-3 animate-spin text-blue-500" />
                        ) : (
                          <Clock className="h-3 w-3 text-slate-300" />
                        )}
                      </div>
                      {!isLast && (
                        <div
                          className={`w-0.5 flex-1 ${done ? "bg-emerald-200" : "bg-slate-100"}`}
                          style={{minHeight: "24px"}}
                        />
                      )}
                    </div>
                    <div className="pb-4">
                      <p
                        className={`text-[12px] font-medium ${
                          current
                            ? "text-blue-600"
                            : done
                              ? "text-slate-700"
                              : "text-slate-400"
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="text-[11px] text-slate-400">{step.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2 space-y-2 border-t border-slate-100 pt-4">
              <Link href={`/requirements/${id}/chat`} className="block">
                <Button size="sm" className="w-full">
                  <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                  进入 AI 对话
                </Button>
              </Link>
              {(req.status === "confirmed" || req.status === "compiled") && (
                <Link href={`/requirements/${id}/output`} className="block">
                  <Button size="sm" variant="outline" className="w-full">
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                    查看确认单
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80"
          onClick={() => setLightbox(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Lightbox header */}
            <div className="flex items-center justify-between border-b border-slate-700 px-4 py-3">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-blue-400" />
                <span className="text-[13px] font-medium text-slate-200">
                  {lightbox.images[lightbox.index].fileName}
                </span>
                {lightbox.images[lightbox.index].visionAnalysis && (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-400">
                    Qwen-VL 已解析
                  </span>
                )}
              </div>
              <button
                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-700 hover:text-white"
                onClick={() => setLightbox(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Lightbox body */}
            <div className="flex min-h-0 flex-1">
              {/* Image */}
              <div className="flex flex-1 items-center justify-center overflow-hidden bg-slate-950 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={lightbox.images[lightbox.index].publicUrl}
                  alt={lightbox.images[lightbox.index].fileName}
                  className="max-h-[60vh] max-w-full rounded object-contain"
                />
              </div>
              {/* Vision analysis panel */}
              {lightbox.images[lightbox.index].visionAnalysis && (
                <div className="w-72 shrink-0 overflow-y-auto border-l border-slate-700 p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-amber-400">
                    <Eye className="h-3.5 w-3.5" />
                    Qwen-VL 视觉解析
                  </div>
                  <p className="text-[13px] leading-relaxed text-slate-300">
                    {lightbox.images[lightbox.index].visionAnalysis}
                  </p>
                </div>
              )}
            </div>

            {/* Lightbox nav */}
            {lightbox.images.length > 1 && (
              <div className="flex items-center justify-center gap-4 border-t border-slate-700 px-4 py-3">
                <button
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-600 text-slate-400 hover:border-slate-400 hover:text-white disabled:opacity-30"
                  disabled={lightbox.index === 0}
                  onClick={() =>
                    setLightbox((lb) =>
                      lb ? {...lb, index: lb.index - 1} : null,
                    )
                  }
                >
                  ‹
                </button>
                <span className="text-[12px] text-slate-400">
                  {lightbox.index + 1} / {lightbox.images.length}
                </span>
                <button
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-600 text-slate-400 hover:border-slate-400 hover:text-white disabled:opacity-30"
                  disabled={lightbox.index === lightbox.images.length - 1}
                  onClick={() =>
                    setLightbox((lb) =>
                      lb ? {...lb, index: lb.index + 1} : null,
                    )
                  }
                >
                  ›
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
