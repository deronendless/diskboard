/**
 * 快照对比：两次快照的目录 id 互不相关，按路径（逐层按名字）对齐。
 *
 * - diffChildren：某个目录下各子目录的新旧大小，用于逐层下钻
 * - hotspots：从根开始只沿着变化量 ≥ 阈值的目录往下走，报告最深一层的显著变化，
 *   新增或消失的目录整体报告、不再往下展开
 */
import type { DirRow } from "./store";

export interface DiffSource {
  meta: { rootId: number | null; displayRoot: string };
  dir(id: number): DirRow | null;
  children(id: number, limit?: number): DirRow[];
  findByPath(path: string): DirRow | null;
}

export type DiffStatus = "added" | "removed" | "changed";

export interface DiffRow {
  name: string;
  path: string;
  oldSize: number;
  newSize: number;
  delta: number;
  oldFiles: number;
  newFiles: number;
  status: DiffStatus;
  /** 两边任一侧还有子目录，可以继续下钻 */
  hasChildren: boolean;
}

const ALL = 1_000_000;

const joinPath = (base: string, name: string) => `${base === "/" ? "" : base}/${name}`;

function row(name: string, path: string, a: DirRow | null, b: DirRow | null): DiffRow {
  const oldSize = a?.size ?? 0;
  const newSize = b?.size ?? 0;
  return {
    name,
    path,
    oldSize,
    newSize,
    delta: newSize - oldSize,
    oldFiles: a?.files ?? 0,
    newFiles: b?.files ?? 0,
    status: !a ? "added" : !b ? "removed" : "changed",
    hasChildren: (a?.dirs ?? 0) > 0 || (b?.dirs ?? 0) > 0,
  };
}

/** 按名字对齐两边的子目录 */
function pairChildren(oldSrc: DiffSource, newSrc: DiffSource, a: DirRow | null, b: DirRow | null) {
  const olds = new Map((a ? oldSrc.children(a.id, ALL) : []).map((d) => [d.name, d]));
  const news = new Map((b ? newSrc.children(b.id, ALL) : []).map((d) => [d.name, d]));
  const names = new Set([...olds.keys(), ...news.keys()]);
  return [...names].map((name) => ({ name, a: olds.get(name) ?? null, b: news.get(name) ?? null }));
}

export function diffChildren(oldSrc: DiffSource, newSrc: DiffSource, path: string): { node: DiffRow; children: DiffRow[] } | null {
  const a = oldSrc.findByPath(path);
  const b = newSrc.findByPath(path);
  if (!a && !b) return null;
  const name = path === "/" ? "/" : path.slice(path.lastIndexOf("/") + 1);
  const children = pairChildren(oldSrc, newSrc, a, b)
    .map(({ name, a, b }) => row(name, joinPath(path, name), a, b))
    .filter((r) => r.delta !== 0 || r.oldSize !== 0)
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || y.newSize - x.newSize);
  return { node: row(name, path, a, b), children };
}

export function hotspots(oldSrc: DiffSource, newSrc: DiffSource, threshold: number, maxVisits = 20_000): DiffRow[] {
  const ra = oldSrc.meta.rootId != null ? oldSrc.dir(oldSrc.meta.rootId) : null;
  const rb = newSrc.meta.rootId != null ? newSrc.dir(newSrc.meta.rootId) : null;
  if (!ra || !rb) return [];
  const out: DiffRow[] = [];
  const stack: Array<{ path: string; a: DirRow; b: DirRow }> = [{ path: "/", a: ra, b: rb }];
  let visits = 0;
  while (stack.length && visits++ < maxVisits) {
    const { path, a, b } = stack.pop()!;
    let significantChild = false;
    for (const c of pairChildren(oldSrc, newSrc, a, b)) {
      const r = row(c.name, joinPath(path, c.name), c.a, c.b);
      if (Math.abs(r.delta) < threshold) continue;
      significantChild = true;
      if (!c.a || !c.b) out.push(r); // 新增或消失：整体报告
      else stack.push({ path: r.path, a: c.a, b: c.b });
    }
    // 本目录变化显著，但没有哪个子目录单独达到阈值：变化分散在本目录的文件或很多小目录里
    if (!significantChild && path !== "/") out.push(row(path.slice(path.lastIndexOf("/") + 1), path, a, b));
  }
  return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
}
