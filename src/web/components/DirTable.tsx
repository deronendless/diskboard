import { useMemo, useState } from "react";
import type { Annotation, MarkInput, NodeView } from "../api";
import type { Measure } from "../cleanable";
import { RiskBadge } from "./RiskBadge";
import { Icon, Squircle, hue } from "./Icon";
import { bytes, count, date, percent } from "../format";
import { ruleText, t } from "../i18n";

type SortKey = "name" | "size" | "files" | "mtime";

interface Row {
  key: string;
  name: string;
  size: number;
  apparent: number;
  files: number;
  mtime: number;
  denied: boolean;
  /** 可进入的目录才有路径 */
  path: string | null;
  ann: Annotation | null;
}

/** 目录树表：当前目录的直接子目录，加一行「本目录下的文件」 */
export function DirTable({
  view,
  under,
  onOpen,
  onMark,
}: {
  view: NodeView;
  /** 某个目录下能清理的字节，用来在大小条上标出深色那段 */
  under?: Measure;
  onOpen: (path: string) => void;
  onMark: (m: MarkInput) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "size", desc: true });

  const rows = useMemo(() => {
    const base = view.path === "/" ? "" : view.path;
    const list: Row[] = view.children.map((c) => ({
      key: String(c.id),
      name: c.name,
      size: c.size,
      apparent: c.apparent,
      files: c.files,
      mtime: c.mtime,
      denied: c.denied,
      path: `${base}/${c.name}`,
      ann: { rule: c.rule, mark: c.mark },
    }));
    const childSize = view.children.reduce((s, c) => s + c.size, 0);
    const childApparent = view.children.reduce((s, c) => s + c.apparent, 0);
    const childFiles = view.children.reduce((s, c) => s + c.files, 0);
    const looseSize = view.node.size - childSize;
    if (looseSize > 0 && view.node.files - childFiles > 0) {
      list.push({
        key: "__loose",
        name: t.table.loose,
        size: looseSize,
        apparent: view.node.apparent - childApparent,
        files: view.node.files - childFiles,
        mtime: 0,
        denied: false,
        path: null,
        ann: null,
      });
    }
    const dir = sort.desc ? -1 : 1;
    return list.sort((a, b) =>
      sort.key === "name" ? a.name.localeCompare(b.name) * dir : (a[sort.key] - b[sort.key]) * dir,
    );
  }, [view, sort]);

  const max = Math.max(1, ...rows.map((r) => r.size));
  // 颜色跟着目录走：按大小排第几就用层带里同一种颜色，换排序也不变
  const rank = useMemo(() => new Map([...view.children].sort((a, b) => b.size - a.size).map((c, i) => [String(c.id), i])), [view]);
  const header = (key: SortKey, label: string, numeric = true) => (
    <th
      className={numeric ? "num" : undefined}
      aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}
    >
      <button className="th-btn" onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "name" }))}>
        {label}
        {sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );

  return (
    <div className="table-wrap">
      <table className="dirtable">
        <thead>
          <tr>
            <th className="mark-col" aria-label={t.mark.mark} />
            {header("name", t.table.name, false)}
            {header("size", t.table.size)}
            {header("mtime", t.table.mtime)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.key}
              style={{ "--h": r.path ? hue(rank.get(r.key) ?? 7) : hue(7) } as React.CSSProperties}
              className={r.path ? "clickable" : "loose"}
              onClick={() => r.path && onOpen(r.path)}
              tabIndex={r.path ? 0 : undefined}
              onKeyDown={(e) => e.key === "Enter" && r.path && onOpen(r.path)}
            >
              <td className="mark-col">
                {r.path && r.ann && r.ann.rule?.risk !== "danger" && (
                  <button
                    className={`icon-btn ${r.ann.mark === "marked" ? "on" : ""}`}
                    title={r.ann.mark === "marked" ? t.mark.unmark : t.mark.mark}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMark({
                        path: r.path!,
                        kind: "dir",
                        size: r.size,
                        status: r.ann!.mark === "marked" ? null : "marked",
                        ruleId: r.ann!.rule?.id,
                      });
                    }}
                  >
                    <Icon name={r.ann.mark === "marked" ? "marked" : "mark"} />
                  </button>
                )}
              </td>
              <td className="name-cell">
                <Squircle name="folder" color="var(--h)" size={28} />
                <span
                  className={r.path ? "name" : "name loose-name"}
                  title={`${r.name}\n${t.table.share} ${percent(r.size, view.node.size)} · ${t.table.files} ${count(r.files)}`}
                >
                  {r.name}
                </span>
                {r.denied && (
                  <span className="tag denied">
                    <Icon name="lock" size={12} />
                    {t.table.denied}
                  </span>
                )}
                {r.ann?.rule && (
                  <span className="rule-chip" title={ruleText(r.ann.rule).name}>
                    <RiskBadge risk={r.ann.rule.risk} compact />
                    {ruleText(r.ann.rule).name}
                  </span>
                )}
                <span className="sizebar" style={{ width: `${(r.size / max) * 100}%` }}>
                  {under && r.path && <i style={{ width: `${(Math.min(r.size, under(r.path, r.size)) / (r.size || 1)) * 100}%` }} />}
                </span>
              </td>
              <td className="num strong" title={t.table.apparentTip(bytes(r.apparent))}>
                {r.denied && r.files === 0 ? <span className="muted">{t.table.unknownSize}</span> : bytes(r.size)}
              </td>
              <td className="num muted">{date(r.mtime)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
