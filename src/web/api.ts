/** 前端 API 封装：token 从启动网址读取，存在 sessionStorage，随后从地址栏移除 */
import type { DirRow, FileRow, SnapshotMeta } from "../server/store";
import type { RunningScan } from "../server/scan-manager";
import type { VolumeInfo } from "../server/volume";
import type { Mark, MarkStatus, ActionRecord } from "../server/store";
import type { CategoryId, CategorySummary, Risk, Rule, RuleMatch } from "../server/rules";
import type { TrashResult } from "../server/cleaner";
import type { DiffRow } from "../server/diff";
import type { ErrorCode } from "../server/errors";

export type { DirRow, FileRow, SnapshotMeta, RunningScan, VolumeInfo, Mark, MarkStatus, ActionRecord };
/** 在 diskboard 里运行清理命令的结果：前后量过的大小 */
export interface RunResult {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  output: string;
  /** 实际腾出的字节 */
  freed: number;
  items: Array<{ path: string; before: number; after: number; freed: number }>;
  totalFreed: number;
}

export type { CategoryId, CategorySummary, Risk, Rule, RuleMatch, TrashResult, DiffRow };

export interface DiffView {
  from: SnapshotMeta;
  to: SnapshotMeta;
  node: DiffRow;
  children: DiffRow[];
}

/** 目录行/文件行附带的规则命中和标记状态 */
export interface Annotation {
  rule: Pick<Rule, "id" | "name" | "en" | "risk"> | null;
  mark: MarkStatus | null;
}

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

/** 后端返回的错误：code 是 ErrorCode，界面按语言显示 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | string,
  ) {
    super(code);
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
  version: string;
  demo: boolean;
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
  children: Array<DirRow & Annotation>;
  files: Array<FileRow & Annotation>;
}

export interface Suggestions {
  rules: Rule[];
  matches: Array<RuleMatch & { mark: MarkStatus | null }>;
  categories: CategorySummary[];
  uncategorized: number;
  rulesError?: string;
}

export interface MarkInput {
  path: string;
  kind: "dir" | "file";
  status: "marked" | "ignored" | null;
  size: number;
  note?: string;
  ruleId?: string;
}

export interface TrashItem {
  path: string;
  kind: "dir" | "file";
  size: number;
  ruleId?: string;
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
  /** 层带用的四层目录树，只取占比不小于 0.2% 的目录 */
  tree: (snapshot: number, id: number) =>
    request<TreeNode>(`/api/snapshots/${snapshot}/tree?id=${id}&depth=4&limit=${TREE_LIMIT}&minShare=0.002`),
  suggestions: (snapshot: number) => request<Suggestions>(`/api/snapshots/${snapshot}/suggestions`),
  marks: () => request<{ marks: Mark[]; totalFreed: number }>("/api/marks"),
  setMark: (m: MarkInput) => request<{ ok: true }>("/api/marks", { method: "POST", body: JSON.stringify(m) }),
  trash: (items: TrashItem[]) =>
    request<{ results: TrashResult[]; totalFreed: number }>("/api/trash", { method: "POST", body: JSON.stringify({ items }) }),
  run: (command: string) => request<RunResult>("/api/run", { method: "POST", body: JSON.stringify({ command }) }),
  reveal: (path: string) => request<{ ok: true }>("/api/reveal", { method: "POST", body: JSON.stringify({ path }) }),
  shutdown: () => request<{ ok: true }>("/api/shutdown", { method: "POST" }),
  pin: (id: number, pinned: boolean) =>
    request<{ ok: true }>(`/api/snapshots/${id}/pin`, { method: "POST", body: JSON.stringify({ pinned }) }),
  deleteSnapshot: (id: number) => request<{ ok: true }>(`/api/snapshots/${id}/delete`, { method: "POST" }),
  diff: (from: number, to: number, path: string) =>
    request<DiffView>(`/api/diff?from=${from}&to=${to}&path=${encodeURIComponent(path)}`),
  hotspots: (from: number, to: number, threshold: number) =>
    request<{ rows: DiffRow[]; threshold: number }>(`/api/diff/hotspots?from=${from}&to=${to}&threshold=${threshold}`),
  denied: (snapshot: number) => request<{ total: number; paths: string[] }>(`/api/snapshots/${snapshot}/denied`),
};
