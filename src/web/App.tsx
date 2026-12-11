import { useCallback, useEffect, useState } from "react";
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
import { t } from "./i18n";
import { ScanBar } from "./components/ScanBar";
import { Overview } from "./components/Overview";
import { CategoryCards } from "./components/CategoryCards";
import { Breadcrumb } from "./components/Breadcrumb";
import { DirTable } from "./components/DirTable";
import { FileList } from "./components/FileList";
import { Treemap } from "./components/Treemap";
import { CleanView } from "./components/CleanView";
import { HistoryView } from "./components/HistoryView";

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

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [route, go] = useRoute();
  const [lastPath, setLastPath] = useState("/");
  const [view, setView] = useState<NodeView | null>(null);
  const [tree, setTree] = useState<TreeNode | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [marks, setMarks] = useState<{ marks: Mark[]; totalFreed: number }>({ marks: [], totalFreed: 0 });
  const [category, setCategory] = useState<CategoryId | null>(null);

  const browsePath = route.tab === "browse" ? route.path : lastPath;
  useEffect(() => {
    if (route.tab === "browse") setLastPath(route.path);
  }, [route]);
  const openPath = useCallback((path: string) => go({ tab: "browse", path }), [go]);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? t.error.token : t.error.generic + String(e));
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
      setView(v);
      setTree(await api.tree(snapshotId, v.node.id));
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
    } finally {
      await refresh();
    }
  };
  const cancelScan = async () => {
    await api.cancelScan();
    await refresh();
  };

  const markedCount = marks.marks.filter((m) => m.status === "marked").length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>{t.appName}</h1>
          {state?.latest && (
            <nav className="tabs" aria-label="视图">
              <button className={route.tab === "browse" ? "tab on" : "tab"} onClick={() => openPath(lastPath)}>
                {t.tabs.browse}
              </button>
              <button className={route.tab === "clean" ? "tab on" : "tab"} onClick={() => go({ tab: "clean" })}>
                {t.tabs.clean}
                {markedCount > 0 && <span className="count">{markedCount}</span>}
              </button>
              <button className={route.tab === "history" ? "tab on" : "tab"} onClick={() => go({ tab: "history" })}>
                {t.tabs.history}
              </button>
            </nav>
          )}
        </div>
        {state && <ScanBar state={state} onStart={startScan} onCancel={cancelScan} />}
      </header>

      {error && <div className="banner error">{error}</div>}

      {state && !state.latest && (
        <section className="card empty">
          <h2>{t.empty.title}</h2>
          <p>{t.empty.body}</p>
          <div className="banner info">
            <strong>{t.empty.fdaTitle}</strong>
            <p>{t.empty.fdaBody}</p>
          </div>
        </section>
      )}

      {state?.latest && route.tab === "browse" && (
        <>
          <Overview snapshot={state.latest} />
          {suggestions && (
            <CategoryCards
              suggestions={suggestions}
              denied={state.latest.denied}
              onOpen={(c) => {
                setCategory(c);
                go({ tab: "clean" });
              }}
            />
          )}
          {view && (
            <>
              <Breadcrumb view={view} onOpen={openPath} />
              <div className="explorer">
                <section className="card">
                  <DirTable view={view} onOpen={openPath} onMark={onMark} />
                  <FileList view={view} onMark={onMark} />
                </section>
                <section className="card">{tree && <Treemap tree={tree} basePath={view.path} onOpen={openPath} />}</section>
              </div>
            </>
          )}
        </>
      )}

      {state?.latest && route.tab === "history" && <HistoryView state={state} onChanged={refresh} onBrowse={openPath} />}

      {state?.latest && route.tab === "clean" && suggestions && (
        <CleanView
          snapshot={state.latest}
          suggestions={suggestions}
          marks={marks.marks}
          totalFreed={marks.totalFreed}
          category={category}
          onCategory={setCategory}
          onChanged={onChanged}
          onBrowse={openPath}
        />
      )}
    </div>
  );
}
