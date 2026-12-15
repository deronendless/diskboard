/**
 * 扫描器：遍历一个卷上的目录树，按目录汇总磁盘占用。
 *
 * 规则（见 SPEC.md「扫描」）：
 * - 实际占用 = st_blocks × 512，与 du 一致；同时累计显示大小 st_size
 * - 硬链接按 dev:ino 去重，只算一次
 * - 不跨卷（st_dev 不同的目录跳过），不跟随符号链接
 * - 读不了的目录标记为 denied
 *
 * 扫描器只负责遍历和汇总，结果通过 sink 交给调用方（通常是 SQLite 写入器）。
 * 目录在其所有子目录都完成后才会交给 sink（后序），所以 sink 收到的大小已是最终值。
 */
import { lstat, readdir } from "node:fs/promises";
import type { Dirent, Stats } from "node:fs";
import { join } from "node:path";

export interface DirRecord {
  id: number;
  parentId: number | null;
  name: string;
  /** 实际占用（字节），含所有子孙 */
  size: number;
  /** 显示大小（字节），含所有子孙 */
  apparent: number;
  /** 子孙文件总数 */
  files: number;
  /** 子孙目录总数 */
  dirs: number;
  /** 子树内最新的修改时间（毫秒） */
  mtime: number;
  /** 本目录读不了 */
  denied: boolean;
  /** 子树内读不了的目录数 */
  deniedCount: number;
}

export interface FileRecord {
  dirId: number;
  name: string;
  size: number;
  apparent: number;
  mtime: number;
  atime: number;
}

export interface ScanSink {
  dir(rec: DirRecord): void;
  file(rec: FileRecord): void;
}

export interface ScanProgress {
  files: number;
  dirs: number;
  bytes: number;
  denied: number;
  currentPath: string;
  startedAt: number;
  /** 遍历完成、正在写索引 */
  indexing?: boolean;
}

export interface ScanOptions {
  root: string;
  sink: ScanSink;
  signal?: AbortSignal;
  /** 同时处理的目录数 */
  concurrency?: number;
  /** 大于等于此值的文件一律记录 */
  bigFileThreshold?: number;
  /** 每个目录额外记录最大的 N 个文件 */
  topFilesPerDir?: number;
  /** 参与「每目录最大 N 个」的最小文件大小 */
  topFileMin?: number;
  /** 由扫描器实时更新，调用方可轮询 */
  progress?: ScanProgress;
}

export interface ScanResult {
  rootId: number;
  size: number;
  apparent: number;
  files: number;
  dirs: number;
  denied: number;
  cancelled: boolean;
}

interface Node {
  id: number;
  parent: Node | null;
  name: string;
  path: string;
  /** 本目录自身的读取任务 + 未完成的子目录数 */
  pending: number;
  size: number;
  apparent: number;
  files: number;
  dirs: number;
  mtime: number;
  denied: boolean;
  deniedCount: number;
  top: FileRecord[];
}

const MB = 1024 * 1024;
const STAT_BATCH = 64;

export function newProgress(): ScanProgress {
  return { files: 0, dirs: 0, bytes: 0, denied: 0, currentPath: "", startedAt: Date.now() };
}

