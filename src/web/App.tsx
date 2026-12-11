import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type AppState, type NodeView, type TreeNode } from "./api";
import { t } from "./i18n";
import { ScanBar } from "./components/ScanBar";
import { Overview } from "./components/Overview";
import { Breadcrumb } from "./components/Breadcrumb";
import { DirTable } from "./components/DirTable";
import { FileList } from "./components/FileList";
import { Treemap } from "./components/Treemap";

/** 当前目录保存在地址栏 hash 里（#/Users/me），刷新和前进后退都能用 */
function useHashPath(): [string, (p: string) => void] {
  const read = () => decodeURIComponent(location.hash.slice(1)) || "/";
  const [path, setPath] = useState(read);
  useEffect(() => {
    const onHash = () => setPath(read());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = useCallback((p: string) => {
    location.hash = encodeURIComponent(p).replaceAll("%2F", "/");
  }, []);
  return [path, go];
}

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [path, go] = useHashPath();
  const [view, setView] = useState<NodeView | null>(null);
  const [tree, setTree] = useState<TreeNode | null>(null);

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
  useEffect(() => {
    if (!snapshotId) return;
    let stale = false;
    (async () => {
      try {
        const v = await api.node(snapshotId, path);
        if (stale) return;
        setView(v);
        const tr = await api.tree(snapshotId, v.node.id);
        if (!stale) setTree(tr);
      } catch (e) {
        // 新快照里没有这个目录（比如已被删除）：回到根目录
        if (!stale && e instanceof ApiError && e.status === 404 && path !== "/") go("/");
      }
    })();
    return () => {
      stale = true;
    };
  }, [snapshotId, path, go]);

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

  return (
    <div className="app">
      <header className="topbar">
        <h1>{t.appName}</h1>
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

      {state?.latest && (
        <>
          <Overview snapshot={state.latest} />
          {view && (
            <>
              <Breadcrumb view={view} onOpen={go} />
              <div className="explorer">
                <section className="card">
                  <DirTable view={view} onOpen={go} />
                  <FileList view={view} />
                </section>
                <section className="card">
                  {tree && <Treemap tree={tree} basePath={view.path} onOpen={go} />}
                </section>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
