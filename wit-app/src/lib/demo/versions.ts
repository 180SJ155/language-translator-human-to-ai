/**
 * 版本管理演示数据（demo fixtures）。
 *
 * 说明：版本/发版流程当前不落数据库，页面通过这些集中管理的 typed fixtures
 * 渲染，并在 UI 上明确标注「演示数据」。请勿将此处数据当作真实持久化来源。
 */

export type VersionStatus =
  | "pending" // 待审批 / 待发版
  | "reviewing" // 审批中
  | "released" // 已发版
  | "rolled_back"; // 已回滚

export const VERSION_STATUS_META: Record<
  VersionStatus,
  {label: string; cls: string; icon: string}
> = {
  pending: {label: "待审批", cls: "bg-blue-50 text-blue-700", icon: "⏳"},
  reviewing: {label: "审批中", cls: "bg-amber-50 text-amber-700", icon: "📝"},
  released: {label: "已发版", cls: "bg-emerald-50 text-emerald-700", icon: "✅"},
  rolled_back: {label: "已回滚", cls: "bg-rose-50 text-rose-700", icon: "↩"},
};

export type ApprovalState = "approved" | "pending" | "waiting" | "rejected";

export interface ApprovalNode {
  name: string;
  owner: string;
  state: ApprovalState;
}

export interface VersionRequirementRef {
  code: string;
  title: string;
  owner: string;
  hours: string;
  status: string;
  statusCls: string;
}

export interface DemoVersion {
  id: string;
  version: string;
  projectName: string;
  requirementsText: string;
  requirements: VersionRequirementRef[];
  plannedAt: string;
  releasedAt: string | null;
  owner: string;
  status: VersionStatus;
  taskCount: number;
  testCaseCount: number;
  testPassText?: string;
  releaseNotes: string[];
  rollbackNote?: string;
  approvals: ApprovalNode[];
  operations: {time: string; title: string; desc?: string; tone?: string}[];
  packageInfo?: {buildVersion: string; gitTag: string; size: string; cost: string};
}

