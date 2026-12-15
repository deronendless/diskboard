/**
 * 由 assets/icon.svg 和 assets/icon-small.svg 生成 assets/AppIcon.icns。
 * 用本机 Google Chrome（无头模式）渲染 SVG，再用 iconutil 打包。只在改了图标后手动运行：bun scripts/icon.ts
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9300 + (process.pid % 500);

const work = mkdtempSync(join(tmpdir(), "diskboard-icon-"));
const iconset = join(work, "AppIcon.iconset");
const svg = (name: string) => "data:image/svg+xml;base64," + readFileSync(join(root, "assets", name)).toString("base64");
const big = svg("icon.svg");
const small = svg("icon-small.svg");

const chrome = Bun.spawn([CHROME, "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(work, "profile")}`, "about:blank"], {
  stderr: "ignore",
});
try {
  let page: any;
  for (let i = 0; i < 40 && !page; i++) {
    await Bun.sleep(250);
    page = await fetch(`http://127.0.0.1:${PORT}/json`)
      .then((r) => r.json())
      .then((ts: any[]) => ts.find((t) => t.type === "page"))
      .catch(() => undefined);
  }
  if (!page) throw new Error("Chrome 没有启动，可以用 CHROME 环境变量指定路径");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const waiting = new Map<number, (v: any) => void>();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    waiting.get(m.id)?.(m.result);
  };
  const send = (method: string, params: object = {}) =>
    new Promise<any>((r) => {
      waiting.set(++seq, r);
      ws.send(JSON.stringify({ id: seq, method, params }));
    });

  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  // iconset 规定的文件名和像素尺寸；32px 及以下用简化版
  const sizes = [16, 32, 128, 256, 512];
  for (const s of sizes) {
    for (const scale of [1, 2]) {
      const px = s * scale;
      const name = `icon_${s}x${s}${scale === 2 ? "@2x" : ""}.png`;
      const html = `<html><body style="margin:0;background:transparent"><img src="${px <= 32 ? small : big}" width="${px}" height="${px}" style="display:block"></body></html>`;
      await send("Emulation.setDeviceMetricsOverride", { width: px, height: px, deviceScaleFactor: 1, mobile: false });
      await send("Page.navigate", { url: "data:text/html;base64," + Buffer.from(html).toString("base64") });
      await Bun.sleep(300);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      await Bun.write(join(iconset, name), Buffer.from(data, "base64"));
    }
  }
  ws.close();
  const out = join(root, "assets", "AppIcon.icns");
  const r = Bun.spawnSync(["iconutil", "-c", "icns", iconset, "-o", out]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  console.log(`已生成 ${out}`);
} finally {
  chrome.kill();
  rmSync(work, { recursive: true, force: true });
}
