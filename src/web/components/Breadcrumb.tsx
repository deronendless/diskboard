import type { NodeView } from "../api";
import { bytes } from "../format";

/** 面包屑：每一级都可点击返回 */
export function Breadcrumb({ view, onOpen }: { view: NodeView; onOpen: (path: string) => void }) {
  const parts = view.ancestors.slice(1).map((a) => a.name);
  const crumbs = [{ label: "/", path: "/" }, ...parts.map((name, i) => ({ label: name, path: "/" + parts.slice(0, i + 1).join("/") }))];
  return (
    <nav className="breadcrumb" aria-label="当前位置">
      {crumbs.map((c, i) => (
        <span key={c.path}>
          {i > 1 && <span className="sep">/</span>}
          {i === crumbs.length - 1 ? (
            <strong>{c.label}</strong>
          ) : (
            <button className="link" onClick={() => onOpen(c.path)}>
              {c.label}
            </button>
          )}
        </span>
      ))}
      <span className="muted crumb-size">{bytes(view.node.size)}</span>
    </nav>
  );
}
