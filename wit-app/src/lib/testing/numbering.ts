import {db} from "@/lib/db";
import {testCases, defects} from "@/lib/db/schema";
import {sql} from "drizzle-orm";
import {isUniqueViolation} from "./validation";

/**
 * 计算业务编号的下一个序号：取该表已有编号的最大末尾数字 + 1。
 * 结合唯一约束 + 重试可在并发下保证唯一、低碰撞。
 */
async function nextCaseNo(): Promise<string> {
  const [row] = await db
    .select({
      max: sql<number>`coalesce(max((substring(${testCases.caseNo} from '[0-9]+$'))::int), 0)`,
    })
    .from(testCases);
  return `TC-${String((row?.max ?? 0) + 1).padStart(4, "0")}`;
}

async function nextDefectNo(): Promise<string> {
  const [row] = await db
    .select({
      max: sql<number>`coalesce(max((substring(${defects.defectNo} from '[0-9]+$'))::int), 0)`,
    })
    .from(defects);
  return `BUG-${String((row?.max ?? 0) + 1).padStart(4, "0")}`;
}

/**
 * 生成业务编号并执行插入；命中唯一约束冲突时重新计算编号重试。
 * @param kind 编号类型
 * @param attempt 使用生成的编号执行实际插入，返回插入结果
 */
export async function insertWithGeneratedNo<T>(
  kind: "case" | "defect",
  attempt: (no: string) => Promise<T>,
  maxRetries = 6,
): Promise<T> {
  const generate = kind === "case" ? nextCaseNo : nextDefectNo;
  let lastErr: unknown;
  for (let i = 0; i < maxRetries; i++) {
    const no = await generate();
    try {
      return await attempt(no);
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
