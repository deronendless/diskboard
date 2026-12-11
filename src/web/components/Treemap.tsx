import { useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, treemap, treemapSquarify, type HierarchyRectangularNode } from "d3-hierarchy";
import { TREE_LIMIT, type TreeNode } from "../api";
import { bytes, percent } from "../format";
import { t } from "../i18n";
import { useTooltip } from "./Tooltip";

interface Datum {
  name: string;
  /** 只有叶子有 value；分组的值由子项求和 */
  value?: number;
  size: number;
  path: string | null;
  denied?: boolean;
  /** 「其余」块：前 N 项之外的目录和散落文件 */
  rest?: boolean;
  children?: Datum[];
}

const HEIGHT = 520;
const HEADER = 18;
/** 与 api.tree 的 limit 一致：子目录数小于它说明全部取到了，剩余部分只有散落文件 */
const LIMIT = TREE_LIMIT;

/** 把两层目录树转成 d3 层级数据；每层补一个「其余」块，让面积之和等于目录总大小 */
function toDatum(node: TreeNode, path: string, depth: number): Datum {
  const base = path === "/" ? "" : path;
  const kids = node.children ?? [];
  if (depth === 0 || kids.length === 0) {
    return { name: node.name, value: node.size, size: node.size, path, denied: node.denied };
  }
  const children: Datum[] = kids.map((c) => toDatum(c, `${base}/${c.name}`, depth - 1));
  const rest = node.size - kids.reduce((s, c) => s + c.size, 0);
  const label = kids.length < LIMIT ? t.treemap.loose : t.treemap.rest;
  if (rest > 0) children.push({ name: label, value: rest, size: rest, path: null, rest: true });
  return { name: node.name, size: node.size, path, denied: node.denied, children };
}

export function Treemap({ tree, basePath, onOpen }: { tree: TreeNode; basePath: string; onOpen: (p: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const tip = useTooltip();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const nodes = useMemo(() => {
    if (!width) return [];
    const root = hierarchy<Datum>(toDatum(tree, basePath, 2))
      .sum((d) => (d.children ? 0 : (d.value ?? 0)))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const layout = treemap<Datum>()
      .tile(treemapSquarify)
      .size([width, HEIGHT])
      .round(true)
      .paddingInner(2)
      // 分组足够大时留出标题栏
      .paddingTop((n) => (n.depth === 1 && n.y1 - n.y0 > 48 && n.x1 - n.x0 > 60 ? HEADER : 2))
      .paddingRight((n) => (n.depth === 1 ? 2 : 0))
      .paddingBottom((n) => (n.depth === 1 ? 2 : 0))
      .paddingLeft((n) => (n.depth === 1 ? 2 : 0));
    return layout(root).descendants().filter((n) => n.depth > 0) as HierarchyRectangularNode<Datum>[];
  }, [tree, basePath, width]);

  const total = tree.size;

  return (
    <div className="treemap-wrap">
      <div className="treemap-head">
        <h3>{t.treemap.title}</h3>
        <span className="muted small">{t.treemap.hint}</span>
      </div>
      <div ref={ref} className="treemap" style={{ height: HEIGHT }} onMouseLeave={tip.hide}>
        {nodes.map((n) => {
          const w = n.x1 - n.x0;
          const h = n.y1 - n.y0;
          if (w < 1 || h < 1) return null;
          const d = n.data;
          const isGroup = !!n.children;
          const cls = [
            "tm-node",
            isGroup ? "tm-group" : n.depth === 1 ? "tm-leaf tm-top" : "tm-leaf",
            d.rest ? "tm-rest" : "",
            d.denied ? "tm-denied" : "",
            d.path ? "clickable" : "",
          ].join(" ");
          const showLabel = isGroup ? h > 48 && w > 60 : w > 46 && h > 30;
          return (
            <div
              key={`${n.depth}-${d.path ?? `rest-${n.parent?.data.path}`}`}
              className={cls}
              style={{ left: n.x0, top: n.y0, width: w, height: h }}
              onClick={(e) => {
                e.stopPropagation();
                if (d.path) onOpen(d.path);
              }}
              onMouseMove={(e) => {
                e.stopPropagation();
                tip.show(
                  e,
                  <>
                    <strong>{d.rest ? `${n.parent?.data.name ?? ""} · ${d.name}` : d.name}</strong>
                    <div>
                      {bytes(d.size)} · {percent(d.size, total)}
                    </div>
                    {d.path && <div className="muted small tip-path">{d.path}</div>}
                    {d.denied && <div className="small">🔒 {t.table.denied}</div>}
                  </>,
                );
              }}
            >
              {showLabel && (
                <div className="tm-label">
                  <span className="tm-name">{d.name}</span>
                  {(!isGroup || w > 140) && <span className="tm-size">{bytes(d.size)}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {tip.node}
    </div>
  );
}
