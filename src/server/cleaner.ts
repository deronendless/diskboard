/**
 * 清理动作：只做「移到废纸篓」（/usr/bin/trash，保留「放回原处」），不做永久删除。
 * 每个路径执行前都要过 checkTrashTarget。
 */
import { accessSync, constants, lstatSync } from "node:fs";
import { dirname, normalize } from "node:path";
import type { TrashRefusal } from "./errors";
import { expandHome, globToRegExp, shellQuote, type Rule } from "./rules";

export interface TrashContext {
  home: string;
  uid: number;
  dataDir: string;
  rules: Rule[];
}

/** 这些目录本身永远不能移走（它们下面的内容可以） */
export function protectedPaths(home: string): Set<string> {
  const homeKids = ["Library", "Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures", "Public", "Applications", ".Trash"];
  return new Set([
    "/",
    "/Users",
    "/Applications",
    "/System",
    "/Library",
    "/usr",
    "/usr/local",
    "/private",
    "/opt",
    "/opt/homebrew",
    "/bin",
    "/sbin",
    "/Volumes",
    home,
    ...homeKids.map((k) => `${home}/${k}`),
  ]);
}

type Stat = (path: string) => { uid: number; isDirectory?: () => boolean };

function isWritable(path: string): boolean {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * 移动时要有写权限的位置：上级目录；移动的是目录时还有它自己（要改它的 ..）。
 * 从 zip 解压出来的 __MACOSX 之类常是只读的，这里返回其中没有写权限的那些。
 */
export function readOnlyParts(path: string, isDir: boolean, writable = isWritable): string[] {
  return [dirname(path), ...(isDir ? [path] : [])].filter((p) => !writable(p));
}

/** 只读导致不能移动时给的修复命令 */
export const readOnlyFix = (parts: string[]) => `chmod u+w ${parts.map(shellQuote).join(" ")}`;

/** 返回拒绝原因；可以移到废纸篓时返回 null */
export function checkTrashTarget(path: string, ctx: TrashContext, stat: Stat = lstatSync, writable = isWritable): TrashRefusal | null {
  if (!path.startsWith("/")) return "relative";
  if (protectedPaths(ctx.home).has(path)) return "protected";
  if (normalize(path) !== path || path.endsWith("/")) return "unnormalized";
  if (ctx.dataDir === path || ctx.dataDir.startsWith(path + "/") || path.startsWith(ctx.dataDir + "/")) {
    return "own-data";
  }
  for (const rule of ctx.rules) {
    if (rule.risk !== "danger") continue;
    for (const p of rule.paths ?? []) {
      if (globToRegExp(expandHome(p, ctx.home) + "/**").test(path)) return "danger";
    }
  }
  let st;
  try {
    st = stat(path);
  } catch {
    return "missing";
  }
  if (st.uid !== ctx.uid) return "not-owned";
  if (readOnlyParts(path, st.isDirectory?.() ?? true, writable).length) return "read-only";
  return null;
}

/**
 * 正在被程序写入的文件：移到废纸篓后程序还拿着它，空间要等程序关掉文件才释放，等于没清。
 * 返回打开它的进程（「名字 (pid)」），没有就返回空数组。只查文件，目录查起来太慢。
 */
export function openBy(path: string): string[] {
  const r = Bun.spawnSync(["/usr/sbin/lsof", "-F", "pc", "--", path], { stdout: "pipe", stderr: "ignore" });
  const out = r.stdout.toString();
  const procs: string[] = [];
  let pid = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = line.slice(1);
    else if (line.startsWith("c") && pid) procs.push(`${line.slice(1)} (${pid})`);
  }
  return [...new Set(procs)];
}

export interface TrashResult {
  path: string;
  ok: boolean;
  /** 失败原因 */
  reason?: TrashRefusal;
  /** trash 命令自己的报错，原样保留 */
  message?: string;
  /** 能修复时给出的命令（目前只有只读目录的 chmod） */
  fix?: string;
}

export async function moveToTrash(path: string): Promise<TrashResult> {
  const proc = Bun.spawn(["/usr/bin/trash", path], { stdout: "pipe", stderr: "pipe" });
  const [code, err] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  return code === 0 ? { path, ok: true } : { path, ok: false, reason: "trash-failed", message: err.trim() || `exit code ${code}` };
}

/** 在 Finder 中显示 */
export function reveal(path: string) {
  Bun.spawn(["open", "-R", path]);
}
