/**
 * 单实例和运行环境：
 * - 数据目录里的 server.json 记录正在运行的实例（pid、端口、token，权限 0600）
 * - 再次启动时如果发现实例还活着，就直接打开它的网址然后退出
 * - 从 .app 里启动时没有终端，输出写进数据目录的 diskboard.log
 */
import { appendFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";

export interface InstanceInfo {
  pid: number;
  port: number;
  token: string;
}

const instanceFile = (dataDir: string) => join(dataDir, "server.json");

export const urlOf = (i: { port: number; token: string }) => `http://127.0.0.1:${i.port}/?token=${i.token}`;

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function findRunning(dataDir: string): Promise<InstanceInfo | null> {
  const f = instanceFile(dataDir);
  if (!existsSync(f)) return null;
  try {
    const info = JSON.parse(readFileSync(f, "utf8")) as InstanceInfo;
    if (info.pid === process.pid || !alive(info.pid)) return null;
    const res = await fetch(`http://127.0.0.1:${info.port}/api/state`, {
      headers: { "x-diskboard-token": info.token },
      signal: AbortSignal.timeout(1500),
    });
    return res.ok ? info : null;
  } catch {
    return null;
  }
}

export function writeInstance(dataDir: string, info: InstanceInfo) {
  writeFileSync(instanceFile(dataDir), JSON.stringify(info), { mode: 0o600 });
}

export function clearInstance(dataDir: string) {
  const f = instanceFile(dataDir);
  try {
    const info = JSON.parse(readFileSync(f, "utf8")) as InstanceInfo;
    if (info.pid === process.pid) rmSync(f);
  } catch {}
}

/** 是否从 .app 包里启动 */
export const inAppBundle = () => process.execPath.includes(".app/Contents/MacOS/");

/** 把 console 输出追加到日志文件；超过 5MB 时清空重写 */
export function logToFile(path: string) {
  try {
    if (existsSync(path) && statSync(path).size > 5 * 1024 * 1024) rmSync(path);
  } catch {}
  const write = (level: string, args: unknown[]) => {
    try {
      appendFileSync(path, `${new Date().toISOString()} ${level} ${format(...args)}\n`);
    } catch {}
  };
  console.log = (...a: unknown[]) => write("INFO", a);
  console.error = (...a: unknown[]) => write("ERROR", a);
  console.warn = (...a: unknown[]) => write("WARN", a);
}
