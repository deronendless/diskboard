/**
 * 在 diskboard 里运行清理命令，并在前后量一遍大小，算出实际腾出了多少。
 * - 用登录 shell（zsh -lic）运行：从 Finder 打开的 App 的 PATH 很短，nvm 这类工具还是 shell 函数
 * - 没有终端可以回答提问：stdin 关闭，命令要带上 -f / -y 之类的参数
 * - 工作目录是临时目录，命令不会依赖「当前在哪个项目里」
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUTPUT_LIMIT = 16_000;
export const COMMAND_TIMEOUT = 15 * 60_000;

export interface CommandRun {
  exitCode: number | null;
  timedOut: boolean;
  /** 合并后的 stdout 和 stderr，太长时只留最后一段 */
  output: string;
  ms: number;
}

export async function runCommand(command: string, timeoutMs = COMMAND_TIMEOUT): Promise<CommandRun> {
  const cwd = mkdtempSync(join(tmpdir(), "diskboard-run-"));
  const t0 = Date.now();
  try {
    const proc = Bun.spawn(["/bin/zsh", "-lic", command], {
      cwd,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, CI: "1", HOMEBREW_NO_AUTO_UPDATE: "1", NO_COLOR: "1", TERM: "dumb" },
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(proc.pid);
    }, timeoutMs);
    const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    const exitCode = await proc.exited;
    clearTimeout(timer);
    const output = cleanOutput(`${out}${err ? (out ? "\n" : "") + err : ""}`);
    return { exitCode: timedOut ? null : exitCode, timedOut, output, ms: Date.now() - t0 };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

/** 连同子进程一起停掉：只停 shell 的话，子进程还拿着输出管道，读输出会一直等 */
function killTree(pid: number) {
  const kids = spawnSync("/usr/bin/pgrep", ["-P", String(pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  for (const k of kids) killTree(Number(k));
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // 已经退出了
  }
}

/** 去掉交互 shell 在没有终端时的提示和颜色代码，只留最后一段 */
function cleanOutput(s: string): string {
  const text = s
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .split("\n")
    .filter((l) => !/^zsh: (can't set tty pgrp|no job control)/.test(l))
    .join("\n")
    .trim();
  return text.length > OUTPUT_LIMIT ? "…\n" + text.slice(-OUTPUT_LIMIT) : text;
}

/**
 * 量一组路径实际占的空间（字节）：按块计、硬链接只算一次，和扫描一致；不存在的算 0。
 * 返回每个路径的大小。
 */
export async function measurePaths(paths: string[]): Promise<Map<string, number>> {
  const sizes = new Map<string, number>(paths.map((p) => [p, 0]));
  const existing = paths.filter((p) => existsSync(p));
  if (existing.length === 0) return sizes;
  const proc = Bun.spawn(["/usr/bin/du", "-sk", ...existing], { stdout: "pipe", stderr: "ignore" });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  for (const line of out.split("\n")) {
    const m = line.match(/^(\d+)\t(.+)$/);
    if (m && sizes.has(m[2]!)) sizes.set(m[2]!, Number(m[1]) * 1024);
  }
  return sizes;
}
