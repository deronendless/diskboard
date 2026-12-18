import type { Rule, Suggestions } from "./api";

export type Match = Suggestions["matches"][number];

/** 能在 diskboard 里处理的规则：不是「别直接删」，且给了清理方式（移到废纸篓或官方命令） */
export const isActionable = (r: Pick<Rule, "risk" | "cleanup">) => (r.risk === "safe" || r.risk === "caution") && r.cleanup !== "none";

/** 算进「能腾出」的规则：能处理，而且一定能腾出整项；prune 这类只删一部分的不算，免得数字虚高 */
export const countsAsFreeable = (r: Pick<Rule, "risk" | "cleanup" | "frees">) => isActionable(r) && r.frees !== "some";

const under = (path: string, base: string) => path === base || path.startsWith(base === "/" ? "/" : base + "/");

/** 可清理字节的索引：层带的浅蓝填充、侧栏清单和汇总数字都从这里取 */
export interface CleanIndex {
  /** 一定能腾出整项的命中项，已去掉被别的命中项包含的那些，避免重复计算 */
  matches: Match[];
  rules: Map<string, Rule>;
  safe: number;
  caution: number;
  total: number;
  /** path 下可清理的字节；path 本身在某个命中项里时整块算 */
  under: Measure;
  /** path 下的命中项，大的在前 */
  matchesUnder(path: string): Match[];
}

/** 去掉被别的项包含的项：把 / 换成最小的字符再排序，被包含的路径就紧跟在包含它的路径后面 */
function outermost<T extends { path: string }>(items: T[]): T[] {
  const sorted = items
    .map((m) => ({ m, key: m.path.replaceAll("/", "\u0000") }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((x) => x.m);
  const out: T[] = [];
  for (const m of sorted) {
    const last = out[out.length - 1];
    if (last && under(m.path, last.path)) continue;
    out.push(m);
  }
  return out;
}

/** 一组路径在某个目录下占了多少字节；目录本身在某一项里面时整块算 */
export type Measure = (path: string, size: number) => number;
export function measure(items: Array<{ path: string; size: number }>): Measure {
  const list = outermost(items);
  return (path, size) => {
    let sum = 0;
    for (const m of list) {
      if (under(m.path, path)) sum += m.size;
      else if (under(path, m.path)) return size;
    }
    return Math.min(sum, size);
  };
}

export function buildCleanIndex(s: Suggestions): CleanIndex {
  const rules = new Map(s.rules.map((r) => [r.id, r]));
  const matches = outermost(
    s.matches.filter((m) => {
      const rule = rules.get(m.ruleId) ?? { risk: "info" as const, cleanup: "none" as const };
      // 命令规则里查不到命令的项（例如 nvm 的默认版本）点不了，不算
      return m.mark !== "ignored" && countsAsFreeable(rule) && (rule.cleanup !== "command" || !!m.command);
    }),
  );
  let safe = 0;
  let caution = 0;
  for (const m of matches) {
    if (rules.get(m.ruleId)!.risk === "safe") safe += m.size;
    else caution += m.size;
  }
  return {
    matches,
    rules,
    safe,
    caution,
    total: safe + caution,
    under: measure(matches),
    matchesUnder(path) {
      return matches.filter((m) => under(m.path, path) || under(path, m.path)).sort((a, b) => b.size - a.size);
    },
  };
}

export interface RuleGroup {
  rule: Rule;
  total: number;
  items: Match[];
}

/** 按规则汇总可清理的命中项，大的在前（侧栏和磁盘页共用） */
export function groupByRule(clean: CleanIndex): RuleGroup[] {
  const map = new Map<string, { total: number; items: Match[] }>();
  for (const m of clean.matches) {
    const g = map.get(m.ruleId) ?? { total: 0, items: [] };
    g.total += m.size;
    g.items.push(m);
    map.set(m.ruleId, g);
  }
  return [...map.entries()]
    .map(([id, g]) => ({ rule: clean.rules.get(id)!, ...g, items: g.items.sort((a, b) => b.size - a.size) }))
    .sort((a, b) => b.total - a.total);
}
