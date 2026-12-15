/**
 * 生成 GitHub Release 说明：CHANGELOG.md 里这个版本的更新内容，加上下载和首次打开的说明。
 * 用法：bun scripts/release-notes.ts 1.1.0 > notes.md   CHANGELOG 里没有这个版本时退出码为 1
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { changelogSection } from "./changelog";

const REPO = "https://github.com/deronendless/diskboard";

export function releaseNotes(version: string, changes: string): string {
  return `## What's new

${changes}

## Download

- Apple Silicon: \`Diskboard-${version}-macos-arm64.zip\`
- Intel: \`Diskboard-${version}-macos-x64.zip\`

The app is ad-hoc signed and not notarized. On first launch, allow it in **System Settings → Privacy & Security → Open Anyway**, or run \`xattr -dr com.apple.quarantine /Applications/Diskboard.app\`. Then add it to **Full Disk Access**. See the [README](${REPO}#install).

App 未经公证：首次打开请在「系统设置 → 隐私与安全性」里点「仍要打开」，再加入「完全磁盘访问权限」。详见 [中文说明](${REPO}/blob/main/README.zh-CN.md#安装)。
`;
}

if (import.meta.main) {
  const version = process.argv[2]?.replace(/^v/, "");
  if (!version) throw new Error("用法：bun scripts/release-notes.ts <版本号>");
  const changes = changelogSection(readFileSync(join(import.meta.dir, "..", "CHANGELOG.md"), "utf8"), version);
  if (!changes) {
    console.error(`CHANGELOG.md 里没有 ${version} 的更新记录`);
    process.exit(1);
  }
  process.stdout.write(releaseNotes(version, changes));
}
