import {describe, expect, it, vi} from "vitest";

vi.mock("@/lib/db", () => ({db: {}}));

import {canTransitionDefect, type DefectStatus} from "./defects";

describe("canTransitionDefect", () => {
  const allowed: [DefectStatus, DefectStatus][] = [
    ["open", "in_progress"],
    ["open", "resolved"],
    ["open", "rejected"],
    ["in_progress", "resolved"],
    ["resolved", "closed"],
    ["resolved", "reopened"],
    ["closed", "reopened"],
    ["reopened", "in_progress"],
    ["rejected", "reopened"],
  ];

  it.each(allowed)("allows %s -> %s", (from, to) => {
    expect(canTransitionDefect(from, to)).toBe(true);
  });

  it("allows idempotent updates", () => {
    expect(canTransitionDefect("resolved", "resolved")).toBe(true);
  });

  const rejected: [DefectStatus, DefectStatus][] = [
    ["open", "closed"],
    ["in_progress", "open"],
    ["resolved", "in_progress"],
    ["closed", "resolved"],
    ["rejected", "closed"],
  ];

  it.each(rejected)("rejects %s -> %s", (from, to) => {
    expect(canTransitionDefect(from, to)).toBe(false);
  });
});
