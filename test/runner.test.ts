import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { measurePaths, runCommand } from "../src/server/runner";

describe("在 diskboard 里运行命令", () => {
  test("合并输出、返回退出码，在临时目录里运行", async () => {
    const r = await runCommand("echo hi; echo oops >&2; pwd; exit 3");
    expect(r.exitCode).toBe(3);
    expect(r.timedOut).toBe(false);
    expect(r.output).toContain("hi");
    expect(r.output).toContain("oops");
    expect(r.output).toContain("diskboard-run-");
    expect(r.output).not.toContain(`\n${homedir()}\n`);
  });

  test("不能等待输入：stdin 是空的", async () => {
    const r = await runCommand('read -r x && echo "got:$x" || echo "no input"');
    expect(r.output).toContain("no input");
  });

  test("超时就停掉", async () => {
    const r = await runCommand("sleep 5", 300);
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBeNull();
  });

  test("量大小：按块计，不存在的算 0", async () => {
    const dir = mkdtempSync(join(tmpdir(), "diskboard-measure-"));
    writeFileSync(join(dir, "a"), Buffer.alloc(2_000_000, 1));
    const sizes = await measurePaths([dir, join(dir, "missing")]);
    expect(sizes.get(dir)!).toBeGreaterThanOrEqual(2_000_000);
    expect(sizes.get(join(dir, "missing"))).toBe(0);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("正在被写的文件", () => {
  test("lsof 找到打开文件的进程", async () => {
    const { openBy } = await import("../src/server/cleaner");
    const dir = mkdtempSync(join(tmpdir(), "diskboard-open-"));
    const file = join(dir, "app.log");
    writeFileSync(file, "x");
    expect(openBy(file)).toEqual([]);
    // 一个一直开着这个文件的进程
    const holder = Bun.spawn(["/bin/zsh", "-c", `exec 3>>'${file}'; sleep 10`]);
    await Bun.sleep(300);
    expect(openBy(file).join()).toContain(`(${holder.pid})`);
    holder.kill();
    await holder.exited;
    rmSync(dir, { recursive: true, force: true });
  });
});
