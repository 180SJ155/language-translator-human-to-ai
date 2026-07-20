import {describe, it, expect} from "vitest";
import {
  analyzePrompt,
  clarifyPrompt,
  summaryPrompt,
  compilePrompt,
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
