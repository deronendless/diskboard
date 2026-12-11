import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEEP_SNAPSHOTS, Store, joinDisplay } from "../src/server/store";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "diskboard-store-"));
  dirs.push(d);
  return d;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const vol = { scanRoot: "/System/Volumes/Data", displayRoot: "/", volumeTotal: 100, volumeUsed: 80, volumeFree: 20, localSnapshots: 0 };

/** 写一个小快照：/ → Users → me → Library */
function writeSample(store: Store) {
  const id = store.createSnapshot(vol);
  const w = store.openWriter(id);
  const base = { apparent: 0, files: 0, dirs: 0, mtime: 0, denied: false, deniedCount: 0 };
  w.dir({ ...base, id: 4, parentId: 3, name: "Library", size: 10 });
  w.dir({ ...base, id: 3, parentId: 2, name: "me", size: 30 });
  w.dir({ ...base, id: 5, parentId: 2, name: "Shared", size: 5 });
  w.dir({ ...base, id: 2, parentId: 1, name: "Users", size: 40 });
  w.dir({ ...base, id: 1, parentId: null, name: "/", size: 50 });
  w.file({ dirId: 3, name: "big.bin", size: 20, apparent: 20, mtime: 0, atime: 0 });
  w.finish();
  store.finishSnapshot(id, "done", { rootId: 1, size: 50 });
  return id;
}

describe("joinDisplay", () => {
  test("根为 / 时不产生双斜杠", () => {
    expect(joinDisplay("/", [])).toBe("/");
    expect(joinDisplay("/", ["Users", "me"])).toBe("/Users/me");
    expect(joinDisplay("/Volumes/X", ["a"])).toBe("/Volumes/X/a");
  });
});

describe("Store", () => {
  test("按路径查目录、祖先链、子目录按大小排序", () => {
    const store = new Store(tmp());
    const id = writeSample(store);
    const r = store.reader(id)!;
    expect(r.findByPath("/")?.id).toBe(1);
    expect(r.findByPath("/Users/me/Library")?.id).toBe(4);
    expect(r.findByPath("/Users/nobody")).toBeNull();
    expect(r.path(4)).toBe("/Users/me/Library");
    expect(r.ancestors(4).map((d) => d.name)).toEqual(["/", "Users", "me", "Library"]);
    expect(r.children(2).map((d) => d.name)).toEqual(["me", "Shared"]);
    expect(r.topFiles(10)[0]).toMatchObject({ name: "big.bin", path: "/Users/me/big.bin" });
  });

  test("只保留最近的快照，钉住的不删", () => {
    const store = new Store(tmp());
    const first = writeSample(store);
    store.setPinned(first, true);
    const ids = Array.from({ length: KEEP_SNAPSHOTS + 2 }, () => writeSample(store));
    const kept = store.listSnapshots().map((s) => s.id);
    expect(kept).toContain(first);
    expect(kept).toHaveLength(KEEP_SNAPSHOTS + 1);
    expect(existsSync(store.snapshotPath(ids[0]!))).toBe(false);
    expect(existsSync(store.snapshotPath(ids.at(-1)!))).toBe(true);
  });

  test("取消的扫描不留下文件，也不算最新快照", () => {
    const store = new Store(tmp());
    const done = writeSample(store);
    const id = store.createSnapshot(vol);
    store.openWriter(id).abort();
    store.finishSnapshot(id, "cancelled", {});
    expect(existsSync(store.snapshotPath(id))).toBe(false);
    expect(store.latestDone()?.id).toBe(done);
  });
});
