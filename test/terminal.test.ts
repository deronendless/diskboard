import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isSingleLine, terminalScript } from "../src/server/terminal";

describe("在终端中运行", () => {
  test("只接受一行命令", () => {
    expect(isSingleLine("npm cache clean --force")).toBe(true);
    expect(isSingleLine("git -C '/a b' worktree remove '/a b/x'")).toBe(true);
    expect(isSingleLine("echo a\nrm -rf ~")).toBe(false);
    expect(isSingleLine("echo a\r")).toBe(false);
    expect(isSingleLine("  ")).toBe(false);
  });

  test("脚本先显示命令，回车后才运行，关窗口不运行", async () => {
    const dir = mkdtempSync(join(tmpdir(), "diskboard-term-"));
    const out = join(dir, "ran");
    const command = `echo "it's ok" > '${out}'`;
    const script = join(dir, "run.command");
    writeFileSync(script, terminalScript(command, "en"));

    // 直接结束输入（相当于关掉窗口）：不运行
    const env = { ...process.env, TERM: "dumb" };
    const first = Bun.spawn(["/bin/zsh", script], { stdin: "ignore", stdout: "pipe", env });
    const shown = await new Response(first.stdout).text();
    await first.exited;
    expect(shown).toContain(command);
    expect(await Bun.file(out).exists()).toBe(false);
    // 脚本运行后会删除自己
    expect(await Bun.file(script).exists()).toBe(false);

    writeFileSync(script, terminalScript(command, "zh"));
    const second = Bun.spawn(["/bin/zsh", script], { stdin: new Blob(["\n"]), stdout: "pipe", env });
    const done = await new Response(second.stdout).text();
    await second.exited;
    expect(await Bun.file(out).text()).toBe("it's ok\n");
    expect(done).toContain("重新扫描");

    // 命令失败时显示退出码
    writeFileSync(script, terminalScript("(exit 3)", "en"));
    const third = Bun.spawn(["/bin/zsh", script], { stdin: new Blob(["\n"]), stdout: "pipe", env });
    expect(await new Response(third.stdout).text()).toContain("exit code 3");
    rmSync(dir, { recursive: true, force: true });
  });
});
