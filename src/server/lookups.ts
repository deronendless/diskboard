/**
 * 规则里 resolve 用的查询：给每一项找到命令要用的 ID 和更好认的名字。
 * - simRuntime：模拟器运行时的目录 → `xcrun simctl runtime delete` 要的 ID，名字是「iOS 27.0」
 * - pnpmStore：pnpm 存储的版本目录（v3、v10、v11）→ 对应的 pnpm 大版本
 * - nvmVersion：nvm 装的 Node 版本 → 版本号；默认版本 nvm 不让卸载，查不到（没有命令）
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Lookup = (kind: string, path: string) => { id: string; label?: string } | null;

interface SimRuntime {
  id: string;
  label: string;
  paths: string[];
}

let runtimes: { at: number; list: SimRuntime[] } | null = null;

/** 读 `xcrun simctl runtime list -j`，一分钟内复用 */
function simRuntimes(): SimRuntime[] {
  if (runtimes && Date.now() - runtimes.at < 60_000) return runtimes.list;
  const list: SimRuntime[] = [];
  try {
    const r = spawnSync("/usr/bin/xcrun", ["simctl", "runtime", "list", "-j"], { encoding: "utf8", timeout: 20_000 });
    const data = JSON.parse(r.stdout || "{}") as Record<string, any>;
    for (const [id, v] of Object.entries(data)) {
      if (v.deletable === false) continue;
      const platform = String(v.runtimeIdentifier ?? "").match(/(iOS|watchOS|tvOS|xrOS|visionOS)/)?.[1] ?? "";
      list.push({
        id,
        label: [platform, v.version].filter(Boolean).join(" ") || id,
        paths: [v.path, v.parentMountPath].filter((p): p is string => typeof p === "string"),
      });
    }
  } catch {
    // 没装 Xcode 或命令失败：查不到，这些项就不给命令
  }
  runtimes = { at: Date.now(), list };
  return list;
}

const under = (p: string, dir: string) => p === dir || p.startsWith(dir + "/");

/** pnpm 存储目录名到 pnpm 大版本：v3 是 pnpm 7–9 用的，用 pnpm 9 清；v10、v11 对应同名版本 */
export function pnpmMajor(path: string): string | null {
  const v = path.match(/\/v(\d+)$/)?.[1];
  if (!v) return null;
  return v === "3" ? "9" : Number(v) >= 10 ? v : null;
}

/** nvm 的默认版本（~/.nvm/alias/default 可以写 22、v22.1.0、lts/* 等），判断某个已装版本是不是它 */
export function isNvmDefault(version: string, alias: string | null): boolean {
  const a = alias?.trim().replace(/^v/, "");
  if (!a) return false;
  const v = version.replace(/^v/, "");
  return v === a || v.startsWith(a + ".");
}

const readAlias = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

export const systemLookup: Lookup = (kind, path) => {
  if (kind === "nvmVersion") {
    const version = path.slice(path.lastIndexOf("/") + 1);
    const nvmDir = path.replace(/\/versions\/node\/[^/]+$/, "") || join(homedir(), ".nvm");
    return isNvmDefault(version, readAlias(join(nvmDir, "alias/default"))) ? null : { id: version };
  }
  if (kind === "pnpmStore") {
    const major = pnpmMajor(path);
    return major ? { id: major, label: `pnpm ${major === "9" ? "7–9" : major}` } : null;
  }
  if (kind === "simRuntime") {
    const r = simRuntimes().find((x) => x.paths.some((p) => under(p, path)));
    return r ? { id: r.id, label: r.label } : null;
  }
  return null;
};
