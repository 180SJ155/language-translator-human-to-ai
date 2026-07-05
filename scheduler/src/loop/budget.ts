import type { LoopBudget } from "../types.js";

export interface BudgetStatus {
  ok: boolean;
  reason?: string;
}

/**
 * 循环预算控制器（Loop Engineering）。
 *
 * 负责三件事：
 * 1. 迭代次数上限
 * 2. 墙钟上限
 * 3. 无进展检测 —— 连续 N 轮「进展签名」相同（同样的编译/测试错误、或同样的
 *    评审意见）说明 Agent 卡住了，提前跳出并升级人工，避免空烧 token。
 */
export class LoopController {
  private readonly budget: LoopBudget;
  private readonly startTime: number;
  private readonly signatures: string[] = [];
  iteration = 0;

  constructor(budget: LoopBudget) {
    this.budget = budget;
    this.startTime = Date.now();
  }

  /** 在开始新一轮前调用，判断是否还能继续。 */
  canContinue(): BudgetStatus {
    if (this.iteration >= this.budget.maxIterations) {
      return {
        ok: false,
        reason: `已达最大迭代次数 ${this.budget.maxIterations}`,
      };
    }
    const elapsed = Date.now() - this.startTime;
    if (elapsed >= this.budget.wallClockMs) {
      return {
        ok: false,
        reason: `已达墙钟上限 ${Math.round(this.budget.wallClockMs / 60_000)} 分钟`,
      };
    }
    return { ok: true };
  }

  /** 进入新一轮，递增迭代计数并返回当前轮次。 */
  nextIteration(): number {
    this.iteration += 1;
    return this.iteration;
  }

  /**
   * 记录本轮的进展签名并检测是否卡住。
   * 返回 true 表示「连续 noProgressLimit 轮签名相同」，应升级人工。
   */
  recordNoProgress(signature: string): boolean {
    this.signatures.push(signature);
    const limit = this.budget.noProgressLimit;
    if (limit <= 0 || this.signatures.length < limit) return false;

    const recent = this.signatures.slice(-limit);
    const first = recent[0];
    // 空签名（例如首轮没有可比较的错误）不计入无进展
    if (!first) return false;
    return recent.every((s) => s === first);
  }

  elapsedMs(): number {
    return Date.now() - this.startTime;
  }
}
