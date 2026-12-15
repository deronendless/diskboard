/**
 * 无头 Chrome 加 DevTools 协议的最小封装，给截图和图标脚本用。
 * 需要本机装有 Google Chrome；其他位置用 CHROME 环境变量指定。
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Send = (method: string, params?: object) => Promise<any>;

export async function withChrome<T>(fn: (send: Send) => Promise<T>): Promise<T> {
  const bin = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (!existsSync(bin)) throw new Error(`找不到 Chrome：${bin}，可以用 CHROME 环境变量指定`);
  const work = mkdtempSync(join(tmpdir(), "diskboard-chrome-"));
  const port = 9300 + (process.pid % 500);
  const chrome = Bun.spawn([bin, "--headless=new", "--hide-scrollbars", `--remote-debugging-port=${port}`, `--user-data-dir=${work}`, "about:blank"], {
    stderr: "ignore",
  });
  let ws: WebSocket | undefined;
  try {
    let page: any;
    for (let i = 0; i < 40 && !page; i++) {
      await Bun.sleep(250);
      page = await fetch(`http://127.0.0.1:${port}/json`)
        .then((r) => r.json())
        .then((ts: any[]) => ts.find((t) => t.type === "page"))
        .catch(() => undefined);
    }
    if (!page) throw new Error("Chrome 没有启动");
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    ws = socket;
    await new Promise((r) => (socket.onopen = r));
    let seq = 0;
    const waiting = new Map<number, (v: any) => void>();
    socket.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      waiting.get(m.id)?.(m.result);
      waiting.delete(m.id);
    };
    const send: Send = (method, params = {}) =>
      new Promise((r) => {
        waiting.set(++seq, r);
        socket.send(JSON.stringify({ id: seq, method, params }));
      });
    return await fn(send);
  } finally {
    ws?.close();
    chrome.kill();
    await chrome.exited;
    rmSync(work, { recursive: true, force: true });
  }
}
