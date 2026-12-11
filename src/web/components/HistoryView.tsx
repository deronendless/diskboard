import { useEffect, useMemo, useState } from "react";
import { api, type AppState, type DiffRow, type DiffView, type SnapshotMeta } from "../api";
import { bytes, count, dateTime, duration, signedBytes } from "../format";
import { t } from "../i18n";

const THRESHOLDS = [10e6, 100e6, 1e9];

interface Props {
  state: AppState;
  onChanged: () => Promise<void>;
  onBrowse: (path: string) => void;
}

export function HistoryView({ state, onChanged, onBrowse }: Props) {
  const done = state.snapshots.filter((s) => s.status === "done");
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);

  // 默认对比最近两次；选中的快照被删掉后回到默认
  const ids = done.map((s) => s.id).join(",");
  useEffect(() => {
    const has = (id: number | null) => id != null && done.some((s) => s.id === id);
    if (!has(toId)) setToId(done[0]?.id ?? null);
    if (!has(fromId)) setFromId(done[1]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const from = done.find((s) => s.id === fromId);
  const to = done.find((s) => s.id === toId);

  return (
    <div className="history">
      <SnapshotList state={state} onChanged={onChanged} />
      <section className="card">
        <div className="section-head">
          <h2>{t.history.compare}</h2>
          {done.length >= 2 && (
            <div className="filters">
              <SnapshotSelect label={t.history.from} snapshots={done} value={fromId} onChange={setFromId} />
              <span className="muted">→</span>
              <SnapshotSelect label={t.history.to} snapshots={done} value={toId} onChange={setToId} />
            </div>
          )}
        </div>
        {done.length < 2 || !from || !to ? (
          <p className="muted">{t.history.needTwo}</p>
        ) : (
          <Compare from={from} to={to} onBrowse={onBrowse} />
        )}
      </section>
    </div>
  );
}

function SnapshotSelect({
  label,
  snapshots,
  value,
  onChange,
}: {
  label: string;
  snapshots: SnapshotMeta[];
  value: number | null;
  onChange: (id: number) => void;
}) {
  return (
    <label className="select-label">
      <span className="muted small">{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(Number(e.target.value))}>
        {snapshots.map((s) => (
          <option key={s.id} value={s.id}>
            {dateTime(s.startedAt)}
            {s.pinned ? " ★" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

function SnapshotList({ state, onChanged }: { state: AppState; onChanged: () => Promise<void> }) {
  const runningId = state.scan?.snapshotId;
  return (
    <section className="card">
      <div className="section-head">
        <h2>{t.history.snapshots}</h2>
        <span className="muted small">{t.history.keepNote}</span>
      </div>
      <table className="items history-table">
        <thead>
          <tr>
            <th>{t.history.time}</th>
            <th className="num">{t.history.duration}</th>
            <th className="num">{t.history.scanned}</th>
            <th className="num">{t.history.files}</th>
            <th className="num">{t.history.used}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {state.snapshots.map((s) => (
            <tr key={s.id}>
              <td>
                {dateTime(s.startedAt)}
                {s.pinned && <span className="pin-mark"> ★ {t.history.pinned}</span>}
              </td>
              <td className="num muted">{s.finishedAt ? duration(s.finishedAt - s.startedAt) : "—"}</td>
              <td className="num strong">{s.status === "done" ? bytes(s.size) : "—"}</td>
              <td className="num muted">{s.status === "done" ? count(s.files) : "—"}</td>
              <td className="num muted">{bytes(s.volumeUsed)}</td>
              <td className="row-actions">
                {s.id === runningId ? (
                  <span className="muted">{t.history.running}</span>
                ) : (
                  <>
                    <button
                      className="link small"
                      onClick={async () => {
                        await api.pin(s.id, !s.pinned);
                        await onChanged();
                      }}
                    >
                      {s.pinned ? t.history.unpin : t.history.pin}
                    </button>
                    <button
                      className="link small danger"
                      onClick={async () => {
                        if (!confirm(t.history.deleteConfirm(dateTime(s.startedAt)))) return;
                        await api.deleteSnapshot(s.id);
                        await onChanged();
                      }}
                    >
                      {t.history.delete}
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Compare({ from, to, onBrowse }: { from: SnapshotMeta; to: SnapshotMeta; onBrowse: (p: string) => void }) {
  const [threshold, setThreshold] = useState(100e6);
  const [hot, setHot] = useState<DiffRow[] | null>(null);
  const [path, setPath] = useState("/");
  const [view, setView] = useState<DiffView | null>(null);

  useEffect(() => {
    let stale = false;
    setHot(null);
    api.hotspots(from.id, to.id, threshold).then((r) => !stale && setHot(r.rows));
    return () => {
      stale = true;
    };
  }, [from.id, to.id, threshold]);

  useEffect(() => {
    let stale = false;
    api
      .diff(from.id, to.id, path)
      .then((v) => !stale && setView(v))
      .catch(() => !stale && setPath("/"));
    return () => {
      stale = true;
    };
  }, [from.id, to.id, path]);

  const grew = hot?.filter((r) => r.delta > 0) ?? [];
  const shrank = hot?.filter((r) => r.delta < 0) ?? [];
  const drill = (p: string) => {
    setPath(p);
    document.getElementById("drill")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <div className="summary-tiles compare-tiles">
        <DeltaTile label={t.history.deltaScanned} delta={to.size - from.size} />
        <DeltaTile label={t.history.deltaUsed} delta={to.volumeUsed - from.volumeUsed} />
        <DeltaTile label={t.history.deltaFree} delta={to.volumeFree - from.volumeFree} invert />
      </div>

      <div className="section-head">
        <div>
          <h3>{t.history.hotspots}</h3>
          <span className="muted small">{t.history.hotspotsHint}</span>
        </div>
        <div className="filters">
          <span className="muted small">{t.history.threshold}</span>
          {THRESHOLDS.map((v) => (
            <button key={v} className={`chip ${threshold === v ? "on" : ""}`} onClick={() => setThreshold(v)}>
              {bytes(v)}
            </button>
          ))}
        </div>
      </div>

      {!hot ? (
        <p className="muted">…</p>
      ) : (
        <div className="hot-grid">
          <HotList title={`↑ ${t.history.grew}`} rows={grew} onDrill={drill} onBrowse={onBrowse} />
          <HotList title={`↓ ${t.history.shrank}`} rows={shrank} onDrill={drill} onBrowse={onBrowse} />
        </div>
      )}

      <div id="drill" className="drill">
        <h3>{t.history.drill}</h3>
        {view && <DiffTable view={view} onOpen={setPath} />}
      </div>
    </>
  );
}

function DeltaTile({ label, delta, invert = false }: { label: string; delta: number; invert?: boolean }) {
  // 变大（或可用空间变小）用增长色；箭头和正负号保证不只靠颜色
  const bad = invert ? delta < 0 : delta > 0;
  return (
    <div>
      <span className="muted">{label}</span>{" "}
      <strong className={`tile-value ${delta === 0 ? "" : bad ? "delta-up" : "delta-down"}`}>
        {delta > 0 ? "↑ " : delta < 0 ? "↓ " : ""}
        {signedBytes(delta)}
      </strong>
    </div>
  );
}

function StatusTag({ row }: { row: DiffRow }) {
  if (row.status === "added") return <span className="tag">{t.history.added}</span>;
  if (row.status === "removed") return <span className="tag">{t.history.removed}</span>;
  return null;
}

function HotList({
  title,
  rows,
  onDrill,
  onBrowse,
}: {
  title: string;
  rows: DiffRow[];
  onDrill: (p: string) => void;
  onBrowse: (p: string) => void;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.delta)));
  return (
    <div>
      <h4>{title}</h4>
      {rows.length === 0 ? (
        <p className="muted small">{t.history.noChange}</p>
      ) : (
        <ul className="hot-list">
          {rows.slice(0, 50).map((r) => (
            <li key={r.path}>
              <div className="hot-path">
                <button className="link path" title={r.path} onClick={() => onDrill(r.path)}>
                  <span className="path-dir">{r.path.slice(0, r.path.lastIndexOf("/") + 1)}</span>
                  <strong>{r.name}</strong>
                </button>
                <StatusTag row={r} />
                {r.status !== "removed" && (
                  <button className="link small" onClick={() => onBrowse(r.path)}>
                    {t.history.browse}
                  </button>
                )}
              </div>
              <div className="hot-nums">
                <span className="muted small">
                  {bytes(r.oldSize)} → {bytes(r.newSize)}
                </span>
                <strong>{signedBytes(r.delta)}</strong>
              </div>
              <span className={`delta-bar ${r.delta > 0 ? "up" : "down"}`} style={{ width: `${(Math.abs(r.delta) / max) * 100}%` }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DiffTable({ view, onOpen }: { view: DiffView; onOpen: (p: string) => void }) {
  const parts = view.node.path.split("/").filter(Boolean);
  const crumbs = [{ label: "/", path: "/" }, ...parts.map((name, i) => ({ label: name, path: "/" + parts.slice(0, i + 1).join("/") }))];
  const max = useMemo(() => Math.max(1, ...view.children.map((c) => Math.abs(c.delta))), [view]);
  return (
    <>
      <nav className="breadcrumb small-crumb">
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
        <span className="muted crumb-size">
          {bytes(view.node.oldSize)} → {bytes(view.node.newSize)} · {signedBytes(view.node.delta)}
        </span>
      </nav>
      <div className="table-wrap">
        <table className="dirtable diff-table">
          <thead>
            <tr>
              <th>{t.table.name}</th>
              <th className="num">{t.history.old}</th>
              <th className="num">{t.history.new}</th>
              <th className="num">{t.history.delta}</th>
              <th className="bar-col" />
            </tr>
          </thead>
          <tbody>
            {view.children.slice(0, 300).map((c) => (
              <tr
                key={c.path}
                className={c.hasChildren ? "clickable" : undefined}
                onClick={() => c.hasChildren && onOpen(c.path)}
                tabIndex={c.hasChildren ? 0 : undefined}
                onKeyDown={(e) => e.key === "Enter" && c.hasChildren && onOpen(c.path)}
              >
                <td className="name-cell">
                  <span className="name" title={c.name}>
                    📁 {c.name}
                  </span>
                  <StatusTag row={c} />
                </td>
                <td className="num muted">{c.status === "added" ? "—" : bytes(c.oldSize)}</td>
                <td className="num muted">{c.status === "removed" ? "—" : bytes(c.newSize)}</td>
                <td className="num strong">{c.delta === 0 ? <span className="muted">{t.history.unchanged}</span> : signedBytes(c.delta)}</td>
                <td className="bar-col">
                  {c.delta !== 0 && (
                    <span className={`delta-bar ${c.delta > 0 ? "up" : "down"}`} style={{ width: `${(Math.abs(c.delta) / max) * 100}%` }} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
