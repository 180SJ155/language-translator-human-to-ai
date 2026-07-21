"use client";

import {useState, useEffect} from "react";
import {useRouter} from "next/navigation";
import {
  Upload,
  X,
  Search,
  FileText,
  Sparkles,
  ClipboardList,
  CheckCircle2,
  LayoutTemplate,
  ChevronDown,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Steps} from "@/components/ui/steps";

interface ProjectOption {
  id: string;
  name: string;
  description: string | null;
}

interface MemberOption {
  id: string;
  username: string;
}

interface PrototypeOption {
  id: string;
  title: string;
  description: string | null;
  framework: string;
  version: number;
  status: string;
  projectId: string | null;
}

const WIZARD_STEPS = [
  {label: "需求材料", desc: "项目 / 标题 / 附件"},
  {label: "AI 研判", desc: "分析范围预览"},
  {label: "管理信息", desc: "PM 维度补充"},
  {label: "确认提交", desc: "核对并启动"},
];

const PRIORITY_OPTIONS = [
  {value: "p0", label: "🔴 P0"},
  {value: "p1", label: "🟠 P1"},
  {value: "p2", label: "🔵 P2"},
  {value: "p3", label: "🟢 P3"},
];

const DEPARTMENTS = [
  "客户运营部",
  "合同法务部",
  "人力资源部",
  "供应链管理部",
  "财务结算部",
];

