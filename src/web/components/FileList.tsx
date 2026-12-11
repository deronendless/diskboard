import type { NodeView } from "../api";
import { bytes, date } from "../format";
import { t } from "../i18n";

/** 当前目录里记录到的最大文件（≥1MB 的前 20 个，以及所有 ≥50MB 的） */
export function FileList({ view }: { view: NodeView }) {
  return (
    <div className="filelist">
      <h3>{t.table.largestFiles}</h3>
      {view.files.length === 0 ? (
        <p className="muted small">{t.table.noFiles}</p>
      ) : (
        <ul>
          {view.files.map((f) => (
            <li key={f.name}>
              <span className="name" title={f.name}>
                📄 {f.name}
              </span>
              <span className="muted">{date(f.mtime)}</span>
              <span className="strong">{bytes(f.size)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
