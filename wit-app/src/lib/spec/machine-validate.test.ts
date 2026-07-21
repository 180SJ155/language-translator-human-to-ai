import {describe, expect, it} from "vitest";
import {
  runMachineValidation,
  type MachineValidationInput,
} from "./machine-validate";

function makeInput(overrides: Partial<MachineValidationInput> = {}): MachineValidationInput {
  return {
    specItems: [],
    tasks: [],
    testCases: [],
    specLinks: [],
    ...overrides,
  };
}

describe("runMachineValidation", () => {
  it("passes on empty input", () => {
    const report = runMachineValidation(makeInput());
    expect(report.summary).toEqual({errors: 0, warns: 0, total: 0});
    expect(report.rules).toHaveLength(5);
    expect(report.rules.every((r) => r.passed)).toBe(true);
  });

  it("passes when tasks cover all acceptance criteria", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [
          {
            id: "si-1",
            code: "SI-001",
            title: "用户登录",
            description: "支持账号密码登录",
            acceptanceCriteria: ["登录成功跳转首页", "密码错误返回提示"],
          },
        ],
        tasks: [
          {
            id: "t-1",
            title: "实现登录接口",
            acceptanceCriteria: [{text: "登录成功跳转首页"}],
            specItemIds: ["si-1"],
          },
          {
            id: "t-2",
            title: "密码错误提示",
            acceptanceCriteria: [{text: "密码错误返回提示"}],
            specItemIds: ["si-1"],
          },
        ],
      }),
    );
    expect(report.rules.find((r) => r.id === "M1")?.passed).toBe(true);
    expect(report.rules.find((r) => r.id === "M2")?.passed).toBe(true);
  });

  it("M1 flags uncovered acceptance criteria as error", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [
          {
            id: "si-1",
            code: "SI-001",
            title: "用户登录",
            description: "",
            acceptanceCriteria: ["支持 OAuth 第三方登录"],
          },
        ],
        tasks: [
          {id: "t-1", title: "账号密码登录", acceptanceCriteria: []},
        ],
      }),
    );
    const m1 = report.rules.find((r) => r.id === "M1")!;
    expect(m1.passed).toBe(false);
    expect(m1.severity).toBe("error");
    expect(m1.findings.length).toBeGreaterThan(0);
    expect(report.summary.errors).toBeGreaterThanOrEqual(1);
  });

  it("M2 flags tasks without spec_item link as warn", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [
          {
            id: "si-1",
            code: "SI-001",
            title: "用户登录",
            description: "",
            acceptanceCriteria: [],
          },
        ],
        tasks: [
          {id: "t-1", title: "未关联任务", acceptanceCriteria: []},
        ],
      }),
    );
    const m2 = report.rules.find((r) => r.id === "M2")!;
    expect(m2.passed).toBe(false);
    expect(m2.severity).toBe("warn");
  });

  it("M3 flags spec_items without test_case link as warn", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [
          {
            id: "si-1",
            code: "SI-001",
            title: "用户登录",
            description: "",
            acceptanceCriteria: [],
          },
        ],
      }),
    );
    const m3 = report.rules.find((r) => r.id === "M3")!;
    expect(m3.passed).toBe(false);
    expect(m3.severity).toBe("warn");
  });

  it("M4 flags dangling task dependency references", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [],
        tasks: [
          {
            id: "t-1",
            title: "支付模块",
            acceptanceCriteria: [{text: "依赖任务 订单模块 必须先完成"}],
          },
        ],
      }),
    );
    const m4 = report.rules.find((r) => r.id === "M4")!;
    expect(m4.passed).toBe(false);
    expect(m4.severity).toBe("error");
    expect(m4.findings[0].message).toContain("订单模块");
  });

  it("M4 passes when referenced task exists", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [],
        tasks: [
          {
            id: "t-1",
            title: "订单模块",
            acceptanceCriteria: [],
          },
          {
            id: "t-2",
            title: "支付模块",
            acceptanceCriteria: [{text: "依赖任务 订单模块"}],
          },
        ],
      }),
    );
    expect(report.rules.find((r) => r.id === "M4")?.passed).toBe(true);
  });

  it("M5 flags tasks with many off-spec keywords as warn", () => {
    const report = runMachineValidation(
      makeInput({
        specItems: [
          {
            id: "si-1",
            code: "SI-001",
            title: "用户登录",
            description: "用户登录功能",
            acceptanceCriteria: [],
          },
        ],
        tasks: [
          {
            id: "t-1",
            title: "区块链 分布式 共识算法 加密货币 挖矿奖励",
            acceptanceCriteria: [],
          },
        ],
      }),
    );
    const m5 = report.rules.find((r) => r.id === "M5")!;
    expect(m5.passed).toBe(false);
    expect(m5.severity).toBe("warn");
  });

  it("does not crash with malformed input", () => {
    expect(() =>
      runMachineValidation(
        makeInput({
          specItems: [
            {
              id: "si-1",
              code: "SI-001",
              title: "",
              description: "",
              acceptanceCriteria: [""],
            },
          ],
          tasks: [{id: "t-1", title: "", acceptanceCriteria: [{text: ""}]}],
        }),
      ),
    ).not.toThrow();
  });
});
