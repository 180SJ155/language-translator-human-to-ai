import { config } from "../config.js";

/**
 * Upstream Health — 进程内滑动窗口健康度单例。
 *
 * 每次 claude 调用（含重试后）的最终结果都喂给 registerInvocationOutcome，
 * 滑动窗口内统计成功率。cron 派发前检查 healthRate，低于阈值时跳过本轮，
 * 避免在上游大面积故障时连续打满、空烧 token。
 *
 * 设计权衡：
 * - 进程内单例（scheduler 单实例，无需跨进程同步）
 * - 失败也记录（健康窗口需要看到失败样本才能降级）
 * - 样本不足时（< minSamples）默认健康（避免冷启动误判）
 */

export interface HealthSnapshot {
  windowSize: number;
  samples: number;
  successCount: number;
  failureCount: number;
  healthRate: number;          // 0~1
  isHealthy: boolean;
  failureThreshold: number;    // 健康度下限
  minSamples: number;          // 样本不足阈值
  lastSuccessAt?: string;
  lastFailureAt?: string;
  lastFailureStatus?: string;
}

interface HealthEntry {
  success: boolean;
  status: string;
  at: number;
}

class UpstreamHealth {
  private window: HealthEntry[] = [];
  private readonly windowSize: number;
  private readonly failureThreshold: number;
  private readonly minSamples: number;

  constructor() {
    this.windowSize = parseInt(
      process.env.UPSTREAM_HEALTH_WINDOW ?? "20",
      10,
    );
    this.failureThreshold = parseFloat(
      process.env.UPSTREAM_HEALTH_THRESHOLD ?? "0.3",
    );
    this.minSamples = parseInt(
      process.env.UPSTREAM_HEALTH_MIN_SAMPLES ?? "5",
      10,
    );
  }

  /** 由 metrics sink 在每次 claude 调用结束后调用 */
  record(success: boolean, status: string): void {
    this.window.push({ success, status, at: Date.now() });
    if (this.window.length > this.windowSize) {
      this.window.shift();
    }
  }

  /** 当前健康度（0~1）。窗口为空返回 1（无数据视为健康） */
  healthRate(): number {
    if (this.window.length === 0) return 1;
    const success = this.window.filter((e) => e.success).length;
    return success / this.window.length;
  }

  /** 是否健康：样本不足时默认健康，否则按阈值判断 */
  isHealthy(): boolean {
    if (this.window.length < this.minSamples) return true;
    return this.healthRate() >= this.failureThreshold;
  }

  snapshot(): HealthSnapshot {
    const success = this.window.filter((e) => e.success);
    const failure = this.window.filter((e) => !e.success);
    const lastSuccess = success[success.length - 1];
    const lastFailure = failure[failure.length - 1];

    return {
      windowSize: this.windowSize,
      samples: this.window.length,
      successCount: success.length,
      failureCount: failure.length,
      healthRate: this.healthRate(),
      isHealthy: this.isHealthy(),
      failureThreshold: this.failureThreshold,
      minSamples: this.minSamples,
      lastSuccessAt: lastSuccess
        ? new Date(lastSuccess.at).toISOString()
        : undefined,
      lastFailureAt: lastFailure
        ? new Date(lastFailure.at).toISOString()
        : undefined,
      lastFailureStatus: lastFailure?.status,
    };
  }

  /** 测试用：重置窗口 */
  reset(): void {
    this.window = [];
  }
}

/** 进程级单例 */
export const upstreamHealth = new UpstreamHealth();

/** 供 metrics sink 调用的便捷函数 */
export function registerInvocationOutcome(success: boolean, status: string): void {
  if (!config.health.enabled) return;
  upstreamHealth.record(success, status);
}

/** 供 cron / HTTP 端点调用的便捷函数 */
export function getUpstreamHealth(): HealthSnapshot {
  return upstreamHealth.snapshot();
}
