/**
 * 录制 README 用的演示动图：docs/en/demo.gif 和 docs/zh/demo.gif。
 * 用演示模式（虚构数据）启动服务，无头 Chrome 按脚本操作页面（画一个假鼠标），
 * 用 DevTools 的 screencast 录下每一帧，再用 ffmpeg 转成 GIF、gifsicle 压缩。
 * 用法：bun run demo-gif   需要 Google Chrome、ffmpeg 和 gifsicle（brew install ffmpeg gifsicle）
 */
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Send, withChrome } from "./lib/chrome";

const root = join(import.meta.dir, "..");
const port = 47000 + (process.pid % 1000);
const token = "demo-gif";
const base = `http://127.0.0.1:${port}`;
const W = 1280;
const H = 800;
const OUT_W = 960; // 动图宽度；README 里显示宽度大约 880
const FPS = 12;

for (const bin of ["ffmpeg", "gifsicle"]) {
  if (!Bun.which(bin)) throw new Error(`需要 ${bin}：brew install ${bin}`);
}

const server = Bun.spawn(["bun", join(root, "src/server/index.ts")], {
  env: { ...process.env, DISKBOARD_DEMO: "1", DISKBOARD_NO_OPEN: "1", DISKBOARD_PORT: String(port), DISKBOARD_TOKEN: token },
  stdout: "ignore",
  stderr: "inherit",
});

/** 假鼠标：一个箭头图形，移动有过渡，点击时出一圈波纹 */
const CURSOR = `(() => {
  if (document.getElementById("demo-cursor")) return;
  const c = document.createElement("div");
  c.id = "demo-cursor";
  c.innerHTML = '<svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 2 L2 22 L7.5 17 L11 25.5 L14.5 24 L11 15.8 L18.5 15.8 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: 2147483647, pointerEvents: "none",
    transform: "translate(${W * 0.55}px, ${H * 0.6}px)" });
  document.body.appendChild(c);
  const s = document.createElement("style");
  s.textContent = "@keyframes demo-ripple { from { transform: translate(-50%,-50%) scale(.3); opacity: .55 } to { transform: translate(-50%,-50%) scale(1); opacity: 0 } }";
  document.head.appendChild(s);
})()`;

async function js<T = unknown>(send: Send, expression: string): Promise<T> {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expression}\n  → ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value as T;
}

async function waitFor(send: Send, expression: string, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await js(send, `!!(${expression})`).catch(() => false)) return;
    await Bun.sleep(80);
  }
  throw new Error(`等不到：${expression}`);
}

let mouse = { x: W * 0.55, y: H * 0.6 };

/** 平滑移动鼠标：真实的鼠标事件（触发悬停效果）加上画出来的箭头 */
async function moveTo(send: Send, x: number, y: number, ms = 600) {
  const from = { ...mouse };
  const steps = Math.round(ms / 30);
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; // easeInOutQuad
    mouse = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: mouse.x, y: mouse.y });
    await js(send, `document.getElementById("demo-cursor").style.transform = "translate(${mouse.x - 2}px, ${mouse.y - 2}px)"`);
    await Bun.sleep(30);
  }
}

