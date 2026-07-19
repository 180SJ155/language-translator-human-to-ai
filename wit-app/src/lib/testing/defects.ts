import {defectStatusEnum} from "@/lib/db/schema";

export type DefectStatus = (typeof defectStatusEnum.enumValues)[number];

const DEFECT_TRANSITIONS: Record<DefectStatus, DefectStatus[]> = {
  open: ["in_progress", "resolved", "rejected"],
  in_progress: ["resolved", "rejected"],
  resolved: ["closed", "reopened"],
  closed: ["reopened"],
  reopened: ["in_progress", "resolved", "rejected"],
  rejected: ["reopened"],
};

export function canTransitionDefect(
  from: DefectStatus,
  to: DefectStatus,
): boolean {
  return from === to || DEFECT_TRANSITIONS[from].includes(to);
}
