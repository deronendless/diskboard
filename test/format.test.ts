import { describe, expect, test } from "bun:test";
import { duration, shortDate } from "../src/web/format";
import { en } from "../src/web/i18n";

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

describe("英文格式", () => {
  test("时长", () => {
    expect(duration(5_000, en.time)).toBe("5 s");
    expect(duration(95_000, en.time)).toBe("1 min 35 s");
    expect(duration(90 * 60_000, en.time)).toBe("1 h 30 min");
    expect(duration(3_600_000, en.time)).toBe("1 hour");
    expect(duration(7 * 86_400_000, en.time)).toBe("7 days");
    expect(duration(26 * 3_600_000, en.time)).toBe("1 day 2 h");
  });

  test("简短日期", () => {
    const y = new Date().getFullYear();
    expect(shortDate(new Date(y, 11, 11).getTime(), en.time)).toBe("Dec 11");
    expect(shortDate(new Date(2020, 0, 3).getTime(), en.time)).toBe("Jan 3, 2020");
    expect(shortDate(new Date(2020, 0, 3).getTime())).toBe("2020年1月3日");
  });
});