/** 把鼠标移到元素上，停一下再点 */
async function clickOn(send: Send, selector: string, { scroll = false, pause = 300 } = {}) {
  const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.offsetParent)`;
  await waitFor(send, find);
  if (scroll) {
    await js(send, `${find}.scrollIntoView({ block: "center", behavior: "smooth" })`);
    await Bun.sleep(700);
  }
  const [x, y] = await js<[number, number]>(send, `(() => { const r = ${find}.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 60), r.top + Math.min(r.height / 2, 40)]; })()`);
  await moveTo(send, x, y);
  await Bun.sleep(pause);
  await js(
    send,
    `(() => {
      const r = document.createElement("div");
      Object.assign(r.style, { position: "fixed", left: "${x}px", top: "${y}px", width: "44px", height: "44px", borderRadius: "50%",
        background: "rgba(124,58,237,.35)", zIndex: 2147483646, pointerEvents: "none", animation: "demo-ripple 450ms ease-out forwards" });
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 500);
    })()`,
  );
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}

type Frame = { file: string; t: number };

async function record(lang: "en" | "zh", work: string): Promise<string> {
  const frames: Frame[] = [];
  const writes: Promise<number>[] = [];
  let endAt = 0;
  await withChrome(async (send, on) => {
    await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    await send("Page.navigate", { url: `${base}/?token=${token}` });
    await waitFor(send, `document.querySelector(".nav")`);
    await js(send, `localStorage.setItem("diskboard-lang", "${lang}")`);
    await send("Page.navigate", { url: "about:blank" }); // 只改 # 不会重新加载，语言不生效
    await send("Page.navigate", { url: `${base}/#/Users/demo` });
    await waitFor(send, `document.documentElement.lang.startsWith("${lang}") && document.querySelectorAll(".dirtable tbody tr").length > 5`);
    await Bun.sleep(1500); // 等入场动画结束
    await js(send, CURSOR);
    mouse = { x: W * 0.55, y: H * 0.6 };

    // 开始录制：每一帧带时间戳，页面不变时不发帧
    let n = 0;
    on("Page.screencastFrame", (p) => {
      const file = join(work, `${lang}-${String(n++).padStart(5, "0")}.jpg`);
      writes.push(Bun.write(file, Buffer.from(p.data, "base64")));
      frames.push({ file, t: p.metadata.timestamp });
      send("Page.screencastFrameAck", { sessionId: p.sessionId });
    });
    await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H });
    await Bun.sleep(1800);

    // 1. 磁盘：一层层往下看
    await clickOn(send, ".bands .cell.d1");
    await Bun.sleep(1400);
    await clickOn(send, ".bands .cell.d1");
    await Bun.sleep(1200);
    await moveTo(send, W * 0.5, H * 0.72, 700); // 移开，让悬停提示消失
    await Bun.sleep(1000);

    // 2. 清理：只看「放心清」，勾选几组
    await clickOn(send, ".nav button:nth-child(2)");
    await Bun.sleep(1600);
    await clickOn(send, ".filters .chip:nth-child(2)");
    await Bun.sleep(1000);
    for (let i = 0; i < 3; i++) {
      await clickOn(send, `.rule-head input:not(:disabled):not(:checked)`, { scroll: i > 0 });
      await Bun.sleep(700);
    }
    await Bun.sleep(600);
    await clickOn(send, ".clean-side button.primary");
    await Bun.sleep(2600);
    await clickOn(send, ".modal-actions button.ghost");
    await Bun.sleep(700);

    // 3. 历史：两次扫描的对比
    await clickOn(send, ".nav button:nth-child(3)");
    await Bun.sleep(2800);

    await send("Page.stopScreencast");
    endAt = Date.now() / 1000;
    await Bun.sleep(300);
  });
  await Promise.all(writes);

  // 按时间戳排成定长帧率：ffmpeg concat 每帧给出停留时间
  const list = frames
    .map((f, i) => `file '${f.file}'\nduration ${Math.max(0.01, (frames[i + 1]?.t ?? f.t + 1.2) - f.t).toFixed(3)}`)
    .join("\n");
  const concat = join(work, `${lang}.txt`);
  await Bun.write(concat, `${list}\nfile '${frames.at(-1)!.file}'\n`);
  const raw = join(work, `${lang}.gif`);
  const ff = Bun.spawnSync(
    [
      "ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat,
      "-vf", `fps=${FPS},scale=${OUT_W}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
      "-loop", "0", raw,
    ],
    { stderr: "inherit" },
  );
  if (ff.exitCode !== 0) throw new Error("ffmpeg 失败");
  const out = join(root, "docs", lang, "demo.gif");
  mkdirSync(join(root, "docs", lang), { recursive: true });
  Bun.spawnSync(["gifsicle", "-O3", "--lossy=40", raw, "-o", out]);
  console.log(`已保存 docs/${lang}/demo.gif（${frames.length} 帧，${(statSync(out).size / 1e6).toFixed(1)} MB，${(endAt - frames[0]!.t).toFixed(1)} 秒）`);
  return out;
}

const work = mkdtempSync(join(tmpdir(), "diskboard-gif-"));
try {
  for (let i = 0; ; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error("演示服务没有启动");
    await Bun.sleep(250);
  }
  const langs = (process.argv[2] ? [process.argv[2]] : ["en", "zh"]) as ("en" | "zh")[];
  for (const lang of langs) await record(lang, work);
} finally {
  await fetch(`${base}/api/shutdown`, { method: "POST", headers: { "x-diskboard-token": token } }).catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
