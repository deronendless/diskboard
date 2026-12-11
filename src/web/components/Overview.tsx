import type { SnapshotMeta } from "../api";
import { bytes, count, percent } from "../format";
import { t } from "../i18n";
import { useTooltip } from "./Tooltip";
import { DeniedList } from "./DeniedList";

/**
 * 磁盘总览：把 APFS 容器总容量拆成 扫描到 / 未计入 / 其他卷 / 可用 四段。
 * 数字取自扫描开始时的卷信息，与扫描结果同一时刻，避免对不上。
 */
export function Overview({ snapshot: s }: { snapshot: SnapshotMeta }) {
  const tip = useTooltip();
  const scanned = Math.min(s.size, s.volumeUsed);
  const unaccounted = Math.max(0, s.volumeUsed - s.size);
  const other = Math.max(0, s.volumeTotal - s.volumeUsed - s.volumeFree);
  const segments = [
    { key: "scanned", label: t.overview.scanned, value: scanned, cls: "seg-scanned" },
    { key: "unaccounted", label: t.overview.unaccounted, value: unaccounted, cls: "seg-unaccounted" },
    { key: "other", label: t.overview.otherVolumes, value: other, cls: "seg-other" },
    { key: "free", label: t.overview.free, value: s.volumeFree, cls: "seg-free" },
  ];

  return (
    <section className="card overview">
      <div className="overview-head">
        <h2>{t.overview.title}</h2>
        <span className="muted">
          {t.overview.total} {bytes(s.volumeTotal)}
        </span>
      </div>

      <div className="stackbar" onMouseLeave={tip.hide}>
        {segments.map((seg) =>
          seg.value > 0 ? (
            <div
              key={seg.key}
              className={`seg ${seg.cls}`}
              style={{ flexGrow: seg.value }}
              onMouseMove={(e) =>
                tip.show(
                  e,
                  <>
                    <strong>{seg.label}</strong>
                    <div>
                      {bytes(seg.value)} · {percent(seg.value, s.volumeTotal)}
                    </div>
                  </>,
                )
              }
            />
          ) : null,
        )}
      </div>

      <ul className="legend">
        {segments.map((seg) => (
          <li key={seg.key}>
            <span className={`swatch ${seg.cls}`} />
            <span className="legend-label">{seg.label}</span>
            <span className="legend-value">{bytes(seg.value)}</span>
            <span className="muted">{percent(seg.value, s.volumeTotal)}</span>
          </li>
        ))}
      </ul>

      <div className="overview-notes">
        <div>
          <strong>
            {t.overview.scanned} {bytes(s.size)}
          </strong>
          <span className="muted">
            {" "}
            · {t.overview.filesCount(count(s.files))} · {t.overview.dirsCount(count(s.dirs))}
          </span>
        </div>
        {unaccounted > 0 && (
          <div className="unaccounted">
            <span>
              <strong>
                {t.overview.unaccounted} {bytes(unaccounted)}
              </strong>
              {" · "}
              {t.overview.unaccountedHint}
            </span>
            <ul>
              {s.denied > 0 && <li>{t.overview.deniedDirs(s.denied)}</li>}
              <li>{s.localSnapshots > 0 ? t.overview.localSnapshots(s.localSnapshots) : t.overview.noLocalSnapshots}</li>
              <li>{t.overview.systemProtected}</li>
            </ul>
            {s.denied > 0 && <DeniedList snapshotId={s.id} count={s.denied} />}
          </div>
        )}
        <p className="muted small">{t.overview.cloneNote}</p>
      </div>
      {tip.node}
    </section>
  );
}
