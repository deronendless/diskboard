import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  ApiError,
  type AppState,
  type CategoryId,
  type Mark,
  type MarkInput,
  type NodeView,
  type Suggestions,
  type TreeNode,
} from "./api";
import { lang, ruleText, setLang, t } from "./i18n";
import type { ErrorCode } from "../server/errors";
import logo from "./favicon.svg";
import { ScanBar } from "./components/ScanBar";
import { DiskView } from "./components/DiskView";
import { CleanView } from "./components/CleanView";
import { HistoryView } from "./components/HistoryView";
import { buildCleanIndex, groupByRule } from "./cleanable";
import { bytes } from "./format";
import { CAT_SLOT, Icon, Squircle, hue } from "./components/Icon";

type Route = { tab: "browse"; path: string } | { tab: "clean" } | { tab: "history" };

/** 地址栏 hash：#/Users/me 表示浏览该目录，#clean 待清理页，#history 历史页 */
function useRoute(): [Route, (r: Route) => void] {
  const read = (): Route => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h === "clean") return { tab: "clean" };
    if (h === "history") return { tab: "history" };
    return { tab: "browse", path: h || "/" };
  };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onHash = () => setRoute(read());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = useCallback((r: Route) => {
    location.hash = r.tab === "browse" ? encodeURIComponent(r.path).replaceAll("%2F", "/") : r.tab;
  }, []);
  return [route, go];
}

