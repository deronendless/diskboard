/**
 * diskboard 后端入口：只监听 127.0.0.1，所有 /api 请求校验 token 和 Host。
 */
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import index from "../web/index.html";
import pkg from "../../package.json";
import { existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { clearInstance, findRunning, inAppBundle, logToFile, urlOf, writeInstance } from "./instance";
import { DEMO_HOME, demoLookup, demoReadText, seedDemo } from "./demo";
import { diffChildren, hotspots } from "./diff";
import { checkTrashTarget, moveToTrash, openBy, readOnlyFix, readOnlyParts, reveal, type TrashResult } from "./cleaner";
import { systemLookup } from "./lookups";
import { measurePaths, runCommand } from "./runner";
import type { ErrorCode } from "./errors";
import { defaultContext, evaluate, loadRules, type Evaluation, type RuleMatch } from "./rules";
import { ScanManager } from "./scan-manager";
import { Store, type DirRow, type FileRow, type MarkStatus, type SnapshotReader } from "./store";
import { defaultScanRoot, volumeInfo } from "./volume";

const dev = process.argv.includes("--dev");
/** 演示模式：用虚构数据，不扫描、不动任何文件 */
const demo = !!process.env.DISKBOARD_DEMO;
const dataDir = demo
  ? join(tmpdir(), "diskboard-demo")
  : (process.env.DISKBOARD_DATA ?? join(homedir(), "Library/Application Support/diskboard"));
const token = process.env.DISKBOARD_TOKEN ?? crypto.randomUUID().replaceAll("-", "");
const openBrowser = (url: string) => {
  if (!process.env.DISKBOARD_NO_OPEN) Bun.spawn(["open", url]);
};

if (demo) rmSync(dataDir, { recursive: true, force: true }); // 每次启动都重新生成演示数据
mkdirSync(dataDir, { recursive: true });
if (inAppBundle()) logToFile(join(dataDir, "diskboard.log"));

// 单实例：已经有一个在运行，就打开它然后退出
const running = await findRunning(dataDir);
if (running) {
  console.log(`diskboard 已在运行（pid ${running.pid}），打开已有实例`);
  openBrowser(urlOf(running));
  process.exit(0);
}

const store = new Store(dataDir);
const scans = new ScanManager(store, defaultScanRoot(), () => store.reconcileMarks((p) => existsSync(p)));
const uid = process.getuid?.() ?? -1;
if (demo) seedDemo(store);
const demoOff = () => fail(403, "demo");

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const fail = (status: number, error: ErrorCode) => json({ error }, status);

let allowedHosts = new Set<string>();

/** 防跨站请求和 DNS 重绑定：Host 必须是本机地址，并带正确的 token */
function guard(req: Request): Response | null {
  const host = req.headers.get("host") ?? "";
  if (!allowedHosts.has(host)) return fail(403, "host");
  if (req.headers.get("x-diskboard-token") !== token) return fail(401, "token");
  return null;
}

type Handler = (req: Request & { params: Record<string, string> }) => Response | Promise<Response>;
const api = (h: Handler): Handler => (req) => guard(req) ?? h(req);

function readerFor(idParam: string): SnapshotReader | Response {
  const id = idParam === "latest" ? store.latestDone()?.id : Number(idParam);
  const r = id ? store.reader(id) : null;
  return r ?? fail(404, "not-found");
}

// ---------- 能在 diskboard 里运行的命令 ----------

/** 清理时给过的修复命令（chmod），也允许运行 */
const issuedFixes = new Set<string>();
/** 不对应某个目录的命令：用磁盘可用空间的变化算腾出多少 */
const VOLUME_COMMANDS = ["tmutil deletelocalsnapshots /"];

/** 只运行 diskboard 自己生成的命令：命令 → 它要清理的那些建议项 */
function runnableCommands(): Map<string, RuleMatch[]> {
  const map = new Map<string, RuleMatch[]>();
  for (const c of [...VOLUME_COMMANDS, ...issuedFixes]) map.set(c, []);
  const r = readerFor("latest");
  if (!(r instanceof Response))
    for (const m of evaluationFor(r).matches) if (m.command) map.set(m.command, [...(map.get(m.command) ?? []), m]);
  return map;
}

// ---------- 规则求值（按快照和规则版本缓存） ----------

const evalCache = new Map<string, Evaluation>();
let rulesError: string | undefined;

function evaluationFor(r: SnapshotReader): Evaluation {
  const { rules, version, error } = loadRules(dataDir);
  rulesError = error;
  const key = `${r.meta.id}:${version}`;
  let ev = evalCache.get(key);
  if (!ev) {
    const t0 = Date.now();
    ev = evaluate(
      r,
      rules,
      demo
        ? { home: DEMO_HOME, now: Date.now(), uid, stat: () => ({ uid }), readText: demoReadText, lookup: demoLookup }
        : { ...defaultContext(), lookup: systemLookup },
    );
    console.log(`规则求值：快照 ${r.meta.id}，${ev.matches.length} 条建议，用时 ${Date.now() - t0}ms`);
    evalCache.clear();
    evalCache.set(key, ev);
  }
  return ev;
}

/** 给目录行和文件行补上规则命中和标记状态 */
function annotate(r: SnapshotReader, basePath: string) {
  const ev = evaluationFor(r);
  const byPath = new Map(ev.matches.map((m) => [m.path, m]));
  const ruleById = new Map(ev.rules.map((x) => [x.id, x]));
  const marks = new Map(store.listMarks().map((m) => [m.path, m.status]));
  const base = basePath === "/" ? "" : basePath;
  const info = (name: string) => {
    const path = `${base}/${name}`;
    const m = byPath.get(path);
    const rule = m ? ruleById.get(m.ruleId) : undefined;
    return { rule: rule ? { id: rule.id, name: rule.name, en: rule.en, risk: rule.risk } : null, mark: marks.get(path) ?? null };
  };
  return {
    dir: (d: DirRow) => ({ ...d, ...info(d.name) }),
    file: (f: FileRow) => ({ ...f, ...info(f.name) }),
  };
}

/** 解析 ?from=&to= 两个快照 */
function diffPair(url: URL): { from: SnapshotReader; to: SnapshotReader } | Response {
  const from = store.reader(Number(url.searchParams.get("from")));
  const to = store.reader(Number(url.searchParams.get("to")));
  if (!from || !to) return fail(404, "not-found");
  return { from, to };
}

interface TreeNode extends DirRow {
  children?: TreeNode[];
}

/** 层带数据：取子目录前 limit 个（只要不小于 min 字节的），逐层展开到 depth */
function subtree(r: SnapshotReader, id: number, depth: number, limit: number, min: number): TreeNode[] {
  return r
    .children(id, limit, min)
    .map((c) => (depth > 1 && c.dirs > 0 ? { ...c, children: subtree(r, c.id, depth - 1, limit, min) } : c));
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.DISKBOARD_PORT ?? 0),
  development: dev ? { hmr: true, console: true } : false,
  routes: {
    "/": index,

    "/api/state": {
      GET: api(() => {
        const { scanRoot } = defaultScanRoot();
        const latest = store.latestDone();
        const volume =
          demo && latest
            ? { total: latest.volumeTotal, used: latest.volumeUsed, free: latest.volumeFree, localSnapshots: 0 }
            : volumeInfo(scanRoot);
        return json({
          version: pkg.version,
          demo,
          volume,
          scanRoot,
          scan: scans.running,
          latest: store.latestDone(),
          snapshots: store.listSnapshots(),
        });
      }),
    },

    "/api/scan": {
      POST: api(() => {
        if (demo) return demoOff();
        if (scans.running) return fail(409, "scan-running");
        return json(scans.start());
      }),
    },

    "/api/scan/cancel": {
      POST: api(() => {
        scans.cancel();
        return json({ ok: true });
      }),
    },

    "/api/snapshots/:id/pin": {
      POST: api(async (req) => {
        const body = (await req.json().catch(() => ({}))) as { pinned?: boolean };
        store.setPinned(Number(req.params.id), !!body.pinned);
        return json({ ok: true });
      }),
    },

    "/api/snapshots/:id/delete": {
      POST: api((req) => {
        const id = Number(req.params.id);
        if (scans.running?.snapshotId === id) return fail(409, "scan-in-progress");
        if (!store.getSnapshot(id)) return fail(404, "not-found");
        store.deleteSnapshot(id);
        return json({ ok: true });
      }),
    },

    "/api/diff": {
      GET: api((req) => {
        const url = new URL(req.url);
        const pair = diffPair(url);
        if (pair instanceof Response) return pair;
        const res = diffChildren(pair.from, pair.to, url.searchParams.get("path") || "/");
        return res ? json({ from: pair.from.meta, to: pair.to.meta, ...res }) : fail(404, "not-found");
      }),
    },

    "/api/diff/hotspots": {
      GET: api((req) => {
        const url = new URL(req.url);
        const pair = diffPair(url);
        if (pair instanceof Response) return pair;
        const threshold = Math.max(1e6, Number(url.searchParams.get("threshold") ?? 1e8));
        const t0 = Date.now();
        const rows = hotspots(pair.from, pair.to, threshold).slice(0, 200);
        console.log(`对比热点：快照 ${pair.from.meta.id} → ${pair.to.meta.id}，阈值 ${threshold}，${rows.length} 项，用时 ${Date.now() - t0}ms`);
        return json({ from: pair.from.meta, to: pair.to.meta, threshold, rows });
      }),
    },

    "/api/snapshots/:id/node": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        const url = new URL(req.url);
        const path = url.searchParams.get("path");
        const node = path ? r.findByPath(path) : r.dir(Number(url.searchParams.get("id") ?? r.meta.rootId));
        if (!node) return fail(404, "not-found");
        const nodePath = r.path(node.id);
        const a = annotate(r, nodePath);
        return json({
          snapshot: r.meta,
          node,
          path: nodePath,
          ancestors: r.ancestors(node.id).map((d) => ({ id: d.id, name: d.name })),
          children: r.children(node.id, 500).map(a.dir),
          files: r.files(node.id, 50).map(a.file),
        });
      }),
    },

    "/api/snapshots/:id/tree": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        const url = new URL(req.url);
        const id = Number(url.searchParams.get("id") ?? r.meta.rootId);
        const depth = Math.min(Number(url.searchParams.get("depth") ?? 2), 4);
        const limit = Math.min(Number(url.searchParams.get("limit") ?? 40), 100);
        const node = r.dir(id);
        if (!node) return fail(404, "not-found");
        // 层带只画占比不小于 minShare 的目录，避免深层展开时节点爆炸
        const min = node.size * Math.min(Math.max(Number(url.searchParams.get("minShare") ?? 0), 0), 0.1);
        return json({ ...node, children: subtree(r, id, depth, limit, min) });
      }),
    },

    "/api/snapshots/:id/top-files": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        const limit = Math.min(Number(new URL(req.url).searchParams.get("limit") ?? 100), 1000);
        return json(r.topFiles(limit));
      }),
    },

    "/api/snapshots/:id/denied": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        return json(r.deniedDirs(1000));
      }),
    },

    "/api/snapshots/:id/suggestions": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        const ev = evaluationFor(r);
        const marks = new Map(store.listMarks().map((m) => [m.path, m]));
        const measures = store.listMeasures();
        const scannedAt = r.meta.finishedAt ?? r.meta.startedAt;
        const minSize = new Map(ev.rules.map((x) => [x.id, x.minSize ?? 0]));
        // 已清理的不再列出；清理后重新量过的用新大小，小到不值得清的也不再列出；标记状态随建议一起返回
        const matches = ev.matches
          .filter((m) => marks.get(m.path)?.status !== "cleaned")
          .map((m) => {
            const fresh = measures.get(m.path);
            return fresh && fresh.at > scannedAt ? { ...m, size: fresh.size, measuredAt: fresh.at } : m;
          })
          .filter((m) => !("measuredAt" in m) || m.size >= Math.max(minSize.get(m.ruleId) ?? 0, 1e6))
          .map((m) => ({ ...m, mark: marks.get(m.path)?.status ?? null }));
        return json({
          rules: ev.rules.filter((x) => x.risk !== "info"),
          matches,
          categories: ev.categories,
          uncategorized: ev.uncategorized,
          rulesError,
        });
      }),
    },

    "/api/marks": {
      GET: api(() => json({ marks: store.listMarks(), totalFreed: store.totalFreed() })),
      POST: api(async (req) => {
        const b = (await req.json().catch(() => null)) as {
          path?: string;
          kind?: "dir" | "file";
          status?: MarkStatus | null;
          note?: string;
          size?: number;
          ruleId?: string;
        } | null;
        if (!b?.path || !b.path.startsWith("/")) return fail(400, "bad-request");
        if (b.status == null) {
          store.deleteMark(b.path);
          return json({ ok: true });
        }
        if (b.status !== "marked" && b.status !== "ignored") return fail(400, "bad-request");
        store.upsertMark({ path: b.path, kind: b.kind === "file" ? "file" : "dir", status: b.status, note: b.note, size: Number(b.size ?? 0), ruleId: b.ruleId });
        return json({ ok: true });
      }),
    },

    "/api/trash": {
      POST: api(async (req) => {
        if (demo) return demoOff();
        const b = (await req.json().catch(() => null)) as { items?: Array<{ path: string; kind?: "dir" | "file"; size?: number; ruleId?: string }> } | null;
        const items = b?.items ?? [];
        if (items.length === 0 || items.length > 500) return fail(400, "bad-request");
        const { rules } = loadRules(dataDir);
        const ctx = { home: homedir(), uid, dataDir, rules };
        const results: TrashResult[] = [];
        for (const it of items) {
          let reason = checkTrashTarget(String(it.path), ctx);
          const holders = !reason && it.kind === "file" ? openBy(it.path) : [];
          if (holders.length) reason = "in-use";
          const res: TrashResult = reason
            ? { path: it.path, ok: false, reason, message: holders.length ? holders.join(", ") : undefined }
            : await moveToTrash(it.path);
          if (reason === "read-only") {
            res.fix = readOnlyFix(readOnlyParts(it.path, lstatSync(it.path).isDirectory()));
            issuedFixes.add(res.fix);
          }
          results.push(res);
          const size = Number(it.size ?? 0);
          store.recordAction({ action: "trash", path: it.path, size, ok: res.ok, message: [res.reason, res.message].filter(Boolean).join(": ") || null });
          if (res.ok) store.markCleaned(it.path, it.kind === "file" ? "file" : "dir", size, it.ruleId ?? store.getMark(it.path)?.ruleId ?? null);
        }
        return json({ results, totalFreed: store.totalFreed() });
      }),
    },

    "/api/run": {
      POST: api(async (req) => {
        if (demo) return demoOff();
        const b = (await req.json().catch(() => null)) as { command?: string } | null;
        const command = String(b?.command ?? "");
        // 只运行 diskboard 自己生成的命令，不接受任意字符串
        const targets = runnableCommands().get(command);
        if (!targets || !command.trim() || /[\x00-\x1f\x7f]/.test(command)) return fail(400, "bad-request");
        // 命令可能要跑好几分钟，这个请求不超时
        server.timeout(req, 0);

        const paths = targets.map((m) => m.path);
        const volume = VOLUME_COMMANDS.includes(command);
        const freeBefore = volumeInfo(defaultScanRoot().scanRoot).free;
        const before = await measurePaths(paths);
        const run = await runCommand(command);
        const after = await measurePaths(paths);
        const freeAfter = volumeInfo(defaultScanRoot().scanRoot).free;

        const items = targets.map((m) => {
          const was = before.get(m.path) ?? 0;
          const now = after.get(m.path) ?? 0;
          return { path: m.path, before: was, after: now, freed: Math.max(0, was - now) };
        });
        const freed = volume ? Math.max(0, freeAfter - freeBefore) : items.reduce((s, i) => s + i.freed, 0);
        for (const [i, m] of targets.entries()) {
          const it = items[i]!;
          if (it.after === 0 || !existsSync(m.path)) store.markCleaned(m.path, m.kind, it.freed, m.ruleId);
          else {
            store.setMeasure(m.path, it.after);
            // 只清掉一部分时也计入「已清理」的总数
            if (it.freed > 0) store.recordAction({ action: "command-freed", path: m.path, size: it.freed, ok: true, message: null });
          }
        }
        if (volume && freed > 0) store.recordAction({ action: "command-freed", path: command, size: freed, ok: true, message: null });
        const ok = run.exitCode === 0;
        store.recordAction({
          action: "command",
          path: command,
          size: freed,
          ok,
          message: ok ? null : run.timedOut ? "timeout" : `exit ${run.exitCode}`,
        });
        console.log(`运行命令：${command}，退出码 ${run.exitCode}，腾出 ${(freed / 1e9).toFixed(2)} GB，用时 ${run.ms}ms`);
        return json({ ok, exitCode: run.exitCode, timedOut: run.timedOut, output: run.output, freed, items, totalFreed: store.totalFreed() });
      }),
    },

    "/api/reveal": {
      POST: api(async (req) => {
        if (demo) return demoOff();
        const b = (await req.json().catch(() => null)) as { path?: string } | null;
        if (!b?.path || !b.path.startsWith("/") || !existsSync(b.path)) return fail(404, "not-found");
        reveal(b.path);
        return json({ ok: true });
      }),
    },

    "/api/actions": {
      GET: api(() => json(store.listActions(200))),
    },

    "/api/shutdown": {
      POST: api(() => {
        console.log("收到退出请求");
        setTimeout(shutdown, 100);
        return json({ ok: true });
      }),
    },

    "/api/*": () => fail(404, "not-found"),
  },
  fetch: () => new Response("Not found", { status: 404 }),
});

allowedHosts = new Set([`127.0.0.1:${server.port}`, `localhost:${server.port}`]);
const port = server.port!;
writeInstance(dataDir, { pid: process.pid, port, token });

function shutdown() {
  scans.cancel();
  clearInstance(dataDir);
  server.stop(true);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

const url = urlOf({ port, token });
console.log(`diskboard ${pkg.version} 已启动：${url}`);
console.log(demo ? "演示模式：数据是虚构的，不会扫描或移动任何文件" : `数据目录：${dataDir}`);
openBrowser(url);
