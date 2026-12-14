import { describe, expect, test } from "bun:test";
import { duration } from "../src/web/format";

describe("duration", () => {
  test("按跨度选单位", () => {
    expect(duration(5_000)).toBe("5 秒");
    expect(duration(95_000)).toBe("1 分 35 秒");
    expect(duration(90 * 60_000)).toBe("1 小时 30 分");
    expect(duration(2 * 3_600_000)).toBe("2 小时");
    expect(duration(7 * 86_400_000)).toBe("7 天");
    expect(duration(50 * 3_600_000)).toBe("2 天 2 小时");
  });
});
