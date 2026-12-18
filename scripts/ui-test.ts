/**
 * 界面冒烟测试：用演示模式（虚构数据）启动服务，无头 Chrome 中英文各走一遍磁盘、清理、历史三个页面，
 * 点几个主要操作，并确认页面上没有 JS 报错、英文界面里没有漏翻的中文。
 * 用法：bun run test:ui   需要本机装有 Google Chrome；失败时退出码为 1
 */
import { join } from "node:path";
import { type Send, withChrome } from "./lib/chrome";

const root = join(import.meta.dir, "..");
const port = 46000 + (process.pid % 1000);
const token = "ui-test";
const base = `http://127.0.0.1:${port}`;

const server = Bun.spawn(["bun", join(root, "src/server/index.ts")], {
  env: { ...process.env, DISKBOARD_DEMO: "1", DISKBOARD_NO_OPEN: "1", DISKBOARD_PORT: String(port), DISKBOARD_TOKEN: token },
  stdout: "ignore",
  stderr: "inherit",
});

const failures: string[] = [];
let passed = 0;

/** 在页面里执行表达式，返回结果（支持 Promise） */
async function js<T = unknown>(send: Send, expression: string): Promise<T> {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expression}\n  → ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value as T;
}

/** 等表达式为真，最多等 timeout 毫秒 */
async function waitFor(send: Send, expression: string, what: string, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await js(send, `!!(${expression})`).catch(() => false)) return;
    await Bun.sleep(100);
  }
  throw new Error(`等了 ${timeout / 1000} 秒还没有：${what}`);
}

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(`${name}：${(e as Error).message}`);
    console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
  }
}

