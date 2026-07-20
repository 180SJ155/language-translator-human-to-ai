import {describe, it, expect} from "vitest";
import {normalizeQuestions} from "./run-analysis";

describe("normalizeQuestions", () => {
  it("returns empty for non-array input", () => {
    expect(normalizeQuestions(undefined)).toEqual([]);
    expect(normalizeQuestions(null)).toEqual([]);
    expect(normalizeQuestions({})).toEqual([]);
  });

  it("normalizes legacy string[] into business category with allowOther", () => {
    const result = normalizeQuestions(["问题1", "问题2"]);
    expect(result).toEqual([
      {category: "business", text: "问题1", allowOther: true},
      {category: "business", text: "问题2", allowOther: true},
    ]);
  });

  it("passes through well-formed categorized questions", () => {
    const result = normalizeQuestions([
      {category: "business", text: "B"},
      {category: "edgeCase", text: "E"},
      {category: "techChoice", text: "T"},
    ]);
    expect(result).toEqual([
      {category: "business", text: "B", allowOther: true},
      {category: "edgeCase", text: "E", allowOther: true},
      {category: "techChoice", text: "T", allowOther: true},
    ]);
  });

  it("preserves options and marks only the first recommended as recommended", () => {
    const result = normalizeQuestions([
      {
        category: "business",
        text: "退款后库存何时回滚？",
        options: [
          {label: "立即回滚", value: "立即回滚库存", recommended: true},
          {label: "延迟5分钟", value: "延迟5分钟回滚"},
          {label: "错误标", value: "x", recommended: true},
        ],
        allowOther: false,
      },
    ]);
    expect(result).toEqual([
      {
        category: "business",
        text: "退款后库存何时回滚？",
        options: [
          {label: "立即回滚", value: "立即回滚库存", recommended: true},
          {label: "延迟5分钟", value: "延迟5分钟回滚"},
          {label: "错误标", value: "x"},
        ],
        allowOther: false,
      },
    ]);
  });

  it("drops options when array is malformed or empty", () => {
    const result = normalizeQuestions([
      {category: "business", text: "Q1", options: []},
      {category: "business", text: "Q2", options: [{value: "no label"}]},
      {
        category: "edgeCase",
        text: "Q3",
        options: [{label: "ok", value: "ok"}, "invalid"],
      },
    ]);
    expect(result).toEqual([
      {category: "business", text: "Q1", allowOther: true},
      {category: "business", text: "Q2", allowOther: true},
      {
        category: "edgeCase",
        text: "Q3",
        options: [{label: "ok", value: "ok"}],
        allowOther: true,
      },
    ]);
  });

  it("falls back to business when category is invalid or missing", () => {
    const result = normalizeQuestions([
      {text: "无 category"},
      {category: "unknown", text: "非法 category"},
      {category: "edgeCase", text: ""},
      {category: "techChoice", text: "   "},
    ]);
    expect(result).toEqual([
      {category: "business", text: "无 category", allowOther: true},
      {category: "business", text: "非法 category", allowOther: true},
    ]);
  });

  it("skips malformed entries", () => {
    const result = normalizeQuestions([
      "正常问题",
      null,
      {foo: "bar"},
      42,
      {category: "edgeCase", text: "正常"},
    ]);
    expect(result).toEqual([
      {category: "business", text: "正常问题", allowOther: true},
      {category: "edgeCase", text: "正常", allowOther: true},
    ]);
  });
});
