/**
 * 由 assets/icon.svg 和 assets/icon-small.svg 生成 assets/AppIcon.icns。
 * 用无头 Chrome 渲染 SVG，再用 iconutil 打包。只在改了图标后手动运行：bun run icon
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withChrome } from "./lib/chrome";

const root = join(import.meta.dir, "..");
const work = mkdtempSync(join(tmpdir(), "diskboard-icon-"));
const iconset = join(work, "AppIcon.iconset");
const svg = (name: string) => "data:image/svg+xml;base64," + readFileSync(join(root, "assets", name)).toString("base64");
const big = svg("icon.svg");
const small = svg("icon-small.svg");

try {
  await withChrome(async (send) => {
    await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    // iconset 规定的文件名和像素尺寸；32px 及以下用简化版
    for (const s of [16, 32, 128, 256, 512]) {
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
  });
  const out = join(root, "assets", "AppIcon.icns");
  const r = Bun.spawnSync(["iconutil", "-c", "icns", iconset, "-o", out]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  console.log(`已生成 ${out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
