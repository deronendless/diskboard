/** 卷信息：容量、已用、可用，以及 APFS 本地快照数 */
import { existsSync } from "node:fs";

export interface VolumeInfo {
  /** APFS 容器总容量 */
  total: number;
  /** 本卷已用 */
  used: number;
  /** 容器剩余可用 */
  free: number;
  localSnapshots: number;
}

/** macOS 的数据卷；不存在时（非 APFS 布局）退回 / */
export function defaultScanRoot(): { scanRoot: string; displayRoot: string } {
  // 测试或只想扫某个目录时，用环境变量指定扫描根
  const custom = process.env.DISKBOARD_SCAN_ROOT;
  if (custom) return { scanRoot: custom, displayRoot: custom };
  const data = "/System/Volumes/Data";
  return existsSync(data) ? { scanRoot: data, displayRoot: "/" } : { scanRoot: "/", displayRoot: "/" };
}

export function volumeInfo(path: string): VolumeInfo {
  // df -k: Filesystem 1024-blocks Used Available Capacity ... Mounted on
  const out = Bun.spawnSync(["df", "-k", path]).stdout.toString().trim().split("\n");
  const cols = (out[1] ?? "").split(/\s+/);
  const kb = (s: string | undefined) => Number(s ?? 0) * 1024;
  return {
    total: kb(cols[1]),
    used: kb(cols[2]),
    free: kb(cols[3]),
    localSnapshots: countLocalSnapshots(),
  };
}

function countLocalSnapshots(): number {
  const res = Bun.spawnSync(["tmutil", "listlocalsnapshots", "/"]);
  if (res.exitCode !== 0) return 0;
  return res.stdout
    .toString()
    .split("\n")
    .filter((l) => l.includes("com.apple")).length;
}
