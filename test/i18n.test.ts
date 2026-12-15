import { describe, expect, test } from "bun:test";
import defaultRulesText from "../src/server/default-rules.yaml" with { type: "text" };
import { parseRules } from "../src/server/rules";
import { en, zh } from "../src/web/i18n";

const CJK = /[　-〿一-鿿＀-￯]/;

/** 把文案对象展开成 [路径, 文字]；函数用占位参数调用一次 */
function flatten(obj: object, prefix = ""): Array<[string, string]> {
  return Object.entries(obj).flatMap(([k, v]): Array<[string, string]> => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") return [[key, v]];
    if (typeof v === "function") return [[key, String(v(...Array.from({ length: v.length }, (_, i) => (i === 0 ? 2 : "X"))))]];
    return flatten(v, key);
  });
}

describe("界面文案", () => {
  test("中英文的键完全一致", () => {
    expect(flatten(en).map(([k]) => k)).toEqual(flatten(zh).map(([k]) => k));
  });

  test("英文文案里没有中文（切换按钮本身除外）", () => {
    const bad = flatten(en).filter(([k, v]) => !k.startsWith("lang.") && CJK.test(v));
    expect(bad).toEqual([]);
  });
});

describe("内置规则", () => {
  const rules = parseRules(defaultRulesText);

  test("每条规则都有英文名称、说明和补充说明", () => {
    const missing = rules.flatMap((r) => [
      ...(r.en?.name ? [] : [`${r.id}.name`]),
      ...(r.description && !r.en?.description ? [`${r.id}.description`] : []),
      ...(r.hint && !r.en?.hint ? [`${r.id}.hint`] : []),
    ]);
    expect(missing).toEqual([]);
  });

  test("英文字段和命令里没有中文", () => {
    const bad = rules.flatMap((r) =>
      [r.en?.name, r.en?.description, r.en?.hint, r.command].filter((s) => s && CJK.test(s)).map((s) => `${r.id}: ${s}`),
    );
    expect(bad).toEqual([]);
  });
});
