import type { NodeView } from "../api";
import { t } from "../i18n";

/** 面包屑：每一级都可点击返回 */
export function Breadcrumb({ view, onOpen }: { view: NodeView; onOpen: (path: string) => void }) {
  // 扫描根不一定是 /（例如用 DISKBOARD_SCAN_ROOT 指定了目录），路径都以它为前缀
  const root = view.snapshot.displayRoot;
  const base = root === "/" ? "" : root.replace(/\/$/, "");
  const parts = view.ancestors.slice(1).map((a) => a.name);
  const crumbs = [
    { label: root === "/" ? t.disk.root : root, path: root },
    ...parts.map((name, i) => ({ label: name, path: `${base}/${parts.slice(0, i + 1).join("/")}` })),
  ];
  return (
    <nav className="breadcrumb" aria-label={t.a11y.breadcrumb}>
      {crumbs.map((c, i) => (
        <span key={c.path}>
          {i > 0 && <i className="sep">›</i>}
          {i === crumbs.length - 1 ? (
            <b>{c.label}</b>
          ) : (
            <button onClick={() => onOpen(c.path)}>{c.label}</button>
          )}
        </span>
      ))}
    </nav>
  );
}
