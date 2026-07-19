/**
 * Typed adapters（演示字段生成器）。
 *
 * 依据真实实体的稳定属性（id / createdAt / orderIndex 等）确定性地生成
 * 「演示字段」，保证同一实体每次渲染值一致，且在 UI 上标注为演示。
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
