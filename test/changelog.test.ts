import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { changelogSection } from "../scripts/changelog";
import pkg from "../package.json";

const SAMPLE = `# Changelog

## [Unreleased]

## [1.1.0] - 2026-12-14

### Added

- English UI.

## [1.0.0] - 2026-12-01

First release.

[1.1.0]: https://example.com
`;

describe("changelogSection", () => {
  test("取出某个版本的那一段", () => {
    expect(changelogSection(SAMPLE, "1.1.0")).toBe("### Added\n\n- English UI.");
    expect(changelogSection(SAMPLE, "1.0.0")).toBe("First release.");
  });

  test("没有或为空时返回 null", () => {
    expect(changelogSection(SAMPLE, "2.0.0")).toBeNull();
    expect(changelogSection(SAMPLE, "Unreleased")).toBeNull();
  });

  test("当前版本在 CHANGELOG.md 里有记录", () => {
    expect(changelogSection(readFileSync(join(import.meta.dir, "..", "CHANGELOG.md"), "utf8"), pkg.version)).not.toBeNull();
  });
});
