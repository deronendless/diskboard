/**
 * 「在终端中运行」：把命令写进一个临时 .command 脚本，用 Terminal 打开。
 * 脚本先显示命令，等用户按回车才执行，关掉窗口就算取消；不需要「自动化」权限。
 */
import { chmodSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shellQuote } from "./rules";

export type Lang = "zh" | "en";

const PROMPT: Record<Lang, { title: string; ask: string; done: string; failed: string }> = {
  zh: {
    title: "diskboard 要运行这条命令：",
    ask: "按回车运行，关掉窗口取消 ",
    done: "完成。回到 diskboard 重新扫描，大小才会更新。",
    failed: "命令失败，退出码：",
  },
  en: {
    title: "diskboard will run this command:",
    ask: "Press Return to run, or close this window to cancel ",
    done: "Done. Scan again in diskboard to see the new sizes.",
    failed: "The command failed with exit code ",
  },
};

/** 一行、不含控制字符的命令才能放进脚本 */
export const isSingleLine = (command: string) => command.trim() !== "" && !/[\x00-\x1f\x7f]/.test(command);

export function terminalScript(command: string, lang: Lang): string {
  const p = PROMPT[lang];
  return [
    "#!/bin/zsh",
    'rm -f -- "$0"',
    "clear",
    `print -r -- ${shellQuote(p.title)}`,
    "print",
    `print -r -- ${shellQuote(`  ${command}`)}`,
    "print",
    `read -r ${shellQuote(`?${p.ask}`)} || exit 1`,
    command,
    "code=$?",
    "print",
    `if (( code == 0 )); then print -r -- ${shellQuote(p.done)}; else print -r -- ${shellQuote(p.failed)}"$code"; fi`,
    "",
  ].join("\n");
}

export async function openInTerminal(command: string, lang: Lang): Promise<boolean> {
  const file = join(tmpdir(), `diskboard-${crypto.randomUUID()}.command`);
  writeFileSync(file, terminalScript(command, lang), { mode: 0o700 });
  chmodSync(file, 0o700);
  const proc = Bun.spawn(["open", "-a", "Terminal", file], { stdout: "ignore", stderr: "ignore" });
  return (await proc.exited) === 0;
}
