/**
 * 从 CHANGELOG.md 取出某个版本的那一段，发版时当作 Release 说明。
 * 用法：bun scripts/changelog.ts 1.1.0   找不到这个版本时退出码为 1
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** 返回 ## [version] 标题下面、下一个 ## 标题之前的内容（去掉首尾空行）；没有这一段时返回 null */
export function changelogSection(text: string, version: string): string | null {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^## |^\[[^\]]+\]: /.test(l));
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join("\n").trim();
  return body || null;
}

if (import.meta.main) {
  const version = process.argv[2]?.replace(/^v/, "");
  if (!version) throw new Error("用法：bun scripts/changelog.ts <版本号>");
  const body = changelogSection(readFileSync(join(import.meta.dir, "..", "CHANGELOG.md"), "utf8"), version);
  if (!body) {
    console.error(`CHANGELOG.md 里没有 ${version} 的更新记录`);
    process.exit(1);
  }
  console.log(body);
}
