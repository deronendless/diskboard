/**
 * 打包：
 *   dist/diskboard                         单个可执行文件（命令行启动）
 *   dist/Diskboard.app                     macOS 应用（双击启动，不显示 Dock 图标，在网页上退出）
 *   dist/Diskboard-<版本>-macos-<架构>.zip  用于分发的压缩包
 *
 * 用法：bun run build [--arch=arm64|x64]（默认本机架构，可以在 Apple 芯片上交叉编译 Intel 版）
 * 签名用 ad-hoc（codesign -s -），没有公证，别人首次打开要在「隐私与安全性」里点「仍要打开」。
 */
import { $ } from "bun";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { arch } from "node:os";
import { join } from "node:path";
import pkg from "../package.json";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
const version = pkg.version;
const archArg = process.argv.find((a) => a.startsWith("--arch="))?.slice("--arch=".length);
if (archArg && archArg !== "arm64" && archArg !== "x64") throw new Error(`不支持的架构：${archArg}，只能是 arm64 或 x64`);
const cpu = archArg ?? (arch() === "arm64" ? "arm64" : "x64");
const target = cpu === "arm64" ? "bun-darwin-arm64" : "bun-darwin-x64";

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// 1. 单文件可执行程序（前端资源和内置规则一起打进去）
const bin = join(dist, "diskboard");
console.log(`编译 ${target} …`);
await $`bun build --compile --minify --target=${target} ${join(root, "src/server/index.ts")} --outfile ${bin}`.cwd(root);

// 2. .app 包
const app = join(dist, "Diskboard.app");
const contents = join(app, "Contents");
mkdirSync(join(contents, "MacOS"), { recursive: true });
mkdirSync(join(contents, "Resources"), { recursive: true });
cpSync(bin, join(contents, "MacOS", "diskboard"));
if (existsSync(join(root, "assets/AppIcon.icns"))) cpSync(join(root, "assets/AppIcon.icns"), join(contents, "Resources", "AppIcon.icns"));

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Diskboard</string>
  <key>CFBundleDisplayName</key><string>Diskboard</string>
  <key>CFBundleIdentifier</key><string>io.github.deronendless.diskboard</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleExecutable</key><string>diskboard</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;
writeFileSync(join(contents, "Info.plist"), plist);

// 3. ad-hoc 签名（Apple Silicon 上未签名的程序不能运行）
await $`codesign --force --sign - ${join(contents, "MacOS", "diskboard")}`;
await $`codesign --force --sign - ${app}`;
await $`codesign --verify --strict ${app}`;

// 4. 压缩包
const zip = join(dist, `Diskboard-${version}-macos-${cpu}.zip`);
await $`ditto -c -k --keepParent ${app} ${zip}`;

const size = async (p: string) => (await $`du -sh ${p}`.text()).split("\t")[0];
console.log(`完成：
  ${bin}  ${await size(bin)}
  ${app}  ${await size(app)}
  ${zip}  ${await size(zip)}`);
