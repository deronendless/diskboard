import { useEffect, useState } from "react";
import type { AppState } from "../api";
import { bytes, count, dateTime, duration, shortDate } from "../format";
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
      <div className="scanbar running" role="status">
        <span className="spin" aria-hidden />
        <div className="scan-progress">
          <div>
            <b>{t.scan.running}</b>
            <span>
              {t.scan.files} {count(p.files)}
            </span>
            <span>
              {t.scan.scanned} {bytes(p.bytes)}
            </span>
            <span>
              {t.scan.elapsed} {duration(now - p.startedAt)}
            </span>
          </div>
          <div className="current-path" title={p.indexing ? undefined : p.currentPath}>
            {p.indexing ? t.scan.indexing : p.currentPath}
          </div>
        </div>
        <button className="ghost" onClick={onCancel}>
          {t.scan.cancel}
        </button>
      </div>
    );
  }

  const last = state.latest;
  return (
    <div className="scanbar">
      {last && last.finishedAt && (
        <span className="scan-meta" title={t.scan.lastScanAt(dateTime(last.finishedAt), duration(last.finishedAt - last.startedAt))}>
          {t.scan.lastScanShort(shortDate(last.finishedAt))}
        </span>
      )}
      <button className="ghost" onClick={onStart}>
        {last ? t.scan.rescan : t.scan.start}
      </button>
    </div>
  );
}
