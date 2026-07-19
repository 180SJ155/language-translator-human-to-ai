/**
 * 测试管理演示数据（demo fixtures）。
 *
 * 说明：/testing 页面优先从真实 /api/tasks 聚合 testCases（见 adapters.ts），
 * 覆盖不足或维度缺失时回退到这些集中管理的 typed fixtures，并在 UI 上标注
 * 「演示数据」。自动化批次、缺陷、测试报告均为演示数据。
 */

export type TestCaseStatus = "passed" | "failed" | "blocked" | "pending";

export const TEST_CASE_STATUS_META: Record<
  TestCaseStatus,
  {label: string; cls: string}
> = {
  passed: {label: "通过", cls: "bg-emerald-100 text-emerald-700"},
  failed: {label: "失败", cls: "bg-rose-100 text-rose-700"},
  blocked: {label: "阻塞", cls: "bg-amber-100 text-amber-700"},
  pending: {label: "未执行", cls: "bg-slate-100 text-slate-600"},
};

export type TestCaseType = "功能" | "接口" | "性能";

export const TEST_TYPE_CLS: Record<TestCaseType, string> = {
  功能: "bg-blue-50 text-blue-600",
  接口: "bg-violet-50 text-violet-600",
  性能: "bg-fuchsia-50 text-fuchsia-600",
};

export type Priority = "P0" | "P1" | "P2";

export const PRIORITY_CLS: Record<Priority, string> = {
  P0: "bg-rose-50 text-rose-600",
  P1: "bg-amber-50 text-amber-600",
  P2: "bg-blue-50 text-blue-600",
};

export interface DemoTestCase {
  id: string;
  name: string;
  type: TestCaseType;
  priority: Priority;
  status: TestCaseStatus;
  executor: string;
  date: string;
}

export interface DemoTestReqGroup {
  reqCode: string;
  reqTitle: string;
  cases: DemoTestCase[];
  /** 未展开列出的额外用例数（演示用） */
  moreCount?: number;
}

export interface DemoTestSystemGroup {
  system: string;
  reqCount: number;
  caseCount: number;
  requirements: DemoTestReqGroup[];
}

export const DEMO_TEST_GROUPS: DemoTestSystemGroup[] = [
  {
    system: "综合业务管理系统",
    reqCount: 5,
    caseCount: 28,
    requirements: [
      {
        reqCode: "REQ-2026-042",
        reqTitle: "客户信息批量导入功能",
        moreCount: 6,
        cases: [
          {
            id: "TC-042-001",
            name: "客户批量导入-正常流程(100 条 xlsx)",
            type: "功能",
            priority: "P0",
            status: "passed",
            executor: "周婷",
            date: "06-29",
          },
          {
            id: "TC-042-002",
            name: "客户批量导入-大文件 5000 条性能",
            type: "性能",
            priority: "P0",
            status: "failed",
            executor: "周婷",
            date: "06-29",
          },
          {
            id: "TC-042-003",
            name: "数据校验-必填项/格式/唯一键检查",
            type: "功能",
            priority: "P0",
            status: "pending",
            executor: "—",
            date: "—",
          },
          {
            id: "TC-042-004",
            name: "异步导入进度推送验证",
            type: "功能",
            priority: "P1",
            status: "passed",
            executor: "周婷",
            date: "06-29",
          },
          {
            id: "TC-042-005",
            name: "错误报告导出-Excel 含失败行标注",
            type: "功能",
            priority: "P1",
            status: "passed",
            executor: "周婷",
            date: "06-28",
          },
        ],
      },
      {
        reqCode: "REQ-2026-041",
        reqTitle: "合同审批流程优化",
        moreCount: 10,
        cases: [
          {
            id: "TC-041-001",
            name: "合同审批-金额分级流程验证",
            type: "功能",
            priority: "P0",
            status: "passed",
            executor: "周婷",
            date: "06-28",
          },
          {
            id: "TC-041-002",
            name: "合同审批-加签转签操作",
            type: "功能",
            priority: "P0",
            status: "passed",
            executor: "周婷",
            date: "06-28",
          },
          {
            id: "TC-041-008",
            name: "审批记录分页查询",
            type: "功能",
            priority: "P1",
            status: "failed",
            executor: "周婷",
            date: "06-28",
          },
        ],
      },
      {
        reqCode: "REQ-2026-040",
        reqTitle: "合同模板功能扩展",
        moreCount: 3,
        cases: [
          {
            id: "TC-040-001",
            name: "合同模板新增字段验证",
            type: "功能",
            priority: "P1",
            status: "passed",
            executor: "王丽",
            date: "06-27",
          },
        ],
      },
    ],
  },
  {
    system: "人力资源管理系统",
    reqCount: 2,
    caseCount: 15,
    requirements: [
      {
        reqCode: "REQ-2026-043",
        reqTitle: "薪酬计算规则参数化配置",
        moreCount: 8,
        cases: [
          {
            id: "TC-043-001",
            name: "薪酬计算-参数化配置接口测试",
            type: "接口",
            priority: "P1",
            status: "pending",
            executor: "—",
            date: "—",
          },
        ],
      },
      {
        reqCode: "REQ-2026-045",
        reqTitle: "员工考勤统计看板",
        cases: [
          {
            id: "TC-045-001",
            name: "考勤统计-月度汇总正确性",
            type: "功能",
            priority: "P1",
            status: "passed",
            executor: "王丽",
            date: "06-26",
          },
        ],
      },
    ],
  },
  {
    system: "供应链管理系统",
    reqCount: 2,
    caseCount: 12,
    requirements: [
      {
        reqCode: "REQ-2026-038",
        reqTitle: "供应商评级自动化计算",
        cases: [
          {
            id: "TC-038-003",
            name: "供应商评分-小数精度计算",
            type: "接口",
            priority: "P0",
            status: "failed",
            executor: "钱峰",
            date: "06-27",
          },
        ],
      },
      {
        reqCode: "REQ-2026-046",
        reqTitle: "采购订单审批流程",
        cases: [
          {
            id: "TC-046-001",
            name: "采购订单-多级审批流转",
            type: "功能",
            priority: "P1",
            status: "passed",
            executor: "钱峰",
            date: "06-25",
          },
        ],
      },
    ],
  },
];

