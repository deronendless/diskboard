# Contributing / 贡献指南

Thanks for helping! Issues and pull requests are welcome in English or Chinese.
欢迎提 Issue 和 PR，中文或英文都可以。

## Cleanup rules / 清理规则

The easiest way to contribute is a new rule in [`src/server/default-rules.yaml`](src/server/default-rules.yaml).
最容易上手的贡献是在 [`src/server/default-rules.yaml`](src/server/default-rules.yaml) 里补充规则。

A good rule / 好的规则：

- points at something that can be rebuilt or re-downloaded, and its `description` says what is lost if it is removed / 指向可以重新生成或重新下载的内容，`description` 里写清删了会怎样
- picks an honest `risk`: `safe` only when nothing of value is lost / `risk` 实事求是：只有删了不丢任何有价值的东西才标 `safe`
- prefers `cleanup: command` when the tool has its own cleanup command (`docker`, `xcrun simctl`, `brew` …) / 工具自带清理命令的，优先用 `cleanup: command`
- has an `en` block with the English `name`, `description` and `hint` / 带上 `en`，写英文的 `name`、`description` 和 `hint`
- comes with a test case in [`test/rules.test.ts`](test/rules.test.ts) / 在 [`test/rules.test.ts`](test/rules.test.ts) 里加一个测试

If you're unsure, open a "Rule suggestion" issue first.
拿不准的话，先开一个「规则建议」Issue。

## Custom rules / 自定义规则

To change rules only on your own Mac, create `~/Library/Application Support/diskboard/rules.yaml`. A rule with the same `id` as a built-in one replaces it. Reload the page to apply.
只想在自己电脑上改规则，就新建 `~/Library/Application Support/diskboard/rules.yaml`。`id` 和内置规则相同的会覆盖内置规则，改完刷新页面生效。

```yaml
rules:
  # Add a rule / 新增规则
  - id: my-build-output
    name: 项目构建产物
    category: dev
    risk: safe
    description: dist folders in my projects; rebuild to restore.
    paths: [~/Workspace/*/dist]
    minSize: 50MB
    cleanup: trash
  # Turn off a built-in rule / 关闭内置规则
  - id: big-stale-files
    disabled: true
```

## Development / 开发

```bash
bun install
bun run dev        # hot reload / 热更新
bun run demo       # made-up data, no scanning / 虚构数据，不扫描
bun test
bun run test:ui    # UI smoke test in demo mode, needs Google Chrome / 界面冒烟测试，需要 Chrome
bun run typecheck
bun run build      # dist/diskboard, dist/Diskboard.app and a zip / 打包
bun run screenshots  # regenerate docs/en and docs/zh, needs Google Chrome / 重新生成 README 截图，需要 Chrome
bun run demo-gif   # record docs/*/demo.gif, also needs ffmpeg and gifsicle / 录 README 动图，还需要 ffmpeg 和 gifsicle
bun run icon       # rebuild assets/AppIcon.icns from the SVGs, needs Google Chrome / 由 SVG 重新生成 App 图标
```

The stack is Bun (`Bun.serve`, `bun:sqlite`, HTML imports) and React 19, with no other build tooling.
技术栈是 Bun（`Bun.serve`、`bun:sqlite`、HTML imports）加 React 19，不用其他构建工具。

| Environment variable / 环境变量 | Purpose / 作用 | Default / 默认 |
|---|---|---|
| `DISKBOARD_DATA` | Data directory / 数据目录 | `~/Library/Application Support/diskboard` |
| `DISKBOARD_PORT` | Port / 端口 | random free port / 随机空闲端口 |
| `DISKBOARD_TOKEN` | Access token / 访问令牌 | random per launch / 每次启动随机生成 |
| `DISKBOARD_NO_OPEN` | Don't open the browser / 不自动打开浏览器 | — |
| `DISKBOARD_SCAN_ROOT` | Scan only this folder / 只扫描这个目录 | the whole data volume / 整个数据卷 |
| `DISKBOARD_DEMO` | Demo mode with made-up data / 演示模式 | — |

Before opening a PR / 提 PR 之前：

- `bun test`, `bun run test:ui` and `bun run typecheck` pass / 测试、界面测试和类型检查都通过
- UI text goes in [`src/web/i18n.ts`](src/web/i18n.ts), in both `zh` and `en` / 界面文案放在 `src/web/i18n.ts`，中英文两份都要写
- If you changed the server entry or the frontend, run `bun run build` and launch the built app once / 改了服务端入口或前端，要 `bun run build` 并实际启动一次打包产物
- Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md) for anything users will notice / 用户能感知到的改动，在 CHANGELOG.md 的 `## [Unreleased]` 下加一行
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), in English, e.g. `feat: add rule for Rust target folders` / 提交信息用英文，Conventional Commits 格式

## Releasing / 发版

1. Rename `## [Unreleased]` in CHANGELOG.md to `## [x.y.z] - date`, add a new empty `## [Unreleased]` and update the links at the bottom. / 把 CHANGELOG.md 的 `## [Unreleased]` 改成 `## [x.y.z] - 日期`，再加一个空的 `## [Unreleased]`，并更新文末链接。
2. Set `version` in package.json, commit as `chore: release x.y.z`, then tag and push: / 改 package.json 的 `version`，提交 `chore: release x.y.z`，打标签并推送：

   ```bash
   git tag -a vx.y.z -m "diskboard x.y.z" && git push origin main vx.y.z
   ```

The release workflow builds both zips and uses that CHANGELOG section as the release notes. It stops if the section is missing. / 发版工作流会打包两个 zip，并用 CHANGELOG 里这一段作为 Release 说明；没写这一段就不会发布。

## Ground rules / 硬性约定

These keep diskboard safe and will not be relaxed / 以下约定是安全底线，不会放宽：

- No permanent deletion. Cleaning only goes through `/usr/bin/trash` or shows an official command / 不做永久删除，清理只走 `/usr/bin/trash` 或显示官方命令
- Every `/api` request goes through the token and `Host` check / 所有 `/api` 请求都要过令牌和 `Host` 校验
- Sizes are allocated blocks (`st_blocks × 512`), hard links counted once, no crossing volumes, no following symlinks / 大小按实际占用，硬链接去重，不跨卷，不跟随符号链接
- No network access and no telemetry / 不联网，不收集数据

See [SPEC.md](SPEC.md) for the full design (in Chinese).
完整设计见 [SPEC.md](SPEC.md)。
