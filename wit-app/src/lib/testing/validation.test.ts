import {describe, it, expect} from "vitest";
import {
  isUuid,
  parseEnum,
  nonEmptyString,
  optionalText,
  isUniqueViolation,
  readBody,
} from "@/lib/testing/validation";

describe("isUuid", () => {
  it("accepts canonical lowercase and uppercase UUIDs", () => {
    expect(isUuid("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isUuid("123E4567-E89B-12D3-A456-426614174000")).toBe(true);
  });

  it("rejects malformed strings", () => {
    expect(isUuid("123e4567e89b12d3a456426614174000")).toBe(false);
    expect(isUuid("123e4567-e89b-12d3-a456-42661417400")).toBe(false);
    expect(isUuid("123e4567-e89b-12d3-a456-4266141740000")).toBe(false);
    expect(isUuid("g23e4567-e89b-12d3-a456-426614174000")).toBe(false);
    expect(isUuid("")).toBe(false);
  });

  it("rejects non-string values", () => {
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(123)).toBe(false);
    expect(isUuid({})).toBe(false);
  });
});

describe("parseEnum", () => {
  const allowed = ["draft", "active", "deprecated"] as const;

  it("returns the value when it is in the whitelist", () => {
    expect(parseEnum("active", allowed)).toBe("active");
    expect(parseEnum("draft", allowed)).toBe("draft");
  });

  it("returns undefined for values outside the whitelist", () => {
    expect(parseEnum("archived", allowed)).toBeUndefined();
    expect(parseEnum("", allowed)).toBeUndefined();
  });

  it("returns undefined for non-string values", () => {
    expect(parseEnum(1, allowed)).toBeUndefined();
    expect(parseEnum(null, allowed)).toBeUndefined();
    expect(parseEnum(undefined, allowed)).toBeUndefined();
  });

  it("is case-sensitive", () => {
    expect(parseEnum("Active", allowed)).toBeUndefined();
  });
});

describe("nonEmptyString", () => {
  it("returns the trimmed string when non-empty", () => {
    expect(nonEmptyString("  hello  ")).toBe("hello");
    expect(nonEmptyString("x")).toBe("x");
  });

  it("returns undefined for whitespace-only or empty strings", () => {
    expect(nonEmptyString("")).toBeUndefined();
    expect(nonEmptyString("   ")).toBeUndefined();
    expect(nonEmptyString("\n\t")).toBeUndefined();
  });

  it("returns undefined for non-string values", () => {
    expect(nonEmptyString(null)).toBeUndefined();
    expect(nonEmptyString(undefined)).toBeUndefined();
    expect(nonEmptyString(42)).toBeUndefined();
  });
});

describe("optionalText", () => {
  it("normalizes null and undefined to null", () => {
    expect(optionalText(null)).toBeNull();
    expect(optionalText(undefined)).toBeNull();
  });

  it("normalizes empty / whitespace strings to null", () => {
    expect(optionalText("")).toBeNull();
    expect(optionalText("   ")).toBeNull();
  });

  it("returns trimmed content for non-empty strings", () => {
    expect(optionalText("  note  ")).toBe("note");
  });

  it("returns undefined (invalid) for non-string, non-nullish values", () => {
    expect(optionalText(123)).toBeUndefined();
    expect(optionalText({})).toBeUndefined();
    expect(optionalText(false)).toBeUndefined();
  });
});

describe("isUniqueViolation", () => {
  it("detects Postgres unique violation code 23505", () => {
    expect(isUniqueViolation({code: "23505"})).toBe(true);
  });

  it("rejects other error codes and shapes", () => {
    expect(isUniqueViolation({code: "23503"})).toBe(false);
    expect(isUniqueViolation({code: 23505})).toBe(false);
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
  });
});

describe("readBody", () => {
  const fakeRequest = (json: () => Promise<unknown>): Request =>
    ({json} as unknown as Request);

  it("returns the parsed object for a valid JSON object body", async () => {
    const req = fakeRequest(async () => ({name: "run", count: 3}));
    await expect(readBody(req)).resolves.toEqual({name: "run", count: 3});
  });

  it("returns null for arrays", async () => {
    const req = fakeRequest(async () => [1, 2, 3]);
    await expect(readBody(req)).resolves.toBeNull();
  });

  it("returns null for primitive JSON values", async () => {
    await expect(readBody(fakeRequest(async () => "text"))).resolves.toBeNull();
    await expect(readBody(fakeRequest(async () => 42))).resolves.toBeNull();
    await expect(readBody(fakeRequest(async () => null))).resolves.toBeNull();
  });

  it("returns null when JSON parsing throws", async () => {
    const req = fakeRequest(async () => {
      throw new SyntaxError("Unexpected token");
    });
    await expect(readBody(req)).resolves.toBeNull();
  });
});
