/**
 * Typed adapters（演示字段生成器）。
 *
 * 真实数据库缺失部分 PM 维度字段（如经办人、部门、核定工时、计划排期等）。
 * 这些 adapter 依据真实实体的稳定属性（id / createdAt / orderIndex 等）
 * 确定性地生成「演示字段」，保证同一实体每次渲染值一致，且在 UI 上标注为演示。
 *
 * 注意：这些值仅用于原型对齐展示，不代表真实业务数据、也不会被持久化。
 */

/** 简单确定性哈希：把字符串映射为非负整数 */
function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h << 5) - h + input.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

function pick<T>(seed: number, arr: readonly T[]): T {
  return arr[seed % arr.length];
}

const OWNERS = ["李思远", "王小明", "赵伟", "钱峰", "周婷", "刘伟"] as const;
const DEPARTMENTS = [
  "客户运营部",
  "合同法务部",
  "人力资源部",
  "供应链管理部",
  "财务结算部",
] as const;
const CONTACTS = [
  "陈雅琴 / 139****2345",
  "林晓 / 138****6789",
  "黄磊 / 136****1122",
  "孙悦 / 135****3344",
] as const;
const PRIORITIES = [
  {label: "🔴 高", value: "P0", cls: "bg-rose-50 text-rose-600"},
  {label: "🔵 中", value: "P1", cls: "bg-blue-50 text-blue-600"},
  {label: "🟢 低", value: "P2", cls: "bg-emerald-50 text-emerald-600"},
] as const;

export interface RequirementPmFields {
  /** 演示编号，如 REQ-2026-042 */
  code: string;
  shortCode: string;
  priorityLabel: string;
  priorityValue: string;
  priorityCls: string;
  owner: string;
  department: string;
  contact: string;
  /** 核定工时，如 "48h" */
  hours: string;
  /** 计划提测日期 */
  testDate: string;
  /** 计划发版日期 */
  releaseDate: string;
}

/**
 * 依据需求的稳定属性生成 PM 维度演示字段。
 * @param id 需求 id（真实）
 * @param createdAt 需求创建时间（真实）
 * @param index 列表中的序号，用于生成稳定递增编号
 */
export function requirementPmFields(
  id: string,
  createdAt: string,
  index: number,
): RequirementPmFields {
  const seed = hashString(id);
  const year = new Date(createdAt).getFullYear() || 2026;
  const num = String(40 + index).padStart(3, "0");
  const priority = pick(seed, PRIORITIES);
  const hours = 8 + (seed % 10) * 8; // 8h ~ 80h，步进 8h

  const base = new Date(createdAt);
  const valid = !Number.isNaN(base.getTime());
  const testDate = valid
    ? new Date(base.getTime() + (7 + (seed % 7)) * 86400000)
    : null;
  const releaseDate = valid
    ? new Date(base.getTime() + (14 + (seed % 10)) * 86400000)
    : null;
  const fmt = (d: Date | null) =>
    d ? d.toISOString().slice(0, 10) : "—";

  return {
    code: `REQ-${year}-${num}`,
    shortCode: `REQ-${num}`,
    priorityLabel: priority.label,
    priorityValue: priority.value,
    priorityCls: priority.cls,
    owner: pick(seed, OWNERS),
    department: pick(seed >> 3, DEPARTMENTS),
    contact: pick(seed >> 5, CONTACTS),
    hours: `${hours}h`,
    testDate: fmt(testDate),
    releaseDate: fmt(releaseDate),
  };
}

// ── 甘特图排期演示 ─────────────────────────────────────

export type GanttPhase = "planning" | "dev" | "testing";

export interface GanttBar {
  phase: GanttPhase;
  /** 起始天（相对于窗口起点，0 基） */
  startDay: number;
  /** 持续天数 */
  span: number;
}

export interface GanttRow {
  taskId: string;
  title: string;
  status: string;
  bars: GanttBar[];
}

export interface GanttData {
  /** 时间轴天数窗口 */
  totalDays: number;
  /** 每天的标签（如 07-01） */
  dayLabels: string[];
  rows: GanttRow[];
}

interface GanttTaskInput {
  id: string;
  title: string;
  status: string;
  orderIndex: number;
  createdAt?: string;
}

/**
 * 依据任务的 createdAt / orderIndex 构造演示甘特排期。
 * 每个任务按序号错开起始日，规划/开发/测试三段依据状态推进。
 */
export function buildGanttData(
  tasks: GanttTaskInput[],
  windowDays = 21,
): GanttData {
  const sorted = [...tasks].sort((a, b) => a.orderIndex - b.orderIndex);

  // 时间轴起点：最早任务创建日，或今天
  const times = sorted
    .map((t) => (t.createdAt ? new Date(t.createdAt).getTime() : NaN))
    .filter((n) => !Number.isNaN(n));
  const start = times.length > 0 ? new Date(Math.min(...times)) : new Date();
  start.setHours(0, 0, 0, 0);

  const dayLabels: string[] = [];
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    dayLabels.push(
      `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    );
  }

  const rows: GanttRow[] = sorted.map((t, i) => {
    const seed = hashString(t.id);
    const offset = Math.min((i * 2 + (seed % 3)), windowDays - 6);
    const planSpan = 2 + (seed % 2);
    const devSpan = 3 + (seed % 3);
    const testSpan = 2 + ((seed >> 2) % 2);

    const bars: GanttBar[] = [];
    // 依据状态决定展示到哪个阶段
    const done = t.status === "completed";
    const inTest =
      t.status === "to_test" || t.status === "testing" || done;
    const inDev =
      t.status === "in_progress" ||
      t.status === "ai_completed" ||
      inTest;

    bars.push({phase: "planning", startDay: offset, span: planSpan});
    if (inDev || t.status === "pending") {
      bars.push({
        phase: "dev",
        startDay: offset + planSpan,
        span: devSpan,
      });
    }
    if (inTest) {
      bars.push({
        phase: "testing",
        startDay: offset + planSpan + devSpan,
        span: testSpan,
      });
    }
    return {taskId: t.id, title: t.title, status: t.status, bars};
  });

  return {totalDays: windowDays, dayLabels, rows};
}
