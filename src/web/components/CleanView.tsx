import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type CategoryId,
  type Mark,
  type Risk,
  type Rule,
  type RunResult,
  type SnapshotMeta,
  type Suggestions,
  type TrashItem,
  type TrashResult,
} from "../api";
import type { CleanIndex } from "../cleanable";
import { bytes, date, dateTime } from "../format";
import { ruleText, t } from "../i18n";
import { CommandBlock, RunSummary } from "./CommandBlock";
import { RiskBadge } from "./RiskBadge";
import { CAT_SLOT, Icon, Squircle, hue } from "./Icon";

type Match = Suggestions["matches"][number];

interface Props {
  snapshot: SnapshotMeta;
  suggestions: Suggestions;
  clean: CleanIndex;
  marks: Mark[];
  totalFreed: number;
  category: CategoryId | null;
  /** 侧栏点过来的规则：展开并滚到它 */
  focus: { id: string; n: number } | null;
  onCategory: (c: CategoryId | null) => void;
  onChanged: () => Promise<void>;
  onBrowse: (path: string) => void;
}

const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

export function CleanView({ snapshot, suggestions, clean, marks, totalFreed, category, focus, onCategory, onChanged, onBrowse }: Props) {
  const [risk, setRisk] = useState<Risk | "all">("all");
  const [showIgnored, setShowIgnored] = useState(false);
  const [selected, setSelected] = useState<Map<string, TrashItem>>(new Map());
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [results, setResults] = useState<TrashResult[] | null>(null);
  /** 刚运行过命令的规则 → 结果；清理完的项会从列表里消失，结果留在规则卡片上 */
  const [ran, setRan] = useState<Map<string, { result: RunResult; order: number }>>(new Map());
  const onRan = async (ruleId: string, result: RunResult, order: number) => {
    // order：运行前的大小，用来排序，免得卡片清理完就跳到列表最后
    setRan((m) => new Map(m).set(ruleId, { result, order: m.get(ruleId)?.order ?? order }));
    await onChanged();
  };

  const rules = useMemo(() => new Map(suggestions.rules.map((r) => [r.id, r])), [suggestions]);
  const marked = marks.filter((m) => m.status === "marked");
  const cleaned = marks.filter((m) => m.status === "cleaned").sort((a, b) => (b.cleanedAt ?? 0) - (a.cleanedAt ?? 0));
  const ignoredCount = suggestions.matches.filter((m) => m.mark === "ignored").length;
  // 侧栏点过来时先取消风险筛选，免得要找的那项被筛掉
  useEffect(() => {
    if (focus) setRisk("all");
  }, [focus]);


  const groups = useMemo(() => {
    const map = new Map<string, Match[]>();
    for (const m of suggestions.matches) {
      if (!showIgnored && m.mark === "ignored") continue;
      const r = rules.get(m.ruleId)!;
      if (risk !== "all" && r.risk !== risk) continue;
      if (category && r.category !== category) continue;
      map.set(m.ruleId, [...(map.get(m.ruleId) ?? []), m]);
    }
    // 刚运行过命令的规则，即使已经清理完也留在列表里显示结果
    for (const id of ran.keys()) if (!map.has(id) && rules.has(id)) map.set(id, []);
    return [...map.entries()]
      .map(([id, items]) => ({ rule: rules.get(id)!, items, total: items.reduce((s, m) => s + m.size, 0) }))
      .sort((a, b) => (ran.get(b.rule.id)?.order ?? b.total) - (ran.get(a.rule.id)?.order ?? a.total));
  }, [suggestions, rules, risk, category, showIgnored, ran]);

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
  const sel = bytes(selectedSize).split(" ");
  // 两根条都按清空废纸篓后的可用空间画，看得出多了多少
  const after = snapshot.volumeFree + selectedSize;
  const w = (n: number) => `${after ? (n / after) * 100 : 0}%`;
  const okResults = results?.filter((r) => r.ok) ?? [];
  const failed = results?.filter((r) => !r.ok) ?? [];

  return (
    <div className="clean">
      <div className="clean-list">
        <h1 title={snapshot.finishedAt ? t.clean.staleNote(dateTime(snapshot.finishedAt)) : undefined}>{t.clean.title}</h1>
        <dl className="figs">
          <div className="st" style={{ "--h": "var(--good)" } as React.CSSProperties}>
            <dt>{t.risk.safe}</dt>
            <dd>{bytes(clean.safe)}</dd>
          </div>
          <div className="st" style={{ "--h": "var(--warn)" } as React.CSSProperties}>
            <dt>{t.risk.caution}</dt>
            <dd>{bytes(clean.caution)}</dd>
          </div>
          <div className="st" style={{ "--h": hue(6) } as React.CSSProperties}>
            <dt>{t.clean.freed}</dt>
            <dd>{bytes(totalFreed)}</dd>
          </div>
        </dl>
        {suggestions.rulesError && (
          <div className="banner error">
            {t.clean.rulesError}
            {suggestions.rulesError}
          </div>
        )}

        {results && (
          <div className={`banner ${failed.length ? "error" : "info"}`}>
            <div>
              {okResults.length > 0 && (
                <div>{t.clean.resultOk(okResults.length, bytes(okResults.reduce((s, r) => s + (sizeOf(r.path, suggestions, marks) ?? 0), 0)))}</div>
              )}
              {failed.length > 0 && (
                <>
                  <div>{t.clean.resultFail(failed.length)}</div>
                  <ul className="result-list">
                    {failed.map((r) => (
                      <li key={r.path}>
                        <code>{r.path}</code> {r.reason ? t.refusal[r.reason] : ""}
                        {r.fix && (
                          <>
                            <p>{t.clean.readOnlyFix}</p>
                            <CommandBlock command={r.fix} />
                          </>
                        )}
                        {r.reason === "in-use" && r.message && <strong> {r.message}</strong>}
                        {r.message && r.reason !== "in-use" && (
                          <details className="raw-error">
                            <summary>{t.clean.rawError}</summary>
                            <pre>{r.message}</pre>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <button className="icon-btn" onClick={() => setResults(null)} aria-label={t.clean.dismiss}>
              <Icon name="close" />
            </button>
          </div>
        )}

        <section className="set">
          <div className="set-h">
            <h2>{t.clean.myMarks}</h2>
            {marked.length > 0 && <b>{bytes(marked.reduce((s, m) => s + m.size, 0))}</b>}
          </div>
          {marked.length === 0 ? (
            <p className="note">{t.clean.noMarks}</p>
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

        <section className="set">
          <div className="set-h">
            <h2>{t.clean.suggestions}</h2>
          </div>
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
          {groups.length === 0 && <p className="note">{t.clean.empty}</p>}
          <ul className="rules">
            {groups.map((g) => (
              <RuleGroup
                key={g.rule.id}
                rule={g.rule}
                items={g.items}
                total={g.total}
                selected={selected}
                focus={focus?.id === g.rule.id ? focus.n : 0}
                ran={ran.get(g.rule.id)?.result ?? null}
                onRan={(r) => onRan(g.rule.id, r, g.total)}
                onToggle={toggle}
                onMark={setMark}
                onBrowse={onBrowse}
              />
            ))}
          </ul>
        </section>

        <section className="set">
          <details className="history-details">
            <summary>
              <h2>{t.clean.history}</h2>
              <b>{bytes(totalFreed)}</b>
            </summary>
            {cleaned.length === 0 ? (
              <p className="note">{t.clean.noHistory}</p>
            ) : (
              <table className="items">
                <tbody>
                  {cleaned.map((m) => (
                    <tr key={m.path}>
                      <td className="path-cell">
                        <code>{m.path}</code>
                      </td>
                      <td className="num">{bytes(m.freed)}</td>
                      <td className="num muted">{m.cleanedAt ? dateTime(m.cleanedAt) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
        </section>
      </div>

      <aside className="clean-side">
        <div className="panel">
          <p className="p-l">{t.clean.selectedN(selected.size)}</p>
          <p className="p-big">
            {sel[0]}
            <small>{sel[1]}</small>
          </p>
          <div className="ba">
            <div>
              <span>{t.clean.nowFree}</span>
              <i>
                <b style={{ width: w(snapshot.volumeFree) }} />
              </i>
              <em>{bytes(snapshot.volumeFree)}</em>
            </div>
            <div>
              <span>{t.clean.afterFree}</span>
              <i>
                <b style={{ width: w(snapshot.volumeFree) }} />
                <b className="plus" style={{ width: w(selectedSize) }} />
              </i>
              <em>{bytes(after)}</em>
            </div>
          </div>
          <button className="primary white" disabled={selected.size === 0} onClick={() => setConfirming(true)}>
            <Icon name="trash" size={15} />
            {selected.size ? t.clean.trashN(selected.size) : t.clean.trashNone}
          </button>
          {selected.size > 0 && (
            <button className="quiet" onClick={() => setSelected(new Map())}>
              {t.clean.clearSelection}
            </button>
          )}
        </div>
      </aside>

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
            <p className="note">{t.clean.trashNote}</p>
            <div className="modal-actions">
              <button className="ghost" onClick={() => setConfirming(false)} disabled={working}>
                {t.clean.cancel}
              </button>
              <button className="primary" onClick={runTrash} disabled={working} autoFocus>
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

function RuleGroup({
  rule,
  items,
  total,
  selected,
  focus,
  ran,
  onRan,
  onToggle,
  onMark,
  onBrowse,
}: {
  rule: Rule;
  items: Match[];
  total: number;
  selected: Map<string, TrashItem>;
  /** 大于 0 时展开并滚到这里；每次侧栏点击都会变 */
  focus: number;
  /** 这条规则刚运行过的命令结果 */
  ran: RunResult | null;
  onRan: (r: RunResult) => Promise<void>;
  onToggle: (i: TrashItem, on: boolean) => void;
  onMark: (m: { path: string; kind: "dir" | "file"; size: number; ruleId?: string }, status: "marked" | "ignored" | null) => Promise<void>;
  onBrowse: (path: string) => void;
}) {
  const [open, setOpen] = useState(items.length <= 3 || focus > 0);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!focus) return;
    setOpen(true);
    requestAnimationFrame(() => ref.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }, [focus]);
  const trashable = (m: Match) => rule.cleanup === "trash" && m.owned && m.mark !== "ignored";
  const selectable = items.filter(trashable);
  const allOn = selectable.length > 0 && selectable.every((m) => selected.has(m.path));
  const commands = [...new Set(items.map((m) => m.command).filter(Boolean))] as string[];
  const toItem = (m: Match): TrashItem => ({ path: m.path, kind: m.kind, size: m.size, ruleId: m.ruleId });
  const text = ruleText(rule);

  return (
    <li ref={ref} className={`rule-group ${open ? "open" : ""}`}>
      <div className="rule-head">
        <input
          type="checkbox"
          aria-label={text.name}
          disabled={selectable.length === 0}
          checked={allOn}
          onChange={(e) => selectable.forEach((m) => onToggle(toItem(m), e.target.checked))}
        />
        <Squircle name={rule.category} color={hue(CAT_SLOT[rule.category])} size={32} />
        <button className="rule-title" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="rt-name">
            <Icon name="chevron" size={12} className="caret" />
            <b>{text.name}</b>
            <RiskBadge risk={rule.risk} />
          </span>
          <span className="rt-meta">
            {t.categories[rule.category]}
            {t.punct.comma}
            {t.clean.items(items.length)}
            {rule.cleanup === "command" ? `${t.punct.comma}${rule.frees === "some" ? t.clean.byCommandSome : t.clean.byCommand}` : ""}
          </span>
        </button>
        <strong className="rule-total">{bytes(total)}</strong>
      </div>
      {open && (
        <div className="rule-body">
          {text.description && <p className="small">{text.description}</p>}
          {ran && <RunSummary result={ran} />}
          {rule.cleanup === "command" && commands.length === 1 && (
            <CommandBlock command={commands[0]!} partial={rule.frees === "some"} onResult={onRan} />
          )}
          {rule.cleanup === "none" && <p className="small muted">{t.clean.cleanupNone}</p>}
          {text.hint && <p className="small muted">{text.hint}</p>}
          <table className="items">
            <tbody>
              {items.map((m) => (
                <Fragment key={m.path}>
                <tr className={m.mark === "ignored" ? "ignored" : undefined}>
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
                      {m.label ? (
                        <>
                          <strong>{m.label}</strong>
                          <span className="path-dir"> · {m.name}</span>
                        </>
                      ) : (
                        <>
                          <span className="path-dir">{parentOf(m.path)}/</span>
                          <strong>{m.name}</strong>
                        </>
                      )}
                    </button>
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
                        <Icon name={m.mark === "marked" ? "marked" : "mark"} />
                      </button>
                    )}
                    <button className="link small" onClick={() => onMark(toItem(m), m.mark === "ignored" ? null : "ignored")}>
                      {m.mark === "ignored" ? t.mark.unignore : t.mark.ignore}
                    </button>
                    <button className="link small" onClick={() => api.reveal(m.path)}>
                      {t.mark.reveal}
                    </button>
                  </td>
                </tr>
                {rule.cleanup === "command" && commands.length > 1 && m.command && (
                  <tr className={`cmd-row${m.mark === "ignored" ? " ignored" : ""}`}>
                    <td className="check" />
                    <td colSpan={4}>
                      <CommandBlock command={m.command} partial={rule.frees === "some"} onResult={onRan} />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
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
          mark.note && <div className="mark-note">{mark.note}</div>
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
          {t.mark.reveal}
        </button>
      </td>
    </tr>
  );
}
