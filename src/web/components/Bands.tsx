import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TreeNode } from "../api";
import type { Measure } from "../cleanable";
import { bytes, percent } from "../format";
import { t } from "../i18n";
import { useTooltip } from "./Tooltip";
import { Icon, hue } from "./Icon";

/**
 * 层带：当前目录摊成一条条横带，最上面一条是当前目录，往下一条是一层子目录。
 * 格子宽度就是占用；第一层每个分支一种颜色，子目录跟着分支走；能清理的部分从格子左边用同色深一档填起。
 * 太小的目录不画，父格子里留出的空白就是它们和散落文件。
 */
interface Cell {
  name: string;
  path: string;
  size: number;
  denied: boolean;
  depth: number;
  /** 在整条里的起点和宽度，都是 0–1 */
  x: number;
  w: number;
  cl: number;
  /** 颜色：-1 是当前目录本身，其余是第一层分支的序号 */
  hue: number;
}

/** 每一层的高度：越往下越矮 */
const BAND = [44, 100, 74, 54, 42];
const GAP = 5;
/** 小于当前目录这个比例的不画 */
const MIN_SHARE = 0.01;
/** 比这窄的格子不画（像素） */
const MIN_PX = 22;

const join = (base: string, name: string) => (base === "/" ? `/${name}` : `${base}/${name}`);

interface Props {
  tree: TreeNode;
  basePath: string;
  /** 最上面一条显示的名字（扫描根显示成“磁盘”） */
  label: string;
  under: Measure;
  onOpen: (path: string) => void;
  onUp?: () => void;
}

export function Bands({ tree, basePath, label, under, onOpen, onUp }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const tip = useTooltip();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { cells, rows } = useMemo(() => {
    const out: Cell[] = [];
    const min = tree.size * MIN_SHARE;
    let rows = 0;
    const walk = (n: TreeNode, path: string, depth: number, x: number, h: number) => {
      const w = tree.size ? n.size / tree.size : 0;
      out.push({ name: n.name, path, size: n.size, denied: n.denied, depth, x, w, cl: under(path, n.size), hue: h });
      rows = Math.max(rows, depth);
      if (depth >= BAND.length - 1) return;
      let cx = x;
      (n.children ?? []).every((k, i) => {
        if (k.size < min) return false; // 子目录按大小排好了
        walk(k, join(path, k.name), depth + 1, cx, depth === 0 ? i : h);
        cx += k.size / tree.size;
        return true;
      });
    };
    walk(tree, basePath, 0, 0, -1);
    return { cells: out, rows };
  }, [tree, basePath, under]);

  const top = (d: number) => BAND.slice(0, d).reduce((s, h) => s + h + GAP, 0);
  const height = top(rows) + BAND[rows]!;

  const tipFor = (c: Cell): ReactNode => (
    <>
      <strong>{c.depth === 0 ? label : c.name}</strong>
      <div>
        {bytes(c.size)}
        {c.depth > 0 && `${t.punct.comma}${t.bands.share(percent(c.size, tree.size))}`}
      </div>
      {c.cl > 0 && <div className="tip-acc">{t.bands.cleanable(bytes(c.cl))}</div>}
      {c.denied && <div>{t.table.denied}</div>}
      {c.depth === 0 && onUp && <div className="tip-hint">{t.bands.up}</div>}
    </>
  );

  return (
    <div
      ref={ref}
      className="bands"
      style={{ height }}
      role="img"
      aria-label={t.bands.aria(label)}
      onMouseLeave={() => {
        tip.hide();
        setHover(null);
      }}
    >
      {width > 0 &&
        cells.map((c) => {
          const px = c.w * width;
          if (c.depth > 0 && px < MIN_PX) return null;
          const lit = !!hover && (hover === c.path || hover.startsWith(c.path === "/" ? "/" : c.path + "/"));
          const root = c.depth === 0;
          const cls = [
            "cell",
            `d${c.depth}`,
            hover ? (lit ? "on" : "dim") : "",
            root ? (onUp ? "go" : "") : "go",
            c.denied ? "denied" : "",
          ].join(" ");
          return (
            <div
              key={c.path}
              className={cls}
              style={
                {
                  left: `${c.x * 100}%`,
                  width: `${c.w * 100}%`,
                  top: top(c.depth),
                  height: BAND[c.depth],
                  "--h": c.hue < 0 ? "var(--root)" : hue(c.hue),
                } as React.CSSProperties
              }
              onMouseEnter={(e) => {
                setHover(c.path);
                tip.show(e, tipFor(c));
              }}
              onMouseMove={(e) => tip.show(e, tipFor(c))}
              onClick={() => {
                tip.hide();
                setHover(null);
                if (root) onUp?.();
                else onOpen(c.path);
              }}
            >
              {c.cl > 0 && <i className="cl" style={{ width: `${Math.min(1, c.cl / (c.size || 1)) * 100}%` }} />}
              {(root || px >= 52) && <span className="c-n">{root ? label : c.name}</span>}
              {(root || (px >= 84 && c.depth < 4)) && <span className="c-v">{bytes(c.size)}</span>}
              {root && onUp && (
                <span className="c-up">
                  <Icon name="up" size={12} />
                  {t.bands.upShort}
                </span>
              )}
            </div>
          );
        })}
      {tip.node}
    </div>
  );
}