export interface DemoAutomationBatch {
  batch: string;
  project: string;
  total: number;
  passed: number;
  failed: number;
  cost: string;
  coverage: number;
  date: string;
}

export const DEMO_AUTOMATION_BATCHES: DemoAutomationBatch[] = [
  {batch: "#284", project: "综合业务管理系统", total: 56, passed: 52, failed: 4, cost: "3m12s", coverage: 93, date: "2026-06-29"},
  {batch: "#283", project: "综合业务管理系统", total: 54, passed: 51, failed: 3, cost: "2m48s", coverage: 94, date: "2026-06-28"},
  {batch: "#282", project: "供应链管理系统", total: 38, passed: 36, failed: 2, cost: "1m55s", coverage: 95, date: "2026-06-27"},
  {batch: "#281", project: "人力资源管理系统", total: 42, passed: 40, failed: 2, cost: "2m05s", coverage: 95, date: "2026-06-27"},
];

export type BugSeverity = "致命" | "严重" | "一般" | "建议";
export type BugStatus = "待修复" | "修复中" | "待验证" | "已关闭";

export const BUG_SEVERITY_CLS: Record<BugSeverity, string> = {
  致命: "bg-rose-100 text-rose-700",
  严重: "bg-orange-100 text-orange-700",
  一般: "bg-slate-100 text-slate-600",
  建议: "bg-blue-50 text-blue-600",
};

export const BUG_STATUS_CLS: Record<BugStatus, string> = {
  待修复: "bg-slate-100 text-slate-600",
  修复中: "bg-amber-100 text-amber-700",
  待验证: "bg-cyan-100 text-cyan-700",
  已关闭: "bg-emerald-100 text-emerald-700",
};

export interface DemoBug {
  id: string;
  title: string;
  severity: BugSeverity;
  relatedCase: string;
  project: string;
  owner: string;
  status: BugStatus;
  foundAt: string;
}

export const DEMO_BUGS: DemoBug[] = [
  {id: "BUG-091", title: "批量导入 5000 条时页面崩溃白屏", severity: "致命", relatedCase: "TC-042-002", project: "综合业务", owner: "张磊", status: "修复中", foundAt: "2026-06-29"},
  {id: "BUG-090", title: "批量导入并发超限时排队提示不显示", severity: "严重", relatedCase: "TC-042-005", project: "综合业务", owner: "陈志远", status: "待修复", foundAt: "2026-06-29"},
  {id: "BUG-089", title: "审批记录翻页数据重复", severity: "严重", relatedCase: "TC-041-008", project: "综合业务", owner: "陈志远", status: "修复中", foundAt: "2026-06-28"},
  {id: "BUG-088", title: "供应商评分小数精度计算错误", severity: "严重", relatedCase: "TC-038-003", project: "供应链", owner: "钱峰", status: "待验证", foundAt: "2026-06-27"},
  {id: "BUG-087", title: "合同模板附件上传后预览不显示", severity: "一般", relatedCase: "TC-040-002", project: "综合业务", owner: "刘伟", status: "已关闭", foundAt: "2026-06-26"},
  {id: "BUG-086", title: "薪酬公式含特殊字符解析失败", severity: "一般", relatedCase: "TC-043-001", project: "人力资源", owner: "赵伟", status: "待验证", foundAt: "2026-06-26"},
];

export const DEMO_TEST_STATS = {
  passed: 186,
  failed: 12,
  blocked: 5,
  automationCoverage: 73,
  openBugs: 8,
};

export interface DemoTestReport {
  title: string;
  passRate: string;
  openCritical: number;
  automationCoverage: string;
  conclusion: string;
  scope: string;
  env: string;
  period: string;
}

export const DEMO_TEST_REPORT: DemoTestReport = {
  title: "综合业务管理系统 V2.3.2",
  passRate: "93.3%",
  openCritical: 2,
  automationCoverage: "73%",
  conclusion:
    "当前版本 V2.3.2 测试通过率 93.3%，存在 1 个致命缺陷（BUG-091：5000 条导入崩溃）和 1 个严重缺陷（BUG-090：并发提示不显示），建议修复致命缺陷后再安排发版。自动化测试覆盖率达到 73%，未覆盖部分建议补充测试用例。",
  scope: "客户批量导入功能（28 个用例）、合同模板功能（12 个用例）、回归测试（16 个用例）。",
  env: "Staging-v2.3.2 / PostgreSQL 15 / Redis 7",
  period: "2026-06-28 ~ 2026-06-29",
};