/** 把接口错误转成当前语言的提示 */
function errorText(e: unknown): string {
  if (!(e instanceof ApiError)) return t.error.generic + String(e);
  if (e.status === 401) return t.error.token;
  return t.error.generic + (t.errors[e.code as ErrorCode] ?? e.code);
}

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, go] = useRoute();
  // 侧栏点某个清理项：跳到清理页并展开它；n 让同一项可以反复点
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [lastPath, setLastPath] = useState("/");
  const [view, setView] = useState<NodeView | null>(null);
  const [tree, setTree] = useState<TreeNode | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [marks, setMarks] = useState<{ marks: Mark[]; totalFreed: number }>({ marks: [], totalFreed: 0 });
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [stopped, setStopped] = useState(false);
  const stoppedRef = useRef(false);

  const browsePath = route.tab === "browse" ? route.path : lastPath;
  useEffect(() => {
    if (route.tab === "browse") setLastPath(route.path);
    // 离开清理页就忘掉侧栏点过的项，下次从导航进来不再自动跳过去
    if (route.tab !== "clean") setFocus(null);
  }, [route]);
  const openPath = useCallback((path: string) => go({ tab: "browse", path }), [go]);

  const refresh = useCallback(async () => {
    if (stoppedRef.current) return;
    try {
      setState(await api.state());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  // 扫描中每秒刷新进度，平时 15 秒刷新一次卷信息
  const scanning = !!state?.scan;
  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, scanning ? 1000 : 15000);
    return () => clearInterval(timer);
  }, [refresh, scanning]);

  const snapshotId = state?.latest?.id;

  const loadView = useCallback(async () => {
    if (!snapshotId) return;
    try {
      const v = await api.node(snapshotId, browsePath);
      const tr = await api.tree(snapshotId, v.node.id);
      // 目录和层带一起换，避免层带短暂用旧树配新路径
      setView(v);
      setTree(tr);
    } catch (e) {
      // 新快照里没有这个目录（比如已被删除）：回到根目录
      if (e instanceof ApiError && e.status === 404 && browsePath !== "/") openPath("/");
    }
  }, [snapshotId, browsePath, openPath]);

  const loadCleanup = useCallback(async () => {
    if (!snapshotId) return;
    const [s, m] = await Promise.all([api.suggestions(snapshotId), api.marks()]);
    setSuggestions(s);
    setMarks(m);
  }, [snapshotId]);

  useEffect(() => {
    void loadView();
  }, [loadView]);
  useEffect(() => {
    void loadCleanup();
  }, [loadCleanup]);

  const onChanged = useCallback(async () => {
    await Promise.all([loadView(), loadCleanup()]);
  }, [loadView, loadCleanup]);

  const onMark = useCallback(
    async (m: MarkInput) => {
      await api.setMark(m);
      await onChanged();
    },
    [onChanged],
  );

  const startScan = async () => {
    try {
      await api.startScan();
      await refresh();
    } catch (e) {
      await refresh();
      setError(errorText(e));
    }
  };
  const cancelScan = async () => {
    await api.cancelScan();
    await refresh();
  };

  const markedCount = marks.marks.filter((m) => m.status === "marked").length;
  const clean = useMemo(() => (suggestions ? buildCleanIndex(suggestions) : null), [suggestions]);

  const quit = async () => {
    if (!confirm(t.app.quitConfirm)) return;
    stoppedRef.current = true;
    setStopped(true);
    await api.shutdown().catch(() => {});
  };

  if (stopped) {
    return (
      <div className="app solo">
        <section className="empty pane">
          <EmptyMark />
          <div>
            <h1>{t.app.stoppedTitle}</h1>
            <p className="lede">{t.app.stoppedBody}</p>
          </div>
        </section>
      </div>
    );
  }

  const pins = clean ? groupByRule(clean).slice(0, 7) : [];
  const vol = state?.latest;

  return (
    <div className="app">
      <aside className="rail">
        <span className="logo">
          <img className="mk" src={logo} alt="" />
          {t.appName}
        </span>
        {state?.latest && (
          <nav className="nav" aria-label={t.a11y.nav}>
            <button className={route.tab === "browse" ? "on" : ""} onClick={() => openPath(lastPath)}>
              <Icon name="disk" />
              {t.tabs.browse}
            </button>
            <button className={route.tab === "clean" ? "on" : ""} onClick={() => go({ tab: "clean" })}>
              <Icon name="broom" />
              {t.tabs.clean}
              {markedCount > 0 && <span className="count">{markedCount}</span>}
            </button>
            <button className={route.tab === "history" ? "on" : ""} onClick={() => go({ tab: "history" })}>
              <Icon name="clock" />
              {t.tabs.history}
            </button>
          </nav>
        )}
        {pins.length > 0 && (
          <>
            <p className="rail-h">{t.rail.pins}</p>
            <ul className="pins">
              {pins.map((g) => (
                <li key={g.rule.id}>
                  <button
                    title={`${ruleText(g.rule).name} · ${t.risk[g.rule.risk]}`}
                    onClick={() => {
                      setCategory(null);
                      setFocus((f) => ({ id: g.rule.id, n: (f?.n ?? 0) + 1 }));
                      go({ tab: "clean" });
                    }}
                  >
                    <Squircle name={g.rule.category} color={hue(CAT_SLOT[g.rule.category])} size={22} />
                    <span className="pn">{ruleText(g.rule).name}</span>
                    <b>{bytes(g.total)}</b>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="cap">
          {vol && (
            <>
              <div className="cap-t">
                <span>{t.rail.free}</span>
                <b>{bytes(vol.volumeFree)}</b>
                <small>{t.rail.of(bytes(vol.volumeTotal))}</small>
              </div>
              <div className="cap-b">
                <i style={{ width: `${((vol.volumeTotal - vol.volumeFree) / vol.volumeTotal) * 100}%` }} />
              </div>
            </>
          )}
          {state && <ScanBar state={state} onStart={startScan} onCancel={cancelScan} />}
          <div className="rail-foot">
            <button className="quit" onClick={quit} title={state ? `diskboard ${state.version}` : undefined}>
              {t.app.quit}
            </button>
            <button className="quit" onClick={() => setLang(lang === "en" ? "zh" : "en")} title={t.lang.switchTip}>
              {t.lang.switchTo}
            </button>
          </div>
        </div>
      </aside>

      <div className="pane">
        {error && <div className="banner error">{error}</div>}

        {state && !state.latest && (
          <section className="empty">
            <EmptyMark />
            <div>
              <h1>{t.empty.title}</h1>
              <p className="lede">{t.empty.body}</p>
              {!state.scan && (
                <button className="primary" onClick={startScan}>
                  {t.scan.start}
                </button>
              )}
              <div className="banner info">
                <strong>{t.empty.fdaTitle}</strong>
                <p>{t.empty.fdaBody}</p>
              </div>
            </div>
          </section>
        )}

        <main>
          {state?.latest && route.tab === "browse" && view && suggestions && clean && (
            <DiskView
              snapshot={state.latest}
              view={view}
              tree={tree}
              suggestions={suggestions}
              clean={clean}
              onOpen={openPath}
              onMark={onMark}
              onCategory={(c) => {
                setCategory(c);
                go({ tab: "clean" });
              }}
            />
          )}

          {state?.latest && route.tab === "history" && <HistoryView state={state} onChanged={refresh} onBrowse={openPath} />}

          {state?.latest && route.tab === "clean" && suggestions && clean && (
            <CleanView
              snapshot={state.latest}
              suggestions={suggestions}
              clean={clean}
              marks={marks.marks}
              totalFreed={marks.totalFreed}
              category={category}
              focus={focus}
              onCategory={setCategory}
              onChanged={onChanged}
              onBrowse={openPath}
            />
          )}
        </main>
      </div>
    </div>
  );
}

/** 空状态的装饰：几条越来越短的层带 */
function EmptyMark() {
  return (
    <div className="empty-mark" aria-hidden>
      {[100, 72, 48, 30].map((w, i) => (
        <i key={i} style={{ width: `${w}%`, "--h": hue(i) } as React.CSSProperties} />
      ))}
    </div>
  );
}
