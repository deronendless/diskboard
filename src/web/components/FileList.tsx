import type { MarkInput, NodeView } from "../api";
import { RiskBadge } from "./RiskBadge";
import { Icon } from "./Icon";
import { bytes, date } from "../format";
import { ruleText, t } from "../i18n";

/** 当前目录里记录到的最大文件（≥1MB 的前 20 个，以及所有 ≥50MB 的） */
export function FileList({ view, onMark }: { view: NodeView; onMark: (m: MarkInput) => void }) {
  const base = view.path === "/" ? "" : view.path;
  return (
    <div className="filelist">
      <h3>{t.table.largestFiles}</h3>
      {view.files.length === 0 ? (
        <p className="muted small">{t.table.noFiles}</p>
      ) : (
        <ul>
          {view.files.map((f) => (
            <li key={f.name}>
              <span>
                {f.rule?.risk !== "danger" && (
                  <button
                    className={`icon-btn ${f.mark === "marked" ? "on" : ""}`}
                    title={f.mark === "marked" ? t.mark.unmark : t.mark.mark}
                    onClick={() =>
                      onMark({
                        path: `${base}/${f.name}`,
                        kind: "file",
                        size: f.size,
                        status: f.mark === "marked" ? null : "marked",
                        ruleId: f.rule?.id,
                      })
                    }
                  >
                    <Icon name={f.mark === "marked" ? "marked" : "mark"} />
                  </button>
                )}
              </span>
              <span className="name" title={f.name}>
                {f.name}
                {f.rule && (
                  <span className="rule-chip">
                    <RiskBadge risk={f.rule.risk} compact />
                    {ruleText(f.rule).name}
                  </span>
                )}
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