/** 点击第一个匹配选择器的元素 */
const click = (send: Send, selector: string) =>
  js(send, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error("找不到 ${selector.replaceAll('"', "'")}"); el.click(); })()`);

async function open(send: Send, hash: string) {
  await send("Page.navigate", { url: "about:blank" });
  await send("Page.navigate", { url: `${base}/${hash}` });
  await waitFor(send, `document.querySelector(".nav")`, "侧栏导航");
}

try {
  for (let i = 0; ; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error("演示服务没有启动");
    await Bun.sleep(250);
  }

  await withChrome(async (send, on) => {
    const errors: string[] = [];
    on("Runtime.exceptionThrown", (p) => errors.push(p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text));
    on("Runtime.consoleAPICalled", (p) => {
      if (p.type === "error") errors.push(p.args.map((a: any) => a.value ?? a.description).join(" "));
    });
    on("Log.entryAdded", (p) => {
      // 演示模式拒绝运行命令的 403 是预期的
      if (p.entry.level === "error" && !(p.entry.text.includes("403") && String(p.entry.url).endsWith("/api/run")))
        errors.push(`${p.entry.text} ${p.entry.url ?? ""}`);
    });
    await send("Runtime.enable");
    await send("Log.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    // 先带 token 打开一次，页面会把 token 存进 sessionStorage
    await send("Page.navigate", { url: `${base}/?token=${token}` });
    await waitFor(send, `document.querySelector(".nav")`, "侧栏导航");

    for (const lang of ["en", "zh"] as const) {
      console.log(`\n${lang}`);
      await js(send, `localStorage.setItem("diskboard-lang", "${lang}")`);

      await check("磁盘页：目录表、层带和面包屑", async () => {
        await open(send, "#/Users/demo");
        await waitFor(send, `document.documentElement.lang.startsWith("${lang}")`, `html lang=${lang}`);
        await waitFor(send, `document.querySelectorAll(".dirtable tbody tr").length >= 10`, "至少 10 行目录");
        await waitFor(send, `document.querySelectorAll(".breadcrumb button, .breadcrumb a").length >= 2`, "面包屑");
      });

      await check("磁盘页：点目录进入下一层", async () => {
        const name = await js<string>(send, `document.querySelector(".dirtable tr.clickable .name").textContent`);
        await click(send, ".dirtable tr.clickable .name");
        await waitFor(send, `decodeURIComponent(location.hash).endsWith(${JSON.stringify("/" + name)})`, `地址变成 …/${name}`);
        await waitFor(send, `document.querySelector(".breadcrumb").textContent.includes(${JSON.stringify(name)})`, "面包屑出现新目录");
      });

      await check("磁盘页：没算进来的空间里有 Time Machine 命令", async () => {
        await open(send, "#/Users/demo");
        await waitFor(send, `document.querySelector(".uncounted summary")`, "「没算进来」");
        await click(send, ".uncounted summary");
        await waitFor(send, `document.querySelector(".uncounted .command code")?.textContent === "tmutil deletelocalsnapshots /"`, "tmutil 命令");
      });

      await check("清理页：规则列表、勾选和风险筛选", async () => {
        await open(send, "#clean");
        await waitFor(send, `document.querySelectorAll(".rule-group").length >= 20`, "至少 20 组规则");
        const before = await js<string>(send, `document.querySelector(".clean-side .p-l").textContent`);
        await click(send, ".rule-group.open .check input:not(:disabled)");
        await waitFor(send, `document.querySelector(".clean-side .p-l").textContent !== ${JSON.stringify(before)}`, "已选数量变化");
        await waitFor(send, `!document.querySelector(".clean-side button.primary").disabled`, "移到废纸篓按钮可用");
        const all = await js<number>(send, `document.querySelectorAll(".rule-group").length`);
        await click(send, ".filters .chip:nth-child(2)");
        await waitFor(send, `(n => n > 0 && n < ${all})(document.querySelectorAll(".rule-group").length)`, "筛选后规则变少");
      });

      await check("清理页：命令要先确认才运行，演示模式下拒绝并说明", async () => {
        await open(send, "#clean");
        await waitFor(send, `document.querySelector(".rule-group.open .command button")`, "命令的运行按钮");
        await click(send, ".rule-group.open .command button");
        await waitFor(send, `document.querySelector(".command-confirm")`, "确认框");
        await click(send, ".command-confirm button.primary");
        await waitFor(send, `document.querySelector(".command-note.error")?.textContent.length > 0`, "演示模式的拒绝说明");
        if (await js<boolean>(send, `!!document.querySelector(".command-confirm")`)) throw new Error("确认框没有关掉");
      });

      await check("历史页：两次扫描和对比", async () => {
        await open(send, "#history");
        await waitFor(send, `document.querySelectorAll(".history-table tbody tr").length === 2`, "两次扫描记录");
        await waitFor(send, `document.querySelectorAll(".history table").length >= 2`, "对比结果");
      });

      if (lang === "en") {
        await check("英文界面没有漏翻的中文", async () => {
          for (const hash of ["#/Users/demo", "#clean", "#history"]) {
            await open(send, hash);
            await Bun.sleep(1200);
            // 侧栏底部的语言切换按钮本来就写着「中文」
            const cjk = await js<string[]>(
              send,
              `[...document.querySelectorAll("body *:not(script):not(style)")]
                .filter(el => !el.closest(".rail-foot") && [...el.childNodes].some(n => n.nodeType === 3 && /[\\u4e00-\\u9fff]/.test(n.textContent)))
                .map(el => el.textContent.trim().slice(0, 60))`,
            );
            if (cjk.length) throw new Error(`${hash} 里有中文：${cjk.slice(0, 3).join(" | ")}`);
          }
        });
      }
    }

    console.log("\n通用");
    await check("标记目录后侧栏出现数量，取消后消失", async () => {
      await open(send, "#/Users/demo");
      await waitFor(send, `document.querySelector(".dirtable .mark-col .icon-btn")`, "标记按钮");
      await click(send, ".dirtable .mark-col .icon-btn");
      await waitFor(send, `document.querySelector(".nav .count")?.textContent === "1"`, "侧栏数量 1");
      // 目录行的标记状态要等重新取数后才更新，慢机器上会比侧栏晚一点
      await waitFor(send, `document.querySelector(".dirtable .mark-col .icon-btn.on")`, "目录行显示已标记");
      await click(send, ".dirtable .mark-col .icon-btn.on");
      await waitFor(send, `!document.querySelector(".nav .count")`, "侧栏数量消失");
    });

    await check("侧栏切换语言", async () => {
      const now = await js<string>(send, `document.documentElement.lang`);
      await click(send, ".rail-foot .quit:last-child");
      await waitFor(send, `document.documentElement.lang && document.documentElement.lang !== "${now}" && document.querySelector(".nav")`, "语言切换后重新加载");
    });

    await check("整个过程没有 JS 报错", async () => {
      if (errors.length) throw new Error(errors.slice(0, 5).join("\n    "));
    });
  });
} catch (e) {
  failures.push((e as Error).message);
} finally {
  await fetch(`${base}/api/shutdown`, { method: "POST", headers: { "x-diskboard-token": token } }).catch(() => {});
  server.kill();
}

console.log(`\n${passed} 项通过，${failures.length} 项失败`);
if (failures.length) process.exit(1);