export async function scan(opts: ScanOptions): Promise<ScanResult> {
  const {
    root,
    sink,
    signal,
    concurrency = 32,
    bigFileThreshold = 50 * MB,
    topFilesPerDir = 20,
    topFileMin = 1 * MB,
  } = opts;
  const progress = opts.progress ?? newProgress();

  const rootStat = await lstat(root);
  if (!rootStat.isDirectory()) throw new Error(`扫描根不是目录：${root}`);
  const dev = rootStat.dev;
  const seenInodes = new Set<string>();
  let nextId = 1;

  const makeNode = (parent: Node | null, name: string, path: string, st: Stats): Node => ({
    id: nextId++,
    parent,
    name,
    path,
    pending: 1,
    size: st.blocks * 512,
    apparent: 0,
    files: 0,
    dirs: 0,
    mtime: st.mtimeMs,
    denied: false,
    deniedCount: 0,
    top: [],
  });

  const rootNode = makeNode(null, "/", root, rootStat);
  progress.bytes += rootNode.size;
  let result: ScanResult | null = null;

  const emitTopFiles = (n: Node) => {
    if (n.top.length === 0) return;
    n.top.sort((a, b) => b.size - a.size);
    n.top.forEach((f, i) => {
      if (i < topFilesPerDir || f.size >= bigFileThreshold) sink.file(f);
    });
    n.top = [];
  };

  const trimTop = (n: Node) => {
    n.top.sort((a, b) => b.size - a.size);
    n.top = n.top.filter((f, i) => i < topFilesPerDir || f.size >= bigFileThreshold);
  };

  const finalize = (n: Node) => {
    emitTopFiles(n);
    sink.dir({
      id: n.id,
      parentId: n.parent?.id ?? null,
      name: n.name,
      size: n.size,
      apparent: n.apparent,
      files: n.files,
      dirs: n.dirs,
      mtime: n.mtime,
      denied: n.denied,
      deniedCount: n.deniedCount,
    });
    progress.dirs++;
    const p = n.parent;
    if (!p) {
      result = {
        rootId: n.id,
        size: n.size,
        apparent: n.apparent,
        files: n.files,
        dirs: n.dirs,
        denied: n.deniedCount,
        cancelled: false,
      };
      return;
    }
    p.size += n.size;
    p.apparent += n.apparent;
    p.files += n.files;
    p.dirs += n.dirs + 1;
    p.deniedCount += n.deniedCount;
    if (n.mtime > p.mtime) p.mtime = n.mtime;
    n.parent = null; // 释放引用
    if (--p.pending === 0) finalize(p);
  };

  const stack: Node[] = [rootNode];

  const processDir = async (n: Node) => {
    progress.currentPath = n.path;
    let entries: Dirent[] = [];
    try {
      entries = await readdir(n.path, { withFileTypes: true });
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM") {
        n.denied = true;
        n.deniedCount++;
        progress.denied++;
      }
      // ENOENT（扫描期间被删）等其他错误：当作空目录
    }

    for (let i = 0; i < entries.length; i += STAT_BATCH) {
      if (signal?.aborted) return;
      const batch = entries.slice(i, i + STAT_BATCH);
      const stats = await Promise.all(
        batch.map((e) => lstat(join(n.path, e.name)).catch(() => null)),
      );
      batch.forEach((e, j) => {
        const st = stats[j];
        if (!st) return;
        const path = join(n.path, e.name);
        if (st.isDirectory()) {
          if (st.dev !== dev) return; // 挂载点：不跨卷
          const child = makeNode(n, e.name, path, st);
          progress.bytes += child.size;
          n.pending++;
          stack.push(child);
          return;
        }
        progress.files++;
        n.files++;
        if (st.mtimeMs > n.mtime) n.mtime = st.mtimeMs;
        if (st.nlink > 1) {
          const key = `${st.dev}:${st.ino}`;
          if (seenInodes.has(key)) return; // 硬链接已计过
          seenInodes.add(key);
        }
        const size = st.blocks * 512;
        n.size += size;
        n.apparent += st.size;
        progress.bytes += size;
        if (size >= topFileMin || size >= bigFileThreshold) {
          n.top.push({
            dirId: n.id,
            name: e.name,
            size,
            apparent: st.size,
            mtime: st.mtimeMs,
            atime: st.atimeMs,
          });
          if (n.top.length > topFilesPerDir * 10) trimTop(n);
        }
      });
    }

    if (--n.pending === 0) finalize(n);
  };

  // 工作池：LIFO 栈（深度优先）让待处理目录数量保持在较小范围
  let active = 0;
  let waiters: Array<() => void> = [];
  const wakeAll = () => {
    const w = waiters;
    waiters = [];
    w.forEach((r) => r());
  };

  const worker = async () => {
    for (;;) {
      if (signal?.aborted) {
        wakeAll();
        return;
      }
      const n = stack.pop();
      if (!n) {
        if (active === 0) {
          wakeAll();
          return;
        }
        await new Promise<void>((r) => waiters.push(r));
        continue;
      }
      active++;
      try {
        await processDir(n);
      } finally {
        active--;
      }
      wakeAll();
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));

  if (signal?.aborted || !result) {
    return {
      rootId: rootNode.id,
      size: progress.bytes,
      apparent: 0,
      files: progress.files,
      dirs: progress.dirs,
      denied: progress.denied,
      cancelled: true,
    };
  }
  return result;
}
