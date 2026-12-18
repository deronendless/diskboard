/**
 * 存储：meta.db 记录快照列表；每次扫描写一个独立的 snapshots/<id>.db。
 * 每个快照独立成文件，删除旧快照只需删文件，以后对比两次快照可以 ATTACH。
 */
import { Database } from "bun:sqlite";
import { mkdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { DirRecord, FileRecord, ScanSink } from "./scanner";

export const KEEP_SNAPSHOTS = 10;

export type SnapshotStatus = "running" | "done" | "cancelled" | "failed";

export interface SnapshotMeta {
  id: number;
  startedAt: number;
  finishedAt: number | null;
  status: SnapshotStatus;
  scanRoot: string;
  displayRoot: string;
  rootId: number | null;
  volumeTotal: number;
  volumeUsed: number;
  volumeFree: number;
  localSnapshots: number;
  size: number;
  apparent: number;
  files: number;
  dirs: number;
  denied: number;
  pinned: boolean;
  error: string | null;
}

export interface DirRow {
  id: number;
  parentId: number | null;
  name: string;
  size: number;
  apparent: number;
  files: number;
  dirs: number;
  mtime: number;
  denied: boolean;
  deniedCount: number;
}

export interface FileRow {
  dirId: number;
  name: string;
  size: number;
  apparent: number;
  mtime: number;
  atime: number;
}

const META_SCHEMA = `
CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL,
  scan_root TEXT NOT NULL,
  display_root TEXT NOT NULL,
  root_id INTEGER,
  volume_total INTEGER NOT NULL DEFAULT 0,
  volume_used INTEGER NOT NULL DEFAULT 0,
  volume_free INTEGER NOT NULL DEFAULT 0,
  local_snapshots INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  apparent INTEGER NOT NULL DEFAULT 0,
  files INTEGER NOT NULL DEFAULT 0,
  dirs INTEGER NOT NULL DEFAULT 0,
  denied INTEGER NOT NULL DEFAULT 0,
  pinned INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE TABLE IF NOT EXISTS marks (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT,
  size INTEGER NOT NULL DEFAULT 0,
  rule_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  cleaned_at INTEGER,
  freed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS measures (
  path TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  action TEXT NOT NULL,
  path TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL,
  message TEXT
);`;

export type MarkStatus = "marked" | "ignored" | "cleaned";

export interface Mark {
  path: string;
  kind: "dir" | "file";
  status: MarkStatus;
  note: string | null;
  size: number;
  ruleId: string | null;
  createdAt: number;
  updatedAt: number;
  cleanedAt: number | null;
  freed: number;
}

export interface ActionRecord {
  id: number;
  at: number;
  action: string;
  path: string;
  size: number;
  ok: boolean;
  message: string | null;
}

const markRow = (r: any): Mark => ({
  path: r.path,
  kind: r.kind,
  status: r.status,
  note: r.note,
  size: r.size,
  ruleId: r.rule_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  cleanedAt: r.cleaned_at,
  freed: r.freed,
});

const SNAPSHOT_SCHEMA = `
CREATE TABLE dirs (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  apparent INTEGER NOT NULL,
  files INTEGER NOT NULL,
  dirs INTEGER NOT NULL,
  mtime REAL NOT NULL,
  denied INTEGER NOT NULL,
  denied_count INTEGER NOT NULL
);
CREATE TABLE files (
  dir_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  apparent INTEGER NOT NULL,
  mtime REAL NOT NULL,
  atime REAL NOT NULL
);`;

// 写完再建索引，比边写边维护索引快得多
const SNAPSHOT_INDEXES = `
CREATE INDEX dirs_parent_name ON dirs(parent_id, name);
CREATE INDEX files_dir ON files(dir_id);
CREATE INDEX files_size ON files(size DESC);`;

const metaRow = (r: any): SnapshotMeta => ({
  id: r.id,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  status: r.status,
  scanRoot: r.scan_root,
  displayRoot: r.display_root,
  rootId: r.root_id,
  volumeTotal: r.volume_total,
  volumeUsed: r.volume_used,
  volumeFree: r.volume_free,
  localSnapshots: r.local_snapshots,
  size: r.size,
  apparent: r.apparent,
  files: r.files,
  dirs: r.dirs,
  denied: r.denied,
  pinned: !!r.pinned,
  error: r.error,
});

const dirRow = (r: any): DirRow => ({
  id: r.id,
  parentId: r.parent_id,
  name: r.name,
  size: r.size,
  apparent: r.apparent,
  files: r.files,
  dirs: r.dirs,
  mtime: r.mtime,
  denied: !!r.denied,
  deniedCount: r.denied_count,
});

const fileRow = (r: any): FileRow => ({
  dirId: r.dir_id,
  name: r.name,
  size: r.size,
  apparent: r.apparent,
  mtime: r.mtime,
  atime: r.atime,
});

/** 把扫描用的真实路径映射成展示路径，例如 /System/Volumes/Data/Users → /Users */
export function joinDisplay(displayRoot: string, names: string[]): string {
  const base = displayRoot === "/" ? "" : displayRoot.replace(/\/$/, "");
  return names.length === 0 ? displayRoot : `${base}/${names.join("/")}`;
}

export class Store {
  readonly meta: Database;
  private readonly snapshotDir: string;
  private readers = new Map<number, SnapshotReader>();

  constructor(readonly dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.snapshotDir = join(dataDir, "snapshots");
    mkdirSync(this.snapshotDir, { recursive: true });
    this.meta = new Database(join(dataDir, "meta.db"));
    this.meta.exec("PRAGMA journal_mode = WAL;");
    this.meta.exec(META_SCHEMA);
    // 上次进程异常退出时留下的 running 记录
    for (const r of this.meta.query("SELECT id FROM snapshots WHERE status = 'running'").all() as any[]) {
      this.deleteSnapshot(r.id);
    }
  }

  snapshotPath(id: number) {
    return join(this.snapshotDir, `${id}.db`);
  }

  createSnapshot(init: Pick<SnapshotMeta, "scanRoot" | "displayRoot" | "volumeTotal" | "volumeUsed" | "volumeFree" | "localSnapshots">): number {
    const r = this.meta
      .query(
        `INSERT INTO snapshots (started_at, status, scan_root, display_root, volume_total, volume_used, volume_free, local_snapshots)
         VALUES (?, 'running', ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(Date.now(), init.scanRoot, init.displayRoot, init.volumeTotal, init.volumeUsed, init.volumeFree, init.localSnapshots) as any;
    return r.id;
  }

  finishSnapshot(id: number, status: SnapshotStatus, data: Partial<Pick<SnapshotMeta, "rootId" | "size" | "apparent" | "files" | "dirs" | "denied" | "error">>) {
    this.meta
      .query(
        `UPDATE snapshots SET status = ?, finished_at = ?, root_id = ?, size = ?, apparent = ?, files = ?, dirs = ?, denied = ?, error = ? WHERE id = ?`,
      )
      .run(status, Date.now(), data.rootId ?? null, data.size ?? 0, data.apparent ?? 0, data.files ?? 0, data.dirs ?? 0, data.denied ?? 0, data.error ?? null, id);
    if (status !== "done") this.removeSnapshotFile(id);
    else this.prune();
  }

  listSnapshots(): SnapshotMeta[] {
    return (this.meta.query("SELECT * FROM snapshots ORDER BY id DESC").all() as any[]).map(metaRow);
  }

  getSnapshot(id: number): SnapshotMeta | null {
    const r = this.meta.query("SELECT * FROM snapshots WHERE id = ?").get(id);
    return r ? metaRow(r) : null;
  }

  latestDone(): SnapshotMeta | null {
    const r = this.meta.query("SELECT * FROM snapshots WHERE status = 'done' ORDER BY id DESC LIMIT 1").get();
    return r ? metaRow(r) : null;
  }

  setPinned(id: number, pinned: boolean) {
    this.meta.query("UPDATE snapshots SET pinned = ? WHERE id = ?").run(pinned ? 1 : 0, id);
  }

  deleteSnapshot(id: number) {
    this.removeSnapshotFile(id);
    this.meta.query("DELETE FROM snapshots WHERE id = ?").run(id);
  }

  /** 保留最近 KEEP_SNAPSHOTS 次未钉住的完成快照 */
  prune() {
    const old = this.meta
      .query("SELECT id FROM snapshots WHERE status = 'done' AND pinned = 0 ORDER BY id DESC LIMIT -1 OFFSET ?")
      .all(KEEP_SNAPSHOTS) as any[];
    old.forEach((r) => this.deleteSnapshot(r.id));
    this.meta.query("DELETE FROM snapshots WHERE status IN ('cancelled', 'failed')").run();
  }

  // ---------- 标记 ----------

  listMarks(): Mark[] {
    return (this.meta.query("SELECT * FROM marks ORDER BY updated_at DESC").all() as any[]).map(markRow);
  }

  getMark(path: string): Mark | null {
    const r = this.meta.query("SELECT * FROM marks WHERE path = ?").get(path);
    return r ? markRow(r) : null;
  }

  upsertMark(m: { path: string; kind: "dir" | "file"; status: MarkStatus; note?: string | null; size: number; ruleId?: string | null }) {
    const now = Date.now();
    this.meta
      .query(
        `INSERT INTO marks (path, kind, status, note, size, rule_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET kind = excluded.kind, status = excluded.status, note = COALESCE(excluded.note, marks.note),
           size = excluded.size, rule_id = COALESCE(excluded.rule_id, marks.rule_id), updated_at = excluded.updated_at,
           cleaned_at = NULL, freed = 0`,
      )
      .run(m.path, m.kind, m.status, m.note ?? null, m.size, m.ruleId ?? null, now, now);
  }

  deleteMark(path: string) {
    this.meta.query("DELETE FROM marks WHERE path = ?").run(path);
  }

  /** 记为已清理；没有标记过的（例如直接从建议里清理）也补一条记录 */
  markCleaned(path: string, kind: "dir" | "file", size: number, ruleId: string | null) {
    const now = Date.now();
    this.meta
      .query(
        `INSERT INTO marks (path, kind, status, size, rule_id, created_at, updated_at, cleaned_at, freed) VALUES (?, ?, 'cleaned', ?, ?, ?, ?, ?, ?)
         ON CONFLICT(path) DO UPDATE SET status = 'cleaned', cleaned_at = excluded.cleaned_at, freed = excluded.freed, updated_at = excluded.updated_at`,
      )
      .run(path, kind, size, ruleId, now, now, now, size);
  }

  /** 标记跟着路径走：标记过的路径已经不存在，就记为已清理 */
  reconcileMarks(exists: (path: string) => boolean): number {
    let n = 0;
    for (const m of this.listMarks()) {
      if (m.status === "marked" && !exists(m.path)) {
        this.markCleaned(m.path, m.kind, m.size, m.ruleId);
        n++;
      }
    }
    return n;
  }

  totalFreed(): number {
    const cleaned = (this.meta.query("SELECT COALESCE(SUM(freed), 0) AS n FROM marks WHERE status = 'cleaned'").get() as any).n;
    // 命令只清掉一部分、或者不对应某个目录（Time Machine 快照）时，腾出的空间记在操作记录里
    const partial = (this.meta.query("SELECT COALESCE(SUM(size), 0) AS n FROM actions WHERE action = 'command-freed' AND ok = 1").get() as any).n;
    return cleaned + partial;
  }

  /** 清理后重新量过的大小：比快照新时，建议里用它代替快照里的大小 */
  setMeasure(path: string, size: number) {
    this.meta
      .query("INSERT INTO measures (path, size, at) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, at = excluded.at")
      .run(path, size, Date.now());
  }

  listMeasures(): Map<string, { size: number; at: number }> {
    const rows = this.meta.query("SELECT path, size, at FROM measures").all() as any[];
    return new Map(rows.map((r) => [r.path, { size: r.size, at: r.at }]));
  }

  recordAction(a: Omit<ActionRecord, "id" | "at">) {
    this.meta
      .query("INSERT INTO actions (at, action, path, size, ok, message) VALUES (?, ?, ?, ?, ?, ?)")
      .run(Date.now(), a.action, a.path, a.size, a.ok ? 1 : 0, a.message);
  }

  listActions(limit = 200): ActionRecord[] {
    return (this.meta.query("SELECT * FROM actions ORDER BY id DESC LIMIT ?").all(limit) as any[]).map((r) => ({
      id: r.id,
      at: r.at,
      action: r.action,
      path: r.path,
      size: r.size,
      ok: !!r.ok,
      message: r.message,
    }));
  }

  openWriter(id: number): SnapshotWriter {
    return new SnapshotWriter(this.snapshotPath(id));
  }

  reader(id: number): SnapshotReader | null {
    const meta = this.getSnapshot(id);
    if (!meta || meta.status !== "done") return null;
    let r = this.readers.get(id);
    if (!r) {
      r = new SnapshotReader(this.snapshotPath(id), meta);
      this.readers.set(id, r);
    }
    return r;
  }

  private removeSnapshotFile(id: number) {
    this.readers.get(id)?.close();
    this.readers.delete(id);
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      const p = this.snapshotPath(id) + suffix;
      if (existsSync(p)) rmSync(p);
    }
  }
}

export class SnapshotWriter implements ScanSink {
  private db: Database;
  private insertDir;
  private insertFile;
  private pending = 0;

  constructor(path: string) {
    if (existsSync(path)) rmSync(path);
    this.db = new Database(path);
    this.db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;");
    this.db.exec(SNAPSHOT_SCHEMA);
    this.insertDir = this.db.prepare(
      "INSERT INTO dirs (id, parent_id, name, size, apparent, files, dirs, mtime, denied, denied_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    this.insertFile = this.db.prepare(
      "INSERT INTO files (dir_id, name, size, apparent, mtime, atime) VALUES (?, ?, ?, ?, ?, ?)",
    );
    this.db.exec("BEGIN");
  }

  private tick() {
    if (++this.pending >= 5000) {
      this.db.exec("COMMIT; BEGIN");
      this.pending = 0;
    }
  }

  dir(d: DirRecord) {
    this.insertDir.run(d.id, d.parentId, d.name, d.size, d.apparent, d.files, d.dirs, d.mtime, d.denied ? 1 : 0, d.deniedCount);
    this.tick();
  }

  file(f: FileRecord) {
    this.insertFile.run(f.dirId, f.name, f.size, f.apparent, f.mtime, f.atime);
    this.tick();
  }

  /** 完成写入并建索引 */
  finish() {
    this.db.exec("COMMIT");
    this.db.exec(SNAPSHOT_INDEXES);
    this.db.exec("ANALYZE");
    this.db.close();
  }

  abort() {
    try {
      this.db.exec("ROLLBACK");
    } catch {}
    this.db.close();
  }
}

export class SnapshotReader {
  private db: Database;

  constructor(path: string, readonly meta: SnapshotMeta) {
    this.db = new Database(path, { readonly: true });
  }

  close() {
    this.db.close();
  }

  dir(id: number): DirRow | null {
    const r = this.db.query("SELECT * FROM dirs WHERE id = ?").get(id);
    return r ? dirRow(r) : null;
  }

  children(id: number, limit = 1000, minSize = 0): DirRow[] {
    return (
      this.db.query("SELECT * FROM dirs WHERE parent_id = ? AND size >= ? ORDER BY size DESC LIMIT ?").all(id, minSize, limit) as any[]
    ).map(dirRow);
  }

  files(dirId: number, limit = 100): FileRow[] {
    return (this.db.query("SELECT * FROM files WHERE dir_id = ? ORDER BY size DESC LIMIT ?").all(dirId, limit) as any[]).map(fileRow);
  }

  topFiles(limit = 100): Array<FileRow & { path: string }> {
    return (this.db.query("SELECT * FROM files ORDER BY size DESC LIMIT ?").all(limit) as any[]).map((r) => {
      const f = fileRow(r);
      return { ...f, path: `${this.path(f.dirId)}/${f.name}`.replace(/^\/\//, "/") };
    });
  }

  child(parentId: number, name: string): DirRow | null {
    const r = this.db.query("SELECT * FROM dirs WHERE parent_id = ? AND name = ?").get(parentId, name);
    return r ? dirRow(r) : null;
  }

  dirsNamed(name: string): DirRow[] {
    return (this.db.query("SELECT * FROM dirs WHERE name = ?").all(name) as any[]).map(dirRow);
  }

  filesAtLeast(minSize: number): FileRow[] {
    return (this.db.query("SELECT * FROM files WHERE size >= ? ORDER BY size DESC").all(minSize) as any[]).map(fileRow);
  }

  /** 读不了的目录（展示路径，按路径排序） */
  deniedDirs(limit = 1000): { total: number; paths: string[] } {
    const total = (this.db.query("SELECT COUNT(*) AS n FROM dirs WHERE denied = 1").get() as any).n as number;
    const ids = this.db.query("SELECT id FROM dirs WHERE denied = 1").all() as any[];
    const paths = ids.map((r) => this.path(r.id)).sort().slice(0, limit);
    return { total, paths };
  }

  /** 从根到该目录的祖先链（含自身） */
  ancestors(id: number): DirRow[] {
    const chain: DirRow[] = [];
    let cur = this.dir(id);
    while (cur) {
      chain.unshift(cur);
      cur = cur.parentId == null ? null : this.dir(cur.parentId);
    }
    return chain;
  }

  path(id: number): string {
    const names = this.ancestors(id).slice(1).map((d) => d.name);
    return joinDisplay(this.meta.displayRoot, names);
  }

  /** 按展示路径查目录 */
  findByPath(displayPath: string): DirRow | null {
    const rootId = this.meta.rootId;
    if (rootId == null) return null;
    const root = this.meta.displayRoot.replace(/\/$/, "");
    if (displayPath === "/") return this.dir(rootId); // 前端用 / 表示扫描根
    let rel = displayPath;
    if (root && root !== "/") {
      if (displayPath !== root && !displayPath.startsWith(root + "/")) return null;
      rel = displayPath.slice(root.length);
    }
    const names = rel.split("/").filter(Boolean);
    let cur = this.dir(rootId);
    const q = this.db.query("SELECT * FROM dirs WHERE parent_id = ? AND name = ?");
    for (const name of names) {
      if (!cur) return null;
      const r = q.get(cur.id, name);
      cur = r ? dirRow(r) : null;
    }
    return cur;
  }
}