export const DEMO_VERSIONS: DemoVersion[] = [
  {
    id: "v1",
    version: "V2.3.2",
    projectName: "综合业务管理系统",
    requirementsText: "REQ-042 客户批量导入、REQ-040 合同模板扩展",
    requirements: [
      {
        code: "REQ-042",
        title: "客户信息批量导入功能",
        owner: "李思远",
        hours: "48h",
        status: "分析中",
        statusCls: "bg-amber-50 text-amber-700",
      },
      {
        code: "REQ-040",
        title: "合同模板功能扩展",
        owner: "李思远",
        hours: "24h",
        status: "已下发",
        statusCls: "bg-violet-50 text-violet-700",
      },
    ],
    plannedAt: "2026-07-15 22:00",
    releasedAt: null,
    owner: "王小明",
    status: "pending",
    taskCount: 12,
    testCaseCount: 28,
    releaseNotes: [
      "新增：客户信息批量导入功能（Excel/CSV 导入 + 校验 + 进度展示 + 错误报告）",
      "新增：合同模板附件支持（支持上传模板文件）",
      "修改：合同列表筛选条件扩展（增加日期范围、金额范围筛选）",
      "修改：合同表单字段扩展（增加合同附件、备注字段）",
    ],
    rollbackNote:
      "如发版出现问题，可通过回滚脚本恢复到 V2.3.1 版本，预计回滚时间 < 5 分钟。",
    approvals: [
      {name: "研发自测", owner: "王小明", state: "approved"},
      {name: "测试验证", owner: "周婷", state: "approved"},
      {name: "技术负责人审批", owner: "李思远", state: "pending"},
      {name: "部门负责人审批", owner: "待上级审批完成", state: "waiting"},
      {name: "生产发版", owner: "等待所有审批通过", state: "waiting"},
    ],
    operations: [
      {
        time: "2026-06-29",
        title: "版本计划创建",
        desc: "王小明创建 V2.3.2 发版计划",
        tone: "primary",
      },
      {
        time: "2026-07-05",
        title: "预计提测",
        desc: "需求预计提测时间",
        tone: "warning",
      },
    ],
  },
  {
    id: "v2",
    version: "V2.3.1",
    projectName: "综合业务管理系统",
    requirementsText: "REQ-041 合同审批流程优化",
    requirements: [
      {
        code: "REQ-041",
        title: "合同审批流程优化",
        owner: "李思远",
        hours: "36h",
        status: "已完成",
        statusCls: "bg-emerald-50 text-emerald-700",
      },
    ],
    plannedAt: "2026-06-28",
    releasedAt: "2026-06-28 14:30",
    owner: "王小明",
    status: "released",
    taskCount: 4,
    testCaseCount: 18,
    testPassText: "18/18 (100%)",
    releaseNotes: [
      "审批流程配置：支持按合同金额（<5 万 / 5-50 万 / >50 万）配置不同审批层级",
      "加签/转签功能：审批节点支持「加签」和「转签」操作",
      "审批超时提醒：24h 未处理通知审批人，48h 升级至部门负责人",
      "审批详情页重设计：可视化节点图展示审批进度",
    ],
    approvals: [
      {name: "研发自测", owner: "王小明", state: "approved"},
      {name: "测试验证", owner: "周婷", state: "approved"},
      {name: "技术审批", owner: "李思远", state: "approved"},
      {name: "部门审批", owner: "张总监", state: "approved"},
      {name: "发版执行", owner: "06-28 22:00", state: "approved"},
    ],
    operations: [
      {time: "06-28 22:00", title: "停机维护开始", tone: "success"},
      {time: "06-28 22:03", title: "数据库变更执行", tone: "success"},
      {time: "06-28 22:05", title: "应用部署完成", tone: "success"},
      {time: "06-28 22:08", title: "冒烟测试通过 · 恢复服务", tone: "success"},
    ],
    packageInfo: {
      buildVersion: "build-2831",
      gitTag: "v2.3.1-release",
      size: "48.6 MB",
      cost: "8 分钟",
    },
  },
  {
    id: "v3",
    version: "V1.5.0",
    projectName: "人力资源管理系统",
    requirementsText: "REQ-043 薪酬规则参数化配置",
    requirements: [
      {
        code: "REQ-043",
        title: "薪酬计算规则参数化配置",
        owner: "赵伟",
        hours: "40h",
        status: "测试中",
        statusCls: "bg-indigo-50 text-indigo-700",
      },
    ],
    plannedAt: "2026-07-18",
    releasedAt: null,
    owner: "赵伟",
    status: "pending",
    taskCount: 8,
    testCaseCount: 15,
    releaseNotes: [
      "新增：薪酬计算规则参数化配置能力",
      "优化：薪酬公式解析引擎，支持自定义变量",
    ],
    approvals: [
      {name: "研发自测", owner: "赵伟", state: "approved"},
      {name: "测试验证", owner: "王丽", state: "pending"},
      {name: "技术负责人审批", owner: "钱峰", state: "waiting"},
      {name: "部门负责人审批", owner: "待上级审批完成", state: "waiting"},
      {name: "生产发版", owner: "等待所有审批通过", state: "waiting"},
    ],
    operations: [
      {time: "2026-07-01", title: "版本计划创建", desc: "赵伟创建 V1.5.0 发版计划", tone: "primary"},
    ],
  },
  {
    id: "v4",
    version: "V2.3.0",
    projectName: "综合业务管理系统",
    requirementsText: "流程引擎升级、权限模块重构",
    requirements: [
      {
        code: "REQ-030",
        title: "流程引擎升级",
        owner: "李思远",
        hours: "80h",
        status: "已完成",
        statusCls: "bg-emerald-50 text-emerald-700",
      },
    ],
    plannedAt: "2026-06-15",
    releasedAt: "2026-06-15 22:00",
    owner: "李思远",
    status: "released",
    taskCount: 18,
    testCaseCount: 42,
    testPassText: "42/42 (100%)",
    releaseNotes: ["升级：底层流程引擎至 v3", "重构：权限模块（RBAC）"],
    approvals: [
      {name: "研发自测", owner: "李思远", state: "approved"},
      {name: "测试验证", owner: "周婷", state: "approved"},
      {name: "技术审批", owner: "李思远", state: "approved"},
      {name: "部门审批", owner: "张总监", state: "approved"},
      {name: "发版执行", owner: "06-15 22:00", state: "approved"},
    ],
    operations: [
      {time: "06-15 22:00", title: "停机维护开始", tone: "success"},
      {time: "06-15 22:30", title: "发布完成 · 恢复服务", tone: "success"},
    ],
    packageInfo: {
      buildVersion: "build-2830",
      gitTag: "v2.3.0-release",
      size: "52.1 MB",
      cost: "30 分钟",
    },
  },
  {
    id: "v5",
    version: "V3.1.0",
    projectName: "供应链管理系统",
    requirementsText: "REQ-038 供应商评级自动化",
    requirements: [
      {
        code: "REQ-038",
        title: "供应商评级自动化计算",
        owner: "钱峰",
        hours: "32h",
        status: "测试中",
        statusCls: "bg-indigo-50 text-indigo-700",
      },
    ],
    plannedAt: "2026-07-08",
    releasedAt: null,
    owner: "钱峰",
    status: "reviewing",
    taskCount: 6,
    testCaseCount: 12,
    releaseNotes: ["新增：供应商评级自动化计算引擎"],
    approvals: [
      {name: "研发自测", owner: "钱峰", state: "approved"},
      {name: "测试验证", owner: "王丽", state: "approved"},
      {name: "技术负责人审批", owner: "李思远", state: "pending"},
      {name: "部门负责人审批", owner: "待上级审批完成", state: "waiting"},
      {name: "生产发版", owner: "等待所有审批通过", state: "waiting"},
    ],
    operations: [
      {time: "2026-06-25", title: "版本计划创建", tone: "primary"},
      {time: "2026-07-02", title: "提交审批", tone: "primary"},
    ],
  },
  {
    id: "v6",
    version: "V2.2.5",
    projectName: "综合业务管理系统",
    requirementsText: "客户模块性能优化",
    requirements: [
      {
        code: "REQ-025",
        title: "客户模块性能优化",
        owner: "王小明",
        hours: "16h",
        status: "已回滚",
        statusCls: "bg-rose-50 text-rose-700",
      },
    ],
    plannedAt: "2026-05-20",
    releasedAt: "2026-05-21 08:00",
    owner: "王小明",
    status: "rolled_back",
    taskCount: 3,
    testCaseCount: 9,
    releaseNotes: ["优化：客户列表查询性能（索引 + 缓存）"],
    rollbackNote: "上线后出现缓存穿透，已于 05-21 09:30 回滚至 V2.2.4。",
    approvals: [
      {name: "研发自测", owner: "王小明", state: "approved"},
      {name: "测试验证", owner: "周婷", state: "approved"},
      {name: "技术审批", owner: "李思远", state: "approved"},
      {name: "部门审批", owner: "张总监", state: "approved"},
      {name: "发版执行", owner: "05-21 08:00", state: "rejected"},
    ],
    operations: [
      {time: "05-21 08:00", title: "发版执行", tone: "success"},
      {time: "05-21 09:30", title: "触发回滚", desc: "缓存穿透导致数据库压力过大", tone: "danger"},
    ],
  },
];

export const DEMO_VERSION_STATS = {
  total: 22,
  pending: 4,
  reviewing: 2,
  released: 16,
};

export function getDemoVersion(id: string): DemoVersion | undefined {
  return DEMO_VERSIONS.find((v) => v.id === id);
}
