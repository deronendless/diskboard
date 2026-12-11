/**
 * 清理动作：只做「移到废纸篓」（/usr/bin/trash，保留「放回原处」），不做永久删除。
 * 每个路径执行前都要过 checkTrashTarget。
 */
import { lstatSync } from "node:fs";
import { normalize } from "node:path";
import { expandHome, globToRegExp, type Rule } from "./rules";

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

/** 返回拒绝原因；可以移到废纸篓时返回 null */
export function checkTrashTarget(path: string, ctx: TrashContext, stat = lstatSync): string | null {
  if (!path.startsWith("/")) return "必须是绝对路径";
  if (protectedPaths(ctx.home).has(path)) return "受保护的目录，不能整体移走";
  if (normalize(path) !== path || path.endsWith("/")) return "路径不规范";
  if (ctx.dataDir === path || ctx.dataDir.startsWith(path + "/") || path.startsWith(ctx.dataDir + "/")) {
    return "diskboard 自己的数据目录";
  }
  for (const rule of ctx.rules) {
    if (rule.risk !== "danger") continue;
    for (const p of rule.paths ?? []) {
      if (globToRegExp(expandHome(p, ctx.home) + "/**").test(path)) return `属于「${rule.name}」，规则标记为危险，只展示不清理`;
    }
  }
  let st;
  try {
    st = stat(path);
  } catch {
    return "路径不存在";
  }
  if (st.uid !== ctx.uid) return "不属于当前用户，请在 Finder 中手动处理（需要管理员密码）";
  return null;
}

export interface TrashResult {
  path: string;
  ok: boolean;
  message?: string;
}

export async function moveToTrash(path: string): Promise<TrashResult> {
  const proc = Bun.spawn(["/usr/bin/trash", path], { stdout: "pipe", stderr: "pipe" });
  const [code, err] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  return code === 0 ? { path, ok: true } : { path, ok: false, message: err.trim() || `trash 退出码 ${code}` };
}

/** 在 Finder 中显示 */
export function reveal(path: string) {
  Bun.spawn(["open", "-R", path]);
}