export default function NewRequirementPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectOption | null>(
    null,
  );
  const [projectSearch, setProjectSearch] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [title, setTitle] = useState("");
  const [rawText, setRawText] = useState("");
  /** 待上传的本地文件列表（提交时才上传） */
  const [localFiles, setLocalFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // 管理信息（PM 维度，随需求持久化）
  const [priority, setPriority] = useState("p2");
  const [ownerId, setOwnerId] = useState("");
  const [department, setDepartment] = useState("");
  const [contact, setContact] = useState("");
  const [approvedHours, setApprovedHours] = useState("");
  const [testDate, setTestDate] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [availablePrototypes, setAvailablePrototypes] = useState<
    PrototypeOption[]
  >([]);
  const [selectedPrototypeIds, setSelectedPrototypeIds] = useState<string[]>(
    [],
  );

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then(setProjects)
      .catch(() => {});
  }, []);

  // 选定项目后加载其成员，作为经办人候选；切换项目时清空已选经办人
  useEffect(() => {
    const pid = selectedProject?.id;
    let active = true;
    const load = pid
      ? fetch(`/api/projects/${pid}/members`).then((r) =>
          r.ok ? r.json() : {members: []},
        )
      : Promise.resolve({members: []});
    load
      .then((data: {members?: MemberOption[]}) => {
        if (!active) return;
        setMembers(Array.isArray(data.members) ? data.members : []);
        setOwnerId("");
      })
      .catch(() => {
        if (active) setMembers([]);
      });
    return () => {
      active = false;
    };
  }, [selectedProject]);

  // 选定项目后加载可用原型：当前项目的 + 未关联项目的（通用），都仅 ready
  useEffect(() => {
    const pid = selectedProject?.id;
    let active = true;
    const load = pid
      ? Promise.all([
          fetch(
            `/api/prototypes?projectId=${pid}&readyOnly=1&limit=200`,
          ).then((r) => (r.ok ? r.json() : [])),
          fetch(
            `/api/prototypes?projectId=null&readyOnly=1&limit=200`,
          ).then((r) => (r.ok ? r.json() : [])),
        ]).then(([a, b]) => [...a, ...b])
      : Promise.resolve([]);
    load
      .then((data: PrototypeOption[]) => {
        if (!active) return;
        setAvailablePrototypes(Array.isArray(data) ? data : []);
        setSelectedPrototypeIds([]);
      })
      .catch(() => {
        if (active) {
          setAvailablePrototypes([]);
          setSelectedPrototypeIds([]);
        }
      });
    return () => {
      active = false;
    };
  }, [selectedProject]);

  const filteredProjects = projects.filter(
    (p) =>
      p.name.toLowerCase().includes(projectSearch.toLowerCase()) ||
      p.description?.toLowerCase().includes(projectSearch.toLowerCase()),
  );

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const newFiles = Array.from(e.target.files || []);
    e.target.value = "";
    if (newFiles.length === 0) return;
    setLocalFiles((prev) => [...prev, ...newFiles]);
  }

  function removeFile(index: number) {
    setLocalFiles((prev) => prev.filter((_, i) => i !== index));
  }

  const canNextFromMaterials = !!selectedProject && !!title.trim();

  async function handleSubmit() {
    if (!selectedProject || !title.trim()) return;
    setSubmitting(true);

    try {
      // 1. 创建需求（含 PM 管理信息，随需求持久化）
      const res = await fetch("/api/requirements", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          projectId: selectedProject.id,
          title: title.trim(),
          rawText: rawText.trim() || null,
          priority,
          ownerId: ownerId || null,
          department: department || null,
          contact: contact || null,
          approvedHours: approvedHours ? Number(approvedHours) : null,
          testDate: testDate || null,
          releaseDate: releaseDate || null,
          prototypeIds: selectedPrototypeIds,
        }),
      });
      if (!res.ok) throw new Error("创建需求失败");
      const requirement = await res.json();
      const requirementId: string = requirement.id;

      // 2. 并行上传所有本地文件（视觉分析在服务端完成）
      if (localFiles.length > 0) {
        await Promise.all(
          localFiles.map((file) => {
            const fd = new FormData();
            fd.append("file", file);
            fd.append("requirementId", requirementId);
            return fetch("/api/attachments/upload", {method: "POST", body: fd});
          }),
        );
      }

      router.push(`/requirements/${requirementId}/chat`);
    } catch {
      // ignore — submitting state resets
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold">新建需求</h1>
        <p className="mt-1 text-sm text-slate-500">
          四步向导：录入材料 → AI 研判 → 管理信息 → 确认提交
        </p>
      </div>

      <div className="mx-auto max-w-2xl">
        <div className="mb-6 rounded-xl border border-slate-200 bg-white px-6 py-5">
          <Steps steps={WIZARD_STEPS} current={step} />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          {step === 0 && (
            <MaterialsStep
              projects={projects}
              filteredProjects={filteredProjects}
              selectedProject={selectedProject}
              setSelectedProject={setSelectedProject}
              projectSearch={projectSearch}
              setProjectSearch={setProjectSearch}
              showDropdown={showDropdown}
              setShowDropdown={setShowDropdown}
              title={title}
              setTitle={setTitle}
              rawText={rawText}
              setRawText={setRawText}
              localFiles={localFiles}
              handleFileSelect={handleFileSelect}
              removeFile={removeFile}
              availablePrototypes={availablePrototypes}
              selectedPrototypeIds={selectedPrototypeIds}
              setSelectedPrototypeIds={setSelectedPrototypeIds}
            />
          )}

          {step === 1 && (
            <AnalysisStep
              projectName={selectedProject?.name ?? ""}
              hasFiles={localFiles.length > 0}
              hasText={!!rawText.trim()}
            />
          )}

          {step === 2 && (
            <ManagementStep
              priority={priority}
              setPriority={setPriority}
              ownerId={ownerId}
              setOwnerId={setOwnerId}
              members={members}
              department={department}
              setDepartment={setDepartment}
              contact={contact}
              setContact={setContact}
              approvedHours={approvedHours}
              setApprovedHours={setApprovedHours}
              testDate={testDate}
              setTestDate={setTestDate}
              releaseDate={releaseDate}
              setReleaseDate={setReleaseDate}
            />
          )}

          {step === 3 && (
            <ConfirmStep
              projectName={selectedProject?.name ?? ""}
              title={title}
              rawText={rawText}
              fileCount={localFiles.length}
              priority={
                PRIORITY_OPTIONS.find((p) => p.value === priority)?.label ??
                priority
              }
              owner={
                members.find((m) => m.id === ownerId)?.username ?? ""
              }
              department={department}
              contact={contact}
              approvedHours={approvedHours}
              testDate={testDate}
              releaseDate={releaseDate}
              linkedPrototypes={availablePrototypes.filter((p) =>
                selectedPrototypeIds.includes(p.id),
              )}
            />
          )}

          {/* Wizard actions */}
          <div className="mt-6 flex justify-between border-t border-slate-100 pt-5">
            <Button
              variant="outline"
              onClick={() => (step === 0 ? router.back() : setStep(step - 1))}
              disabled={submitting}
            >
              {step === 0 ? "取消" : "上一步"}
            </Button>
            {step < 3 ? (
              <Button
                onClick={() => setStep(step + 1)}
                disabled={step === 0 && !canNextFromMaterials}
              >
                下一步
              </Button>
            ) : (
              <Button onClick={handleSubmit} disabled={submitting}>
                {submitting ? "创建中..." : "创建并开始 AI 分析"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function MaterialsStep({
  projects,
  filteredProjects,
  selectedProject,
  setSelectedProject,
  projectSearch,
  setProjectSearch,
  showDropdown,
  setShowDropdown,
  title,
  setTitle,
  rawText,
  setRawText,
  localFiles,
  handleFileSelect,
  removeFile,
  availablePrototypes,
  selectedPrototypeIds,
  setSelectedPrototypeIds,
}: {
  projects: ProjectOption[];
  filteredProjects: ProjectOption[];
  selectedProject: ProjectOption | null;
  setSelectedProject: (p: ProjectOption | null) => void;
  projectSearch: string;
  setProjectSearch: (v: string) => void;
  showDropdown: boolean;
  setShowDropdown: (v: boolean) => void;
  title: string;
  setTitle: (v: string) => void;
  rawText: string;
  setRawText: (v: string) => void;
  localFiles: File[];
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  removeFile: (i: number) => void;
  availablePrototypes: PrototypeOption[];
  selectedPrototypeIds: string[];
  setSelectedPrototypeIds: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  const [protoSearch, setProtoSearch] = useState("");
  const [protoDropdownOpen, setProtoDropdownOpen] = useState(false);

  const projectNameById = new Map<string, string>();
  for (const p of projects) projectNameById.set(p.id, p.name);

  const filteredPrototypes = availablePrototypes.filter((p) => {
    const q = protoSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      (p.description?.toLowerCase().includes(q) ?? false)
    );
  });

  // 分组：本项目 → 通用（无项目） → 其他项目
  const pid = selectedProject?.id;
  const groups: {label: string; items: PrototypeOption[]}[] = [];
  const inProject = filteredPrototypes.filter((p) => p.projectId === pid);
  const orphans = filteredPrototypes.filter((p) => p.projectId === null);
  const others = filteredPrototypes.filter(
    (p) => p.projectId !== null && p.projectId !== pid,
  );
  if (inProject.length > 0)
    groups.push({label: "本项目", items: inProject});
  if (orphans.length > 0)
    groups.push({label: "通用（未关联项目）", items: orphans});
  if (others.length > 0)
    groups.push({label: "其他项目", items: others});

  const selectedPrototypes = availablePrototypes.filter((p) =>
    selectedPrototypeIds.includes(p.id),
  );

  function togglePrototype(id: string) {
    setSelectedPrototypeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }
  return (
    <div>
      {/* Project selector */}
      <div className="mb-5">
        <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
          关联项目 <span className="text-red-500">*</span>
        </label>
        <div className="relative">
          <div className="flex items-center rounded-lg border border-slate-200 bg-white px-3 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              className="flex-1 border-none bg-transparent px-2 py-2.5 text-[13px] outline-none placeholder:text-slate-400"
              placeholder="搜索或选择项目..."
              value={selectedProject ? selectedProject.name : projectSearch}
              onChange={(e) => {
                setProjectSearch(e.target.value);
                setSelectedProject(null);
                setShowDropdown(true);
              }}
              onFocus={() => setShowDropdown(true)}
            />
            {selectedProject && (
              <button
                className="flex h-4.5 w-4.5 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                onClick={() => {
                  setSelectedProject(null);
                  setProjectSearch("");
                }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {showDropdown && !selectedProject && (
            <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
              {filteredProjects.length === 0 ? (
                <div className="px-5 py-5 text-center text-[13px] text-slate-400">
                  无匹配项目
                </div>
              ) : (
                filteredProjects.map((p) => (
                  <div
                    key={p.id}
                    className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-slate-50"
                    onClick={() => {
                      setSelectedProject(p);
                      setShowDropdown(false);
                      setProjectSearch("");
                    }}
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[13px] font-semibold text-blue-600">
                      {p.name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{p.name}</div>
                      {p.description && (
                        <div className="truncate text-[11px] text-slate-400">
                          {p.description}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-400">
          项目基因（技术栈、目录结构）将用于 AI 分析
        </p>
      </div>

      {/* Title */}
      <div className="mb-5">
        <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
          需求标题 <span className="text-red-500">*</span>
        </label>
        <input
          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
          placeholder="如：用户登录页重构"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>

      {/* Raw text */}
      <div className="mb-5">
        <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
          需求描述
        </label>
        <textarea
          className="min-h-25 w-full resize-y rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] leading-relaxed outline-none transition-colors focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
          placeholder="用自然语言描述你的需求，可以很口语化..."
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
        />
        <p className="mt-1 text-xs text-slate-400">
          支持口语化描述、会议记录、PRD 片段等
        </p>
      </div>

      {/* File upload */}
      <div>
        <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
          附件上传
        </label>
        <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-6 text-center transition-colors hover:border-blue-600 hover:bg-slate-50">
          <Upload className="mb-2 h-6 w-6 text-slate-400" />
          <span className="text-[13px] text-slate-500">
            拖拽文件到这里，或{" "}
            <strong className="text-blue-600">点击上传</strong>
          </span>
          <span className="mt-1 text-xs text-slate-400">
            图片（JPG/PNG）、PDF、Word（.docx）、Excel（.xlsx/.xls）、HTML、Markdown（.md）
          </span>
          <input
            type="file"
            className="hidden"
            multiple
            accept="image/*,.pdf,.doc,.docx,.xlsx,.xls,.html,.htm,.md,.markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/html,text/markdown"
            onChange={handleFileSelect}
          />
        </label>

        {localFiles.length > 0 && (
          <div className="mt-3 flex flex-col gap-2">
            {localFiles.map((file, i) => {
              const isImage = file.type.startsWith("image/");
              const ext = file.name.split(".").pop()?.toUpperCase() ?? "FILE";
              return (
                <div
                  key={i}
                  className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-blue-50 to-indigo-50 text-[10px] font-bold text-blue-400">
                    {isImage ? (
                      <Upload className="h-4 w-4" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-slate-700">
                      {file.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {ext} · {(file.size / 1024).toFixed(0)} KB
                      {(isImage ||
                        [
                          "pdf",
                          "docx",
                          "doc",
                          "xlsx",
                          "xls",
                          "html",
                          "htm",
                          "md",
                          "markdown",
                        ].includes(ext.toLowerCase())) && (
                        <span className="ml-2 text-blue-500">
                          · 提交后 AI 自动解析
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                    onClick={() => removeFile(i)}
                    title="移除文件"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Linked prototypes — Combobox（搜索 + 分组下拉） */}
      {selectedProject && (
        <div className="mt-5">
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            关联原型（可选）
          </label>

          {availablePrototypes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-[12px] text-slate-400">
              该项目暂无可用原型（仅 status=ready 的会显示）。可在 chat 中开原型模式生成后再来关联。
            </div>
          ) : (
            <div className="relative">
              {/* 已选 chips */}
              {selectedPrototypes.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {selectedPrototypes.map((p) => (
                    <span
                      key={p.id}
                      className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-700"
                    >
                      <LayoutTemplate className="h-2.5 w-2.5" />
                      <span className="max-w-32 truncate">{p.title}</span>
                      <button
                        type="button"
                        onClick={() => togglePrototype(p.id)}
                        className="hover:text-violet-900"
                        title="移除"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* 搜索输入框（同时作为展开触发器） */}
              <div
                className="flex cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-slate-300 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10"
                onClick={() => setProtoDropdownOpen((v) => !v)}
              >
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  className="flex-1 border-none bg-transparent px-2 text-[13px] outline-none placeholder:text-slate-400"
                  placeholder={
                    selectedPrototypeIds.length > 0
                      ? `已选 ${selectedPrototypeIds.length} 个，继续搜索...`
                      : `搜索 ${availablePrototypes.length} 个原型...`
                  }
                  value={protoSearch}
                  onChange={(e) => {
                    setProtoSearch(e.target.value);
                    setProtoDropdownOpen(true);
                  }}
                  onFocus={() => setProtoDropdownOpen(true)}
                  onClick={(e) => e.stopPropagation()}
                />
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </div>

              {/* 下拉面板 */}
              {protoDropdownOpen && (
                <>
                  {/* 点击外部关闭 */}
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setProtoDropdownOpen(false)}
                  />
                  <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                    {groups.length === 0 ? (
                      <div className="px-5 py-5 text-center text-[13px] text-slate-400">
                        无匹配原型
                      </div>
                    ) : (
                      groups.map((group) => (
                        <div key={group.label}>
                          <div className="sticky top-0 bg-slate-50/95 px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 backdrop-blur">
                            {group.label}（{group.items.length}）
                          </div>
                          {group.items.map((p) => {
                            const checked = selectedPrototypeIds.includes(
                              p.id,
                            );
                            const projName = p.projectId
                              ? projectNameById.get(p.projectId) ?? null
                              : null;
                            return (
                              <div
                                key={p.id}
                                className={`flex cursor-pointer items-start gap-2.5 px-3 py-2 transition-colors hover:bg-slate-50 ${
                                  checked ? "bg-violet-50/60" : ""
                                }`}
                                onClick={() => togglePrototype(p.id)}
                              >
                                <input
                                  type="checkbox"
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-violet-600"
                                  checked={checked}
                                  readOnly
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <div className="truncate text-[13px] font-medium text-slate-700">
                                      {p.title}
                                    </div>
                                    {projName && (
                                      <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700">
                                        {projName}
                                      </span>
                                    )}
                                  </div>
                                  {p.description && (
                                    <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                                      {p.description}
                                    </div>
                                  )}
                                  <div className="mt-0.5 text-[10px] text-slate-400">
                                    {p.framework} · v{p.version}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <p className="mt-1 text-xs text-slate-400">
            关联的原型作为需求附件下发；AI 分析时只读标题，执行端按需拉取完整 HTML。
          </p>
        </div>
      )}
    </div>
  );
}

function AnalysisStep({
  projectName,
  hasFiles,
  hasText,
}: {
  projectName: string;
  hasFiles: boolean;
  hasText: boolean;
}) {
  const items = [
    {
      ok: !!projectName,
      label: "项目基因加载",
      desc: projectName
        ? `将基于项目「${projectName}」的技术栈与目录结构进行分析`
        : "未选择项目",
    },
    {
      ok: hasText,
      label: "文本需求解析",
      desc: hasText ? "已录入需求描述，AI 将抽取功能点与约束" : "未录入文本描述",
    },
    {
      ok: hasFiles,
      label: "附件视觉/文档解析",
      desc: hasFiles
        ? "已添加附件，提交后由服务端多模态解析"
        : "未添加附件（可选）",
    },
  ];
  return (
    <div>
      <div className="mb-4 flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50/60 p-4">
        <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
        <div>
          <div className="text-[13px] font-medium text-slate-800">
            AI 研判范围预览
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
            提交后系统会创建需求并进入 AI 对话页，正式的分析、澄清与确认单在对话中完成。
            以下为本次将纳入分析的材料检查项。
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {items.map((it, i) => (
          <div
            key={i}
            className="flex items-start gap-3 rounded-lg border border-slate-200 px-4 py-3"
          >
            <CheckCircle2
              className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${
                it.ok ? "text-emerald-500" : "text-slate-300"
              }`}
            />
            <div>
              <div className="text-[13px] font-medium text-slate-700">
                {it.label}
              </div>
              <div className="text-[12px] text-slate-400">{it.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ManagementStep({
  priority,
  setPriority,
  ownerId,
  setOwnerId,
  members,
  department,
  setDepartment,
  contact,
  setContact,
  approvedHours,
  setApprovedHours,
  testDate,
  setTestDate,
  releaseDate,
  setReleaseDate,
}: {
  priority: string;
  setPriority: (v: string) => void;
  ownerId: string;
  setOwnerId: (v: string) => void;
  members: MemberOption[];
  department: string;
  setDepartment: (v: string) => void;
  contact: string;
  setContact: (v: string) => void;
  approvedHours: string;
  setApprovedHours: (v: string) => void;
  testDate: string;
  setTestDate: (v: string) => void;
  releaseDate: string;
  setReleaseDate: (v: string) => void;
}) {
  return (
    <div>
      <div className="mb-4 flex items-center gap-2">
        <ClipboardList className="h-4.5 w-4.5 text-slate-500" />
        <span className="text-[13px] font-medium text-slate-700">
          管理信息（PM 维度）
        </span>
      </div>
      <p className="mb-5 text-[12px] leading-relaxed text-slate-400">
        以下 PM 维度字段将随需求一并保存，可在需求详情页随时调整。
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            优先级
          </label>
          <select
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            {PRIORITY_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            经办人
          </label>
          <select
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
          >
            <option value="">未指定</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.username}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            归属部门
          </label>
          <select
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <option value="">请选择</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            对接人
          </label>
          <input
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            placeholder="如：陈雅琴 / 139****2345"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            核定工时（小时）
          </label>
          <input
            type="number"
            min={0}
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            placeholder="如：48"
            value={approvedHours}
            onChange={(e) => setApprovedHours(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            计划提测日期
          </label>
          <input
            type="date"
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            value={testDate}
            onChange={(e) => setTestDate(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-slate-700">
            计划发版日期
          </label>
          <input
            type="date"
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-[13px] outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10"
            value={releaseDate}
            onChange={(e) => setReleaseDate(e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}

function ConfirmStep({
  projectName,
  title,
  rawText,
  fileCount,
  priority,
  owner,
  department,
  contact,
  approvedHours,
  testDate,
  releaseDate,
  linkedPrototypes,
}: {
  projectName: string;
  title: string;
  rawText: string;
  fileCount: number;
  priority: string;
  owner: string;
  department: string;
  contact: string;
  approvedHours: string;
  testDate: string;
  releaseDate: string;
  linkedPrototypes: PrototypeOption[];
}) {
  return (
    <div>
      <div className="mb-4 text-[13px] font-medium text-slate-700">
        请核对需求信息，确认后将创建并进入 AI 分析对话。
      </div>

      <div className="rounded-lg border border-slate-200">
        <ConfirmRow label="关联项目" value={projectName || "—"} />
        <ConfirmRow label="需求标题" value={title || "—"} />
        <ConfirmRow
          label="需求描述"
          value={rawText.trim() ? rawText.trim() : "（未填写）"}
        />
        <ConfirmRow
          label="附件"
          value={fileCount > 0 ? `${fileCount} 个文件` : "无"}
        />
        <ConfirmRow
          label="关联原型"
          value={
            linkedPrototypes.length > 0
              ? linkedPrototypes.map((p) => `${p.title} (v${p.version})`).join("、")
              : "无"
          }
        />
        <ConfirmRow label="优先级" value={priority} />
        <ConfirmRow label="经办人" value={owner || "—"} />
        <ConfirmRow label="归属部门" value={department || "—"} />
        <ConfirmRow label="对接人" value={contact || "—"} />
        <ConfirmRow
          label="核定工时"
          value={approvedHours ? `${approvedHours}h` : "—"}
        />
        <ConfirmRow label="计划提测日期" value={testDate || "—"} />
        <ConfirmRow label="计划发版日期" value={releaseDate || "—"} last />
      </div>
    </div>
  );
}

function ConfirmRow({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <div
      className={`flex gap-4 px-4 py-3 text-[13px] ${
        last ? "" : "border-b border-slate-100"
      }`}
    >
      <div className="flex w-28 shrink-0 items-center gap-1 text-slate-400">
        {label}
      </div>
      <div className="min-w-0 flex-1 whitespace-pre-wrap break-words text-slate-700">
        {value}
      </div>
    </div>
  );
}
