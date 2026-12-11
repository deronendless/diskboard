import { useState } from "react";
import { api } from "../api";
import { t } from "../i18n";

/** 可展开的无权限目录清单：首次展开时才加载 */
export function DeniedList({ snapshotId, count }: { snapshotId: number; count: number }) {
  const [paths, setPaths] = useState<string[] | null>(null);
  const onToggle = async (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (e.currentTarget.open && !paths) setPaths((await api.denied(snapshotId)).paths);
  };
  return (
    <details className="denied-list" onToggle={onToggle}>
      <summary>{t.overview.showDenied(count)}</summary>
      <p className="muted small">{t.overview.deniedFix}</p>
      {paths ? (
        <ul>
          {paths.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : (
        <p className="muted small">…</p>
      )}
    </details>
  );
}
