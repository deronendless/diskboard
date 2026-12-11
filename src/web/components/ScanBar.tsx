import { useEffect, useState } from "react";
import type { AppState } from "../api";
import { bytes, count, dateTime, duration } from "../format";
import { t } from "../i18n";

export function ScanBar({ state, onStart, onCancel }: { state: AppState; onStart: () => void; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!state.scan) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state.scan]);

  if (state.scan) {
    const p = state.scan.progress;
    return (
      <div className="scanbar running">
        <span className="spinner" aria-hidden />
        <div className="scan-progress">
          <div>
            <strong>{t.scan.running}</strong> · {t.scan.files} {count(p.files)} · {t.scan.dirs} {count(p.dirs)} ·{" "}
            {t.scan.scanned} {bytes(p.bytes)} · {t.scan.elapsed} {duration(now - p.startedAt)}
          </div>
          <div className="current-path" title={p.currentPath}>
            {p.currentPath}
          </div>
        </div>
        <button className="btn" onClick={onCancel}>
          {t.scan.cancel}
        </button>
      </div>
    );
  }

  const last = state.latest;
  return (
    <div className="scanbar">
      {last && last.finishedAt && (
        <span className="muted">
          {t.scan.lastScan} {dateTime(last.finishedAt)} · {t.scan.duration} {duration(last.finishedAt - last.startedAt)}
        </span>
      )}
      <button className="btn primary" onClick={onStart}>
        {last ? t.scan.rescan : t.scan.start}
      </button>
    </div>
  );
}
