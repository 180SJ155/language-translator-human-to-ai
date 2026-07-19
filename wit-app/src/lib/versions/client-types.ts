/**
 * 版本管理前端共享类型与枚举中文映射。
 *
 * 这些类型与 /api/versions 系列接口的真实响应字段一一对应；
 * 枚举的中文标签与配色在此集中维护，供列表页与详情页复用。
 * 本文件为纯类型/常量，不引入任何服务端依赖，可安全在客户端导入。
 */

export type VersionStatus =
  | "pending" // 待审批 / 待发版
  | "reviewing" // 审批中
  | "released" // 已发版
  | "rolled_back"; // 已回滚

export type ApprovalStatus = "pending" | "approved" | "rejected";

export const VERSION_STATUS_META: Record<
  VersionStatus,
  {label: string; cls: string; icon: string}
> = {
  pending: {label: "待审批", cls: "bg-blue-50 text-blue-700", icon: "⏳"},
  reviewing: {label: "审批中", cls: "bg-amber-50 text-amber-700", icon: "📝"},
  released: {label: "已发版", cls: "bg-emerald-50 text-emerald-700", icon: "✅"},
  rolled_back: {label: "已回滚", cls: "bg-rose-50 text-rose-700", icon: "↩"},
};

export const VERSION_STATUS_ORDER: VersionStatus[] = [
  "pending",
  "reviewing",
  "released",
  "rolled_back",
];

export const APPROVAL_STATUS_META: Record<
  ApprovalStatus,
  {label: string; cls: string; icon: string; tagCls: string}
> = {
  pending: {
    label: "审批中",
    cls: "border-amber-200 bg-amber-50",
    icon: "⏳",
    tagCls: "bg-amber-100 text-amber-700",
  },
  approved: {
    label: "通过",
    cls: "border-emerald-200 bg-emerald-50",
    icon: "✓",
    tagCls: "bg-emerald-100 text-emerald-700",
  },
  rejected: {
    label: "驳回",
    cls: "border-rose-200 bg-rose-50",
    icon: "✕",
    tagCls: "bg-rose-100 text-rose-700",
  },
};

// 需求状态中文映射（与 requirements 页面保持一致）
export const REQUIREMENT_STATUS_META: Record<
  string,
  {label: string; cls: string}
> = {
  draft: {label: "草稿", cls: "bg-slate-100 text-slate-600"},
  analyzing: {label: "分析中", cls: "bg-blue-50 text-blue-700"},
  clarifying: {label: "待澄清", cls: "bg-amber-50 text-amber-700"},
  confirmed: {label: "已确认", cls: "bg-emerald-50 text-emerald-700"},
  compiled: {label: "已编译", cls: "bg-violet-50 text-violet-700"},
};

export interface VersionListItem {
  id: string;
  projectId: string;
  projectName: string | null;
  version: string;
  status: VersionStatus;
  ownerId: string | null;
  ownerName: string | null;
  plannedAt: string | null;
  releasedAt: string | null;
  releaseNotes: string | null;
  rollbackNote: string | null;
  requirementCount: number;
  requirementsText: string;
  createdAt: string;
  updatedAt: string;
}

export interface VersionRequirementItem {
  linkId: string;
  id: string | null;
  title: string | null;
  status: string | null;
}

export interface VersionApprovalItem {
  id: string;
  reviewerId: string | null;
  reviewerName: string | null;
  status: ApprovalStatus;
  comment: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VersionDetail {
  id: string;
  projectId: string;
  projectName: string | null;
  version: string;
  status: VersionStatus;
  ownerId: string | null;
  ownerName: string | null;
  plannedAt: string | null;
  releasedAt: string | null;
  releaseNotes: string | null;
  rollbackNote: string | null;
  createdAt: string;
  updatedAt: string;
  requirements: VersionRequirementItem[];
  approvals: VersionApprovalItem[];
}
