/** 前端 API 封装：token 从启动网址读取，存在 sessionStorage，随后从地址栏移除 */
import type { DirRow, FileRow, SnapshotMeta } from "../server/store";
import type { RunningScan } from "../server/scan-manager";
import type { VolumeInfo } from "../server/volume";

export type { DirRow, FileRow, SnapshotMeta, RunningScan, VolumeInfo };

const KEY = "diskboard-token";

export function initToken() {
  const url = new URL(location.href);
  const t = url.searchParams.get("token");
  if (t) {
    sessionStorage.setItem(KEY, t);
    url.searchParams.delete("token");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "x-diskboard-token": sessionStorage.getItem(KEY) ?? "",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as any).error ?? res.statusText);
  return data as T;
}

export interface AppState {
  volume: VolumeInfo;
  scanRoot: string;
  scan: RunningScan | null;
  latest: SnapshotMeta | null;
  snapshots: SnapshotMeta[];
}

export interface NodeView {
  snapshot: SnapshotMeta;
  node: DirRow;
  path: string;
  ancestors: Array<{ id: number; name: string }>;
  children: DirRow[];
  files: FileRow[];
}

export interface TreeNode extends DirRow {
  children?: TreeNode[];
}

export const TREE_LIMIT = 40;

export const api = {
  state: () => request<AppState>("/api/state"),
  startScan: () => request<RunningScan>("/api/scan", { method: "POST" }),
  cancelScan: () => request<{ ok: true }>("/api/scan/cancel", { method: "POST" }),
  node: (snapshot: number, path: string) =>
    request<NodeView>(`/api/snapshots/${snapshot}/node?path=${encodeURIComponent(path)}`),
  tree: (snapshot: number, id: number) => request<TreeNode>(`/api/snapshots/${snapshot}/tree?id=${id}&depth=2&limit=${TREE_LIMIT}`),
  denied: (snapshot: number) => request<{ total: number; paths: string[] }>(`/api/snapshots/${snapshot}/denied`),
};
