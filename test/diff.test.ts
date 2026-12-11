import { describe, expect, test } from "bun:test";
import { diffChildren, hotspots, type DiffSource } from "../src/server/diff";
import type { DirRow } from "../src/server/store";

const MB = 1e6;

/** { 名字: 大小 } 或 { 名字: [大小, 子目录] }；目录大小按子目录之和加自身文件计算 */
type Spec = { [name: string]: number | [number, Spec] };

/** 两次快照的 id 故意错开，确认对比只按路径对齐 */
function fake(spec: Spec, idOffset: number): DiffSource {
  const rows = new Map<number, DirRow>();
  let next = idOffset;
  const build = (parentId: number | null, name: string, own: number, kids: Spec): DirRow => {
    const id = next++;
    const r: DirRow = { id, parentId, name, size: own, apparent: own, files: 1, dirs: 0, mtime: 0, denied: false, deniedCount: 0 };
    rows.set(id, r);
    for (const [k, v] of Object.entries(kids)) {
      const [ownK, sub] = typeof v === "number" ? [v, {}] : v;
      const c = build(id, k, ownK, sub);
      r.size += c.size;
      r.dirs += c.dirs + 1;
    }
    return r;
  };
  const root = build(null, "/", 0, spec);
  const children = (id: number) => [...rows.values()].filter((r) => r.parentId === id);
  return {
    meta: { rootId: root.id, displayRoot: "/" },
    dir: (id) => rows.get(id) ?? null,
    children,
    findByPath: (p) => {
      let cur: DirRow | undefined = root;
      for (const name of p.split("/").filter(Boolean)) cur = cur && children(cur.id).find((c) => c.name === name);
      return cur ?? null;
    },
  };
}

const before = fake(
  {
    Users: [0, {
      me: [0, {
        Library: [0, { Caches: [0, { a: 100 * MB, b: 50 * MB }], Logs: 10 * MB }],
        Projects: [0, { app: [0, { node_modules: 300 * MB, src: 5 * MB }] }],
        old: 400 * MB,
      }],
    }],
  },
  1,
);

const after = fake(
  {
    Users: [0, {
      me: [0, {
        // Caches 下 a 涨了 900MB；b 和 Logs 不变
        Library: [0, { Caches: [0, { a: 1000 * MB, b: 50 * MB }], Logs: 10 * MB }],
        // node_modules 被删，src 不变
        Projects: [0, { app: [0, { src: 5 * MB }] }],
        // old 不变；新增 Movies 120MB
        old: 400 * MB,
        Movies: [0, { x: 60 * MB, y: 60 * MB }],
      }],
    }],
  },
  1000,
);

describe("diffChildren", () => {
  test("按名字对齐子目录，按变化量排序，标出新增和消失", () => {
    const res = diffChildren(before, after, "/Users/me")!;
    expect(res.node.delta).toBe(900 * MB - 300 * MB + 120 * MB);
    expect(res.children.map((c) => [c.name, c.status, c.delta / MB])).toEqual([
      ["Library", "changed", 900],
      ["Projects", "changed", -300],
      ["Movies", "added", 120],
      ["old", "changed", 0],
    ]);
  });

  test("一侧不存在的目录也能对比", () => {
    const res = diffChildren(before, after, "/Users/me/Projects/app/node_modules")!;
    expect(res.node.status).toBe("removed");
    expect(res.node.delta).toBe(-300 * MB);
    expect(diffChildren(before, after, "/nope")).toBeNull();
  });
});

describe("hotspots", () => {
  test("沿显著变化往下走，报告最深一层；新增和消失整体报告", () => {
    const rows = hotspots(before, after, 100 * MB);
    expect(rows.map((r) => [r.path, r.status, r.delta / MB])).toEqual([
      ["/Users/me/Library/Caches/a", "changed", 900],
      ["/Users/me/Projects/app/node_modules", "removed", -300],
      ["/Users/me/Movies", "added", 120],
    ]);
  });

  test("阈值更高时只剩大的变化", () => {
    expect(hotspots(before, after, 500 * MB).map((r) => r.path)).toEqual(["/Users/me/Library/Caches/a"]);
  });

  test("变化分散在多个小目录时报告它们的父目录", () => {
    const a = fake({ d: [0, { x: 10 * MB, y: 10 * MB }] }, 1);
    const b = fake({ d: [0, { x: 70 * MB, y: 70 * MB }] }, 100);
    expect(hotspots(a, b, 100 * MB).map((r) => [r.path, r.delta / MB])).toEqual([["/d", 120]]);
  });
});
