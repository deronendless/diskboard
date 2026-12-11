/**
 * diskboard 后端入口：只监听 127.0.0.1，所有 /api 请求校验 token 和 Host。
 */
import { homedir } from "node:os";
import { join } from "node:path";
import index from "../web/index.html";
import { ScanManager } from "./scan-manager";
import { Store, type DirRow, type SnapshotReader } from "./store";
import { defaultScanRoot, volumeInfo } from "./volume";

const dev = process.argv.includes("--dev");
const dataDir = process.env.DISKBOARD_DATA ?? join(homedir(), "Library/Application Support/diskboard");
const token = process.env.DISKBOARD_TOKEN ?? crypto.randomUUID().replaceAll("-", "");

const store = new Store(dataDir);
const scans = new ScanManager(store);

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const fail = (status: number, message: string) => json({ error: message }, status);

let allowedHosts = new Set<string>();

/** 防跨站请求和 DNS 重绑定：Host 必须是本机地址，并带正确的 token */
function guard(req: Request): Response | null {
  const host = req.headers.get("host") ?? "";
  if (!allowedHosts.has(host)) return fail(403, "Host 不被允许");
  if (req.headers.get("x-diskboard-token") !== token) return fail(401, "token 无效");
  return null;
}

type Handler = (req: Request & { params: Record<string, string> }) => Response | Promise<Response>;
const api = (h: Handler): Handler => (req) => guard(req) ?? h(req);

function readerFor(idParam: string): SnapshotReader | Response {
  const id = idParam === "latest" ? store.latestDone()?.id : Number(idParam);
  const r = id ? store.reader(id) : null;
  return r ?? fail(404, "快照不存在");
}

interface TreeNode extends DirRow {
  children?: TreeNode[];
}

/** 树图数据：取子目录前 limit 个，逐层展开到 depth */
function subtree(r: SnapshotReader, id: number, depth: number, limit: number): TreeNode[] {
  return r.children(id, limit).map((c) =>
    depth > 1 && c.dirs > 0 ? { ...c, children: subtree(r, c.id, depth - 1, limit) } : c,
  );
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
        return json({
          volume: volumeInfo(scanRoot),
          scanRoot,
          scan: scans.running,
          latest: store.latestDone(),
          snapshots: store.listSnapshots(),
        });
      }),
    },

    "/api/scan": {
      POST: api(() => {
        if (scans.running) return fail(409, "已有扫描在进行");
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

    "/api/snapshots/:id/node": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        const url = new URL(req.url);
        const path = url.searchParams.get("path");
        const node = path ? r.findByPath(path) : r.dir(Number(url.searchParams.get("id") ?? r.meta.rootId));
        if (!node) return fail(404, "目录不存在");
        return json({
          snapshot: r.meta,
          node,
          path: r.path(node.id),
          ancestors: r.ancestors(node.id).map((d) => ({ id: d.id, name: d.name })),
          children: r.children(node.id, 500),
          files: r.files(node.id, 50),
        });
      }),
    },

    "/api/snapshots/:id/tree": {
      GET: api((req) => {
        const r = readerFor(req.params.id!);
        if (r instanceof Response) return r;
        const url = new URL(req.url);
        const id = Number(url.searchParams.get("id") ?? r.meta.rootId);
        const depth = Math.min(Number(url.searchParams.get("depth") ?? 2), 3);
        const limit = Math.min(Number(url.searchParams.get("limit") ?? 40), 100);
        const node = r.dir(id);
        if (!node) return fail(404, "目录不存在");
        return json({ ...node, children: subtree(r, id, depth, limit) });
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

    "/api/*": () => fail(404, "接口不存在"),
  },
  fetch: () => new Response("Not found", { status: 404 }),
});

allowedHosts = new Set([`127.0.0.1:${server.port}`, `localhost:${server.port}`]);
const url = `http://127.0.0.1:${server.port}/?token=${token}`;
console.log(`diskboard 已启动：${url}`);
console.log(`数据目录：${dataDir}`);
if (!process.env.DISKBOARD_NO_OPEN) Bun.spawn(["open", url]);
