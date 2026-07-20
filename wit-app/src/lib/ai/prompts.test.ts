import {describe, it, expect} from "vitest";
import {
  analyzePrompt,
  clarifyPrompt,
  summaryPrompt,
  compilePrompt,
  consistencyPrompt,
} from "@/lib/ai/prompts";

describe("analyzePrompt", () => {
  it("includes project name and tech stack", () => {
    const prompt = analyzePrompt({
      name: "电商平台",
      techStack: ["React", "Next.js", "Tailwind"],
    });
    expect(prompt).toContain("电商平台");
    expect(prompt).toContain("React, Next.js, Tailwind");
  });

  it("includes file tree when provided", () => {
    const prompt = analyzePrompt({
      name: "项目A",
      techStack: [],
      fileTree: "src/\n  app/\n  lib/",
    });
    expect(prompt).toContain("src/\n  app/\n  lib/");
  });

  it("handles missing file tree gracefully", () => {
    const prompt = analyzePrompt({
      name: "项目B",
      techStack: ["Vue"],
    });
    expect(prompt).not.toContain("- 目录结构：");
  });

  it("asks for strict JSON output", () => {
    const prompt = analyzePrompt({
      name: "Test",
      techStack: [],
    });
    expect(prompt).toContain("JSON");
    expect(prompt).toContain("businessLogic");
    expect(prompt).toContain("hasAmbiguity");
    expect(prompt).toContain("questions");
  });

  it("requires questions to be categorized", () => {
    const prompt = analyzePrompt({name: "T", techStack: []});
    expect(prompt).toContain('"category"');
    expect(prompt).toContain("business");
    expect(prompt).toContain("edgeCase");
    expect(prompt).toContain("techChoice");
  });

  it("asks AI to provide clickable options with recommended flag", () => {
    const prompt = analyzePrompt({name: "T", techStack: []});
    expect(prompt).toContain('"options"');
    expect(prompt).toContain('"recommended"');
    expect(prompt).toContain('"label"');
    expect(prompt).toContain('"value"');
    expect(prompt).toContain('"allowOther"');
    expect(prompt).toContain("推荐");
  });
});

describe("clarifyPrompt", () => {
  it("includes conversation history", () => {
    const history = "[AI]: 你好\n[用户]: 测试回复";
    const prompt = clarifyPrompt(history);
    expect(prompt).toContain(history);
  });

  it("requests JSON output format", () => {
    const prompt = clarifyPrompt("test");
    expect(prompt).toContain("JSON");
    expect(prompt).toContain("hasAmbiguity");
  });

  it("asks for categorized questions", () => {
    const prompt = clarifyPrompt("test");
    expect(prompt).toContain("business");
    expect(prompt).toContain("edgeCase");
    expect(prompt).toContain("techChoice");
  });

  it("asks AI to provide options and recommended flag in clarify round", () => {
    const prompt = clarifyPrompt("test");
    expect(prompt).toContain('"options"');
    expect(prompt).toContain('"recommended"');
    expect(prompt).toContain('"label"');
    expect(prompt).toContain('"value"');
  });
});

describe("summaryPrompt", () => {
  it("includes project info and business logic", () => {
    const prompt = summaryPrompt("用户登录功能", {
      name: "电商平台",
      techStack: ["React", "Next.js"],
    });
    expect(prompt).toContain("电商平台");
    expect(prompt).toContain("React, Next.js");
    expect(prompt).toContain("用户登录功能");
  });

  it("requests riskLevel in output", () => {
    const prompt = summaryPrompt("", {name: "T", techStack: []});
    expect(prompt).toContain("riskLevel");
    expect(prompt).toContain("businessSummary");
  });

  it("asks for BDD Requirement + Scenario Markdown structure", () => {
    const prompt = summaryPrompt("", {name: "T", techStack: []});
    expect(prompt).toContain("### Requirement:");
    expect(prompt).toContain("#### Scenario:");
    expect(prompt).toContain("SHALL");
    expect(prompt).toContain("**WHEN**");
    expect(prompt).toContain("**THEN**");
  });

  it("asks AI to convert edgeCase answers into Scenarios", () => {
    const prompt = summaryPrompt("", {name: "T", techStack: []});
    expect(prompt).toContain("edgeCase");
    expect(prompt).toMatch(/边界.*Scenario|Scenario.*边界/);
  });

  it("keeps the output as Markdown (not raw JSON)", () => {
    const prompt = summaryPrompt("", {name: "T", techStack: []});
    expect(prompt).toContain("Markdown 格式");
    expect(prompt).toContain("businessSummary");
  });
});

describe("compilePrompt", () => {
  it("includes business summary and project context", () => {
    const prompt = compilePrompt("## 功能概述\n登录页重构", {
      name: "电商平台",
      techStack: ["React"],
      fileTree: "src/app/",
    });
    expect(prompt).toContain("登录页重构");
    expect(prompt).toContain("电商平台");
    expect(prompt).toContain("src/app/");
  });

  it("requests task array output", () => {
    const prompt = compilePrompt("test", {name: "T", techStack: []});
    expect(prompt).toContain("tasks");
    expect(prompt).toContain("content");
    expect(prompt).toContain("title");
  });
});

describe("consistencyPrompt", () => {
  const sampleTasks = [
    {
      id: "task-1",
      title: "Task 1: 登录页",
      content: "新建 src/app/login.tsx ...",
      acceptanceCriteria: ["登录页可访问", "表单可提交"],
    },
  ];

  it("includes both the business summary and task list", () => {
    const prompt = consistencyPrompt(
      "### Requirement: 登录\n系统 SHALL ...",
      sampleTasks,
    );
    expect(prompt).toContain("### Requirement: 登录");
    expect(prompt).toContain("Task 1: 登录页");
    expect(prompt).toContain("新建 src/app/login.tsx");
    expect(prompt).toContain("登录页可访问");
  });

  it("requests structured JSON report with overall/score/issues", () => {
    const prompt = consistencyPrompt("summary", sampleTasks);
    expect(prompt).toContain('"overall"');
    expect(prompt).toContain('"score"');
    expect(prompt).toContain('"covered"');
    expect(prompt).toContain('"uncovered"');
    expect(prompt).toContain('"issues"');
    expect(prompt).toContain('"summary"');
  });

  it("enumerates all consistency issue types", () => {
    const prompt = consistencyPrompt("summary", sampleTasks);
    expect(prompt).toContain("missingRequirement");
    expect(prompt).toContain("scopeCreep");
    expect(prompt).toContain("ungroundedReference");
    expect(prompt).toContain("brokenScenario");
    expect(prompt).toContain("crossTaskDependency");
    expect(prompt).toContain("acceptanceGap");
  });

  it("defines pass/warn/fail thresholds based on score", () => {
    const prompt = consistencyPrompt("summary", sampleTasks);
    expect(prompt).toContain("score ≥ 85");
    expect(prompt).toContain("60-84");
    expect(prompt).toContain("score < 60");
  });
});
