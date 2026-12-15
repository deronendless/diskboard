/**
 * 重新生成 README 用的截图：docs/en/*.png 和 docs/zh/*.png。
 * 用演示模式（虚构数据）启动服务，再用无头 Chrome 以 1440×900、2 倍像素截图，最后缩到 1800px 宽。
 * 用法：bun run screenshots
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withChrome } from "./lib/chrome";

const root = join(import.meta.dir, "..");
const port = 45000 + (process.pid % 1000);
const token = "screenshots";
const base = `http://127.0.0.1:${port}`;

const PAGES: Array<[name: string, hash: string]> = [
  ["disk", "#/Users/demo"],
  ["clean", "#clean"],
  ["history", "#history"],
];
const LANGS = ["en", "zh"] as const;

const server = Bun.spawn(["bun", join(root, "src/server/index.ts")], {
  env: { ...process.env, DISKBOARD_DEMO: "1", DISKBOARD_NO_OPEN: "1", DISKBOARD_PORT: String(port), DISKBOARD_TOKEN: token },
  stdout: "ignore",
  stderr: "inherit",
});

try {
  for (let i = 0; ; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error("演示服务没有启动");
    await Bun.sleep(250);
  }

  await withChrome(async (send) => {
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    // 先带 token 打开一次，页面会把 token 存进 sessionStorage
    await send("Page.navigate", { url: `${base}/?token=${token}` });
    await Bun.sleep(1500);
    for (const lang of LANGS) {
      await send("Runtime.evaluate", { expression: `localStorage.setItem("diskboard-lang", "${lang}")` });
      mkdirSync(join(root, "docs", lang), { recursive: true });
      for (const [name, hash] of PAGES) {
        await send("Page.navigate", { url: "about:blank" });
        await Bun.sleep(200);
        await send("Page.navigate", { url: `${base}/${hash}` });
        await Bun.sleep(3500); // 等数据加载和动画结束
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        const file = join(root, "docs", lang, `${name}.png`);
        await Bun.write(file, Buffer.from(data, "base64"));
        Bun.spawnSync(["sips", "-Z", "1800", file], { stdout: "ignore" });
        console.log(`已保存 docs/${lang}/${name}.png`);
      }
    }
  });
} finally {
  await fetch(`${base}/api/shutdown`, { method: "POST", headers: { "x-diskboard-token": token } }).catch(() => {});
  server.kill();
}
