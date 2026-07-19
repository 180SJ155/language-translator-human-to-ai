import {describe, it, expect, vi, beforeEach} from "vitest";

/**
 * numbering.ts 通过 `db.select().from()` 读取已有编号最大值。
 * 这里用一个可编程的替身取代真实 db，从而在不触碰数据库的前提下
 * 验证「唯一约束冲突 → 重新生成编号并重试」的核心逻辑。
 */
const selectResult = {value: 0};
vi.mock("@/lib/db", () => ({
  db: {
    select: () => ({
      from: async () => [{max: selectResult.value}],
    }),
  },
}));

import {insertWithGeneratedNo} from "@/lib/testing/numbering";

const uniqueViolation = () => ({code: "23505"});

beforeEach(() => {
  selectResult.value = 0;
});

describe("insertWithGeneratedNo", () => {
  it("generates the next zero-padded case number and returns the attempt result", async () => {
    selectResult.value = 41;
    const seen: string[] = [];
    const result = await insertWithGeneratedNo("case", async (no) => {
      seen.push(no);
      return {id: "c1", no};
    });
    expect(seen).toEqual(["TC-0042"]);
    expect(result).toEqual({id: "c1", no: "TC-0042"});
  });

  it("uses the BUG- prefix for defects", async () => {
    selectResult.value = 0;
    const result = await insertWithGeneratedNo("defect", async (no) => no);
    expect(result).toBe("BUG-0001");
  });

  it("retries after a unique-violation and eventually succeeds", async () => {
    let calls = 0;
    const result = await insertWithGeneratedNo("case", async (no) => {
      calls += 1;
      if (calls < 3) throw uniqueViolation();
      return no;
    });
    expect(calls).toBe(3);
    expect(result).toBe("TC-0001");
  });

  it("gives up after maxRetries and throws the last unique-violation error", async () => {
    let calls = 0;
    const err = uniqueViolation();
    await expect(
      insertWithGeneratedNo(
        "case",
        async () => {
          calls += 1;
          throw err;
        },
        3,
      ),
    ).rejects.toBe(err);
    expect(calls).toBe(3);
  });

  it("rethrows non-unique errors immediately without retrying", async () => {
    let calls = 0;
    const fatal = new Error("connection reset");
    await expect(
      insertWithGeneratedNo("case", async () => {
        calls += 1;
        throw fatal;
      }),
    ).rejects.toBe(fatal);
    expect(calls).toBe(1);
  });
});
