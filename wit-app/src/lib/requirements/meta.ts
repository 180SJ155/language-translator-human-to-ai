import {db} from "@/lib/db";
import {requirements, requirementPriorityEnum} from "@/lib/db/schema";
import {sql} from "drizzle-orm";
import {isUniqueViolation} from "@/lib/testing/validation";

export type RequirementPriority =
  (typeof requirementPriorityEnum.enumValues)[number];

/**
 * 计算当前年度需求编号的下一个序号：取同年份编号的最大末尾数字 + 1。
 * 结合唯一约束 + 重试，可在并发下保证唯一、低碰撞。
 */
async function nextReqNo(): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `REQ-${year}-`;
  const [row] = await db
    .select({
      max: sql<number>`coalesce(max((substring(${requirements.reqNo} from '[0-9]+$'))::int), 0)`,
    })
    .from(requirements)
    .where(sql`${requirements.reqNo} like ${`${prefix}%`}`);
  return `${prefix}${String((row?.max ?? 0) + 1).padStart(3, "0")}`;
}

/**
 * 生成需求编号并执行插入；命中唯一约束冲突时重新计算编号重试。
 */
export async function insertWithGeneratedReqNo<T>(
  attempt: (reqNo: string) => Promise<T>,
  maxRetries = 6,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < maxRetries; i++) {
    const reqNo = await nextReqNo();
    try {
      return await attempt(reqNo);
    } catch (err) {
      if (isUniqueViolation(err)) {
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/** 解析优先级枚举：命中白名单返回该值，否则 null。 */
export function parsePriority(value: unknown): RequirementPriority | null {
  return typeof value === "string" &&
    (requirementPriorityEnum.enumValues as readonly string[]).includes(value)
    ? (value as RequirementPriority)
    : null;
}

/** 可空文本：null/"" 归一为 null，非字符串返回 undefined（表示无效）。 */
export function parseOptionalText(
  value: unknown,
): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 可空非负整数：null/"" 归一为 null，非法返回 undefined。 */
export function parseOptionalInt(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) return undefined;
  return n;
}

/** 可空日期：null/"" 归一为 null，非法日期返回 undefined。 */
export function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value;
  }
  if (typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
