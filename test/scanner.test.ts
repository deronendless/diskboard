import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, openSync, ftruncateSync, closeSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scan, type DirRecord, type FileRecord } from "../src/server/scanner";

const MB = 1024 * 1024;
let root: string;

function collect() {
  const dirs = new Map<number, DirRecord>();
  const files: FileRecord[] = [];
  return {
    dirs,
    files,
    sink: { dir: (d: DirRecord) => dirs.set(d.id, d), file: (f: FileRecord) => files.push(f) },
    byName: (name: string) => [...dirs.values()].find((d) => d.name === name)!,
  };
}

/** 文件在磁盘上的实际占用（APFS 块对齐后可能略大于内容） */
const blocks = (p: string) => lstatSync(p).blocks * 512;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "diskboard-test-"));
  // root/
  //   a/one.bin (2MB)
  //   a/hard.bin -> 硬链接到 one.bin
  //   a/deep/x/y/z.bin (1MB)
  //   b/sparse.img (显示 1GB，实际几乎为 0)
  //   b/link -> a/one.bin（符号链接）
  //   locked/（权限 000）
  //   small/ 25 个 1.5MB 文件
  mkdirSync(join(root, "a/deep/x/y"), { recursive: true });
  mkdirSync(join(root, "b"));
  mkdirSync(join(root, "locked"));
  mkdirSync(join(root, "small"));
  writeFileSync(join(root, "a/one.bin"), Buffer.alloc(2 * MB, 1));
  linkSync(join(root, "a/one.bin"), join(root, "a/hard.bin"));
  writeFileSync(join(root, "a/deep/x/y/z.bin"), Buffer.alloc(1 * MB, 1));
  const fd = openSync(join(root, "b/sparse.img"), "w");
  ftruncateSync(fd, 1024 * MB);
  closeSync(fd);
  symlinkSync(join(root, "a/one.bin"), join(root, "b/link"));
  for (let i = 0; i < 25; i++) {
    writeFileSync(join(root, `small/f${String(i).padStart(2, "0")}.bin`), Buffer.alloc(1.5 * MB + i * 1024, 1));
  }
  writeFileSync(join(root, "locked/secret.bin"), Buffer.alloc(MB, 1));
  chmodSync(join(root, "locked"), 0o000);
});

afterAll(() => {
  chmodSync(join(root, "locked"), 0o755);
  rmSync(root, { recursive: true, force: true });
});

describe("scan", () => {
  test("硬链接只算一次，文件数照常计", async () => {
    const c = collect();
    await scan({ root, sink: c.sink });
    const a = c.byName("a");
    const oneBin = blocks(join(root, "a/one.bin"));
    const zBin = blocks(join(root, "a/deep/x/y/z.bin"));
    expect(a.files).toBe(3);
    // 目录自身也占块，所以用范围判断：两份 2MB 只算一份
    expect(a.size).toBeGreaterThanOrEqual(oneBin + zBin);
    expect(a.size).toBeLessThan(oneBin * 2 + zBin);
  });

  test("稀疏文件按实际占用计，显示大小单独记", async () => {
    const c = collect();
    await scan({ root, sink: c.sink });
    const b = c.byName("b");
    expect(b.apparent).toBeGreaterThanOrEqual(1024 * MB);
    expect(b.size).toBeLessThan(1 * MB);
  });

  test("不跟随符号链接", async () => {
    const c = collect();
    await scan({ root, sink: c.sink });
    // b 里只有稀疏文件和符号链接，如果跟随了链接会多出 2MB
    expect(c.byName("b").size).toBeLessThan(1 * MB);
    expect(c.byName("b").files).toBe(2);
  });

  test("深层目录的大小逐级汇总到祖先", async () => {
    const c = collect();
    const res = await scan({ root, sink: c.sink });
    const y = c.byName("y");
    const x = c.byName("x");
    const deep = c.byName("deep");
    expect(y.size).toBeGreaterThanOrEqual(blocks(join(root, "a/deep/x/y/z.bin")));
    expect(x.size).toBeGreaterThanOrEqual(y.size);
    expect(deep.size).toBeGreaterThanOrEqual(x.size);
    expect(deep.dirs).toBe(2);
    const rootRec = c.dirs.get(res.rootId)!;
    expect(rootRec.parentId).toBeNull();
    expect(rootRec.size).toBe(res.size);
    const childSum = [...c.dirs.values()]
      .filter((d) => d.parentId === res.rootId)
      .reduce((s, d) => s + d.size, 0);
    expect(rootRec.size).toBeGreaterThanOrEqual(childSum);
  });

  test("读不了的目录标记为 denied 并向上计数", async () => {
    const c = collect();
    const res = await scan({ root, sink: c.sink });
    const locked = c.byName("locked");
    expect(locked.denied).toBe(true);
    expect(locked.files).toBe(0);
    expect(res.denied).toBe(1);
    expect(c.dirs.get(res.rootId)!.deniedCount).toBe(1);
  });

  test("每个目录只记录最大的 N 个文件，大文件一律记录", async () => {
    const c = collect();
    await scan({ root, sink: c.sink, topFilesPerDir: 20, bigFileThreshold: 50 * MB });
    const small = c.byName("small");
    const smallFiles = c.files.filter((f) => f.dirId === small.id);
    expect(smallFiles).toHaveLength(20);
    // 记录下来的应该是最大的 20 个（f05..f24）
    expect(smallFiles.map((f) => f.name).sort()[0]).toBe("f05.bin");

    // 阈值取 f20 的实际占用；APFS 按 4KB 块取整，所以达到阈值的文件数按实际块大小算
    const threshold = blocks(join(root, "small/f20.bin"));
    const expected = Array.from({ length: 25 }, (_, i) =>
      blocks(join(root, `small/f${String(i).padStart(2, "0")}.bin`)),
    ).filter((b) => b >= threshold).length;
    const c2 = collect();
    await scan({ root, sink: c2.sink, topFilesPerDir: 2, bigFileThreshold: threshold });
    const small2 = c2.byName("small");
    // 达到阈值的文件无论排名都记录，所以不止 2 个
    expect(expected).toBeGreaterThan(2);
    expect(c2.files.filter((f) => f.dirId === small2.id).length).toBe(expected);
  });

  test("可以取消", async () => {
    const c = collect();
    const ac = new AbortController();
    ac.abort();
    const res = await scan({ root, sink: c.sink, signal: ac.signal });
    expect(res.cancelled).toBe(true);
  });

  test("结果与 du 一致（误差 1% 内）", async () => {
    const c = collect();
    const res = await scan({ root, sink: c.sink });
    const out = Bun.spawnSync(["du", "-sk", root]).stdout.toString();
    const duBytes = Number(out.split(/\s+/)[0]) * 1024;
    expect(Math.abs(res.size - duBytes) / duBytes).toBeLessThan(0.01);
  });
});
