import {describe, it, expect} from "vitest";
import {
  parseStepsText,
  formatStepsText,
  type TestStep,
} from "@/lib/testing/client-types";

describe("parseStepsText", () => {
  it("parses `action => expected` lines into structured steps", () => {
    const steps = parseStepsText("打开登录页 => 显示表单\n输入密码 => 校验通过");
    expect(steps).toEqual([
      {action: "打开登录页", expected: "显示表单"},
      {action: "输入密码", expected: "校验通过"},
    ]);
  });

  it("omits the expected field when the `=> expected` part is missing", () => {
    expect(parseStepsText("仅有操作")).toEqual([{action: "仅有操作"}]);
  });

  it("omits expected when the text after the separator is blank", () => {
    const steps = parseStepsText("点击提交 =>   ");
    expect(steps).toEqual([{action: "点击提交"}]);
    expect(steps[0]).not.toHaveProperty("expected");
  });

  it("trims whitespace around action and expected", () => {
    expect(parseStepsText("   点击   =>   完成   ")).toEqual([
      {action: "点击", expected: "完成"},
    ]);
  });

  it("ignores empty and whitespace-only lines", () => {
    const steps = parseStepsText("\n步骤一\n   \n步骤二\n");
    expect(steps).toEqual([{action: "步骤一"}, {action: "步骤二"}]);
  });

  it("drops lines whose action is empty (separator at start)", () => {
    expect(parseStepsText("=> 只有预期")).toEqual([]);
  });

  it("returns an empty array for empty input", () => {
    expect(parseStepsText("")).toEqual([]);
    expect(parseStepsText("   \n  \n")).toEqual([]);
  });

  it("only splits on the first separator occurrence", () => {
    expect(parseStepsText("a => b => c")).toEqual([
      {action: "a", expected: "b => c"},
    ]);
  });
});

describe("formatStepsText", () => {
  it("serializes steps with expected using the `=>` separator", () => {
    const text = formatStepsText([
      {action: "打开登录页", expected: "显示表单"},
      {action: "输入密码", expected: "校验通过"},
    ]);
    expect(text).toBe("打开登录页 => 显示表单\n输入密码 => 校验通过");
  });

  it("omits the separator when a step has no expected", () => {
    expect(formatStepsText([{action: "仅有操作"}])).toBe("仅有操作");
  });

  it("returns an empty string for no steps", () => {
    expect(formatStepsText([])).toBe("");
  });
});

describe("parseStepsText <-> formatStepsText round trip", () => {
  it("is stable for steps with and without expected", () => {
    const steps: TestStep[] = [
      {action: "步骤一", expected: "预期一"},
      {action: "步骤二"},
      {action: "步骤三", expected: "预期三"},
    ];
    expect(parseStepsText(formatStepsText(steps))).toEqual(steps);
  });
});
