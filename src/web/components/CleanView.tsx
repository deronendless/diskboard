import { useMemo, useState } from "react";
import { api, type CategoryId, type Mark, type Risk, type Rule, type SnapshotMeta, type Suggestions, type TrashItem, type TrashResult } from "../api";
import { bytes, date, dateTime } from "../format";
import { t } from "../i18n";
import { RiskBadge } from "./RiskBadge";

type Match = Suggestions["matches"][number];

interface Props {
  snapshot: SnapshotMeta;
  suggestions: Suggestions;
  marks: Mark[];
  totalFreed: number;
  category: CategoryId | null;
  onCategory: (c: CategoryId | null) => void;
  onChanged: () => Promise<void>;
  onBrowse: (path: string) => void;
}

const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

export function CleanView({ snapshot, suggestions, marks, totalFreed, category, onCategory, onChanged, onBrowse }: Props) {
  const [risk, setRisk] = useState<Risk | "all">("all");
  const [showIgnored, setShowIgnored] = useState(false);
  const [selected, setSelected] = useState<Map<string, TrashItem>>(new Map());
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [results, setResults] = useState<TrashResult[] | null>(null);

  const rules = useMemo(() => new Map(suggestions.rules.map((r) => [r.id, r])), [suggestions]);
  const marked = marks.filter((m) => m.status === "marked");
  const cleaned = marks.filter((m) => m.status === "cleaned").sort((a, b) => (b.cleanedAt ?? 0) - (a.cleanedAt ?? 0));
  const ignoredCount = suggestions.matches.filter((m) => m.mark === "ignored").length;

  const totals = useMemo(() => {
    let safe = 0;
    let caution = 0;
    for (const m of suggestions.matches) {
      if (m.mark === "ignored") continue;
      const r = rules.get(m.ruleId)!;
      if (r.risk === "safe") safe += m.size;
      if (r.risk === "caution") caution += m.size;
    }
    return { safe, caution };
  }, [suggestions, rules]);

  const groups = useMemo(() => {
    const map = new Map<string, Match[]>();
    for (const m of suggestions.matches) {
      if (!showIgnored && m.mark === "ignored") continue;
      const r = rules.get(m.ruleId)!;
      if (risk !== "all" && r.risk !== risk) continue;
      if (category && r.category !== category) continue;
      map.set(m.ruleId, [...(map.get(m.ruleId) ?? []), m]);
    }
    return [...map.entries()]
      .map(([id, items]) => ({ rule: rules.get(id)!, items, total: items.reduce((s, m) => s + m.size, 0) }))
      .sort((a, b) => b.total - a.total);
  }, [suggestions, rules, risk, category, showIgnored]);

  const toggle = (item: TrashItem, on: boolean) =>
    setSelected((s) => {
      const next = new Map(s);
      if (on) next.set(item.path, item);
      else next.delete(item.path);
      return next;
    });

  const setMark = async (m: { path: string; kind: "dir" | "file"; size: number; ruleId?: string }, status: "marked" | "ignored" | null, note?: string) => {
    await api.setMark({ ...m, status, note });
    if (status === "ignored") toggle({ ...m }, false);
    await onChanged();
  };

  const runTrash = async () => {
    setWorking(true);
    try {
      const res = await api.trash([...selected.values()]);
      setResults(res.results);
      const ok = new Set(res.results.filter((r) => r.ok).map((r) => r.path));
      setSelected((s) => new Map([...s].filter(([p]) => !ok.has(p))));
      await onChanged();
    } finally {
      setWorking(false);
      setConfirming(false);
    }
  };

  const selectedSize = [...selected.values()].reduce((s, i) => s + i.size, 0);
  const okResults = results?.filter((r) => r.ok) ?? [];
  const failed = results?.filter((r) => !r.ok) ?? [];

  return (
    <div className="clean">
      <section className="card clean-summary">
        <div className="summary-tiles">
          <div>
            <RiskBadge risk="safe" /> <strong className="tile-value">{bytes(totals.safe)}</strong>
          </div>
          <div>
            <RiskBadge risk="caution" /> <strong className="tile-value">{bytes(totals.caution)}</strong>
          </div>
          <div>
            <span className="muted">{t.clean.freed}</span> <strong className="tile-value">{bytes(totalFreed)}</strong>
          </div>
        </div>
        <p className="muted small">{t.clean.trashNote}</p>
        {snapshot.finishedAt && <p className="muted small">{t.clean.staleNote(dateTime(snapshot.finishedAt))}</p>}
        {suggestions.rulesError && (
          <div className="banner error">
            {t.clean.rulesError}
            {suggestions.rulesError}
          </div>
        )}
      </section>

      {results && (
        <div className={`banner ${failed.length ? "error" : "info"}`}>
          {okResults.length > 0 && (
            <div>{t.clean.resultOk(okResults.length, bytes(okResults.reduce((s, r) => s + (sizeOf(r.path, suggestions, marks) ?? 0), 0)))}</div>
          )}
          {failed.length > 0 && (
            <>
              <div>{t.clean.resultFail(failed.length)}</div>
              <ul className="result-list">
                {failed.map((r) => (
                  <li key={r.path}>
                    <code>{r.path}</code> — {r.message}
                  </li>
                ))}
              </ul>
            </>
          )}
          <button className="link" onClick={() => setResults(null)}>
            ✕
          </button>
        </div>
      )}

      <section className="card">
        <h2>{t.clean.myMarks}</h2>
        {marked.length === 0 ? (
          <p className="muted">{t.clean.noMarks}</p>
        ) : (
          <table className="items">
            <tbody>
              {marked.map((m) => (
                <MarkRow
                  key={m.path}
                  mark={m}
                  checked={selected.has(m.path)}
                  onCheck={(on) => toggle({ path: m.path, kind: m.kind, size: m.size, ruleId: m.ruleId ?? undefined }, on)}
                  onUnmark={() => setMark({ ...m, ruleId: m.ruleId ?? undefined }, null)}
                  onNote={(note) => setMark({ ...m, ruleId: m.ruleId ?? undefined }, "marked", note)}
                  onBrowse={onBrowse}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <h2>{t.clean.suggestions}</h2>
          <div className="filters">
            {(["all", "safe", "caution", "danger"] as const).map((r) => (
              <button key={r} className={`chip ${risk === r ? "on" : ""}`} onClick={() => setRisk(r)}>
                {r === "all" ? t.clean.all : <RiskBadge risk={r} />}
              </button>
            ))}
            <select value={category ?? ""} onChange={(e) => onCategory((e.target.value || null) as CategoryId | null)}>
              <option value="">{t.clean.allCategories}</option>
              {suggestions.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {t.categories[c.id]}
                </option>
              ))}
            </select>
            {ignoredCount > 0 && (
              <button className="link small" onClick={() => setShowIgnored((v) => !v)}>
                {showIgnored ? t.clean.hideIgnored : t.clean.showIgnored(ignoredCount)}
              </button>
            )}
          </div>
        </div>
        {groups.length === 0 && <p className="muted">{t.clean.empty}</p>}
        {groups.map((g) => (
          <RuleGroup
            key={g.rule.id}
            rule={g.rule}
            items={g.items}
            total={g.total}
            selected={selected}
            onToggle={toggle}
            onMark={setMark}
            onBrowse={onBrowse}
          />
        ))}
      </section>

      <section className="card">
        <details>
          <summary>
            <h2 className="inline">{t.clean.history}</h2> <span className="muted">{bytes(totalFreed)}</span>
          </summary>
          {cleaned.length === 0 ? (
            <p className="muted">{t.clean.noHistory}</p>
          ) : (
            <table className="items">
              <tbody>
                {cleaned.map((m) => (
                  <tr key={m.path}>
                    <td className="path-cell">
                      <code>{m.path}</code>
                    </td>
                    <td className="num">{bytes(m.freed)}</td>
                    <td className="num muted">{m.cleanedAt ? dateTime(m.cleanedAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </details>
      </section>

      {selected.size > 0 && (
        <div className="selection-bar">
          <span>{t.clean.selected(selected.size, bytes(selectedSize))}</span>
          <button className="btn" onClick={() => setSelected(new Map())}>
            {t.clean.clearSelection}
          </button>
          <button className="btn primary" onClick={() => setConfirming(true)}>
            {t.clean.trash}
          </button>
        </div>
      )}

      {confirming && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="modal">
            <h2 id="confirm-title">{t.clean.confirmTitle}</h2>
            <p>{t.clean.confirmBody(selected.size, bytes(selectedSize))}</p>
            <ul className="confirm-list">
              {[...selected.values()].slice(0, 12).map((i) => (
                <li key={i.path}>
                  <code>{i.path}</code> <span className="muted">{bytes(i.size)}</span>
                </li>
              ))}
              {selected.size > 12 && <li className="muted">{t.clean.confirmMore(selected.size - 12)}</li>}
            </ul>
            <p className="muted small">{t.clean.trashNote}</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setConfirming(false)} disabled={working}>
                {t.clean.cancel}
              </button>
              <button className="btn primary" onClick={runTrash} disabled={working} autoFocus>
                {working ? t.clean.working : t.clean.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function sizeOf(path: string, s: Suggestions, marks: Mark[]) {
  return s.matches.find((m) => m.path === path)?.size ?? marks.find((m) => m.path === path)?.size;
}

function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="command">
      <code>{command}</code>
      <button
        className="btn small"
        onClick={async () => {
          await navigator.clipboard.writeText(command);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? t.clean.copied : t.clean.copy}
      </button>
    </div>
  );
}

function RuleGroup({
  rule,
  items,
  total,
  selected,
  onToggle,
  onMark,
  onBrowse,
}: {
  rule: Rule;
  items: Match[];
  total: number;
  selected: Map<string, TrashItem>;
  onToggle: (i: TrashItem, on: boolean) => void;
  onMark: (m: { path: string; kind: "dir" | "file"; size: number; ruleId?: string }, status: "marked" | "ignored" | null) => Promise<void>;
  onBrowse: (path: string) => void;
}) {
  const [open, setOpen] = useState(items.length <= 3);
  const trashable = (m: Match) => rule.cleanup === "trash" && m.owned && m.mark !== "ignored";
  const selectable = items.filter(trashable);
  const allOn = selectable.length > 0 && selectable.every((m) => selected.has(m.path));
  const commands = [...new Set(items.map((m) => m.command).filter(Boolean))] as string[];
  const toItem = (m: Match): TrashItem => ({ path: m.path, kind: m.kind, size: m.size, ruleId: m.ruleId });

  return (
    <div className="rule-group">
      <div className="rule-head">
        <input
          type="checkbox"
          aria-label={rule.name}
          disabled={selectable.length === 0}
          checked={allOn}
          onChange={(e) => selectable.forEach((m) => onToggle(toItem(m), e.target.checked))}
        />
        <button className="rule-title" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="caret">{open ? "▾" : "▸"}</span>
          <RiskBadge risk={rule.risk} />
          <strong>{rule.name}</strong>
          <span className="muted small">{t.categories[rule.category]}</span>
          <span className="muted small">{t.clean.items(items.length)}</span>
        </button>
        <strong className="rule-total">{bytes(total)}</strong>
      </div>
      {open && (
        <div className="rule-body">
          {rule.description && <p className="small">{rule.description}</p>}
          {rule.cleanup === "command" && commands.length === 1 && (
            <>
              <p className="small muted">{t.clean.cleanupCommand}</p>
              <CommandBlock command={commands[0]!} />
            </>
          )}
          {rule.cleanup === "none" && <p className="small muted">{t.clean.cleanupNone}</p>}
          {rule.hint && <p className="small muted">{rule.hint}</p>}
          <table className="items">
            <tbody>
              {items.map((m) => (
                <tr key={m.path} className={m.mark === "ignored" ? "ignored" : undefined}>
                  <td className="check">
                    {trashable(m) ? (
                      <input
                        type="checkbox"
                        aria-label={m.path}
                        checked={selected.has(m.path)}
                        onChange={(e) => onToggle(toItem(m), e.target.checked)}
                      />
                    ) : rule.cleanup === "trash" && !m.owned ? (
                      <span className="tag" title={t.clean.notOwnedTip}>
                        {t.clean.notOwned}
                      </span>
                    ) : null}
                  </td>
                  <td className="path-cell">
                    <button className="link path" title={m.path} onClick={() => onBrowse(m.kind === "dir" ? m.path : parentOf(m.path))}>
                      <span className="path-dir">{parentOf(m.path)}/</span>
                      <strong>{m.name}</strong>
                    </button>
                    {rule.cleanup === "command" && commands.length > 1 && m.command && <CommandBlock command={m.command} />}
                  </td>
                  <td className="num muted">{date(m.mtime)}</td>
                  <td className="num strong">{bytes(m.size)}</td>
                  <td className="row-actions">
                    {rule.risk !== "danger" && (
                      <button
                        className={`icon-btn ${m.mark === "marked" ? "on" : ""}`}
                        title={m.mark === "marked" ? t.mark.unmark : t.mark.mark}
                        onClick={() => onMark(toItem(m), m.mark === "marked" ? null : "marked")}
                      >
                        {m.mark === "marked" ? "★" : "☆"}
                      </button>
                    )}
                    <button className="link small" onClick={() => onMark(toItem(m), m.mark === "ignored" ? null : "ignored")}>
                      {m.mark === "ignored" ? t.mark.unignore : t.mark.ignore}
                    </button>
                    <button className="link small" onClick={() => api.reveal(m.path)}>
                      Finder
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MarkRow({
  mark,
  checked,
  onCheck,
  onUnmark,
  onNote,
  onBrowse,
}: {
  mark: Mark;
  checked: boolean;
  onCheck: (on: boolean) => void;
  onUnmark: () => void;
  onNote: (note: string) => void;
  onBrowse: (path: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(mark.note ?? "");
  const save = () => {
    setEditing(false);
    if (note !== (mark.note ?? "")) onNote(note);
  };
  return (
    <tr>
      <td className="check">
        <input type="checkbox" aria-label={mark.path} checked={checked} onChange={(e) => onCheck(e.target.checked)} />
      </td>
      <td className="path-cell">
        <button className="link path" title={mark.path} onClick={() => onBrowse(mark.kind === "dir" ? mark.path : parentOf(mark.path))}>
          <span className="path-dir">{parentOf(mark.path)}/</span>
          <strong>{mark.path.slice(mark.path.lastIndexOf("/") + 1)}</strong>
        </button>
        {editing ? (
          <input
            className="note-input"
            autoFocus
            value={note}
            placeholder={t.mark.notePlaceholder}
            onChange={(e) => setNote(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        ) : (
          mark.note && <div className="note muted small">📝 {mark.note}</div>
        )}
      </td>
      <td className="num muted">{date(mark.updatedAt)}</td>
      <td className="num strong">{bytes(mark.size)}</td>
      <td className="row-actions">
        <button className="link small" onClick={() => setEditing(true)}>
          {t.mark.note}
        </button>
        <button className="link small" onClick={onUnmark}>
          {t.mark.unmark}
        </button>
        <button className="link small" onClick={() => api.reveal(mark.path)}>
          Finder
        </button>
      </td>
    </tr>
  );
}
