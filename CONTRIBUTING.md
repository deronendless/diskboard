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
- comes with a test case in [`test/rules.test.ts`](test/rules.test.ts) / 在 [`test/rules.test.ts`](test/rules.test.ts) 里加一个测试

If you're unsure, open a "Rule suggestion" issue first.
拿不准的话，先开一个「规则建议」Issue。

## Development / 开发

```bash
bun install
bun run dev        # hot reload / 热更新
bun run demo       # made-up data, no scanning / 虚构数据，不扫描
bun test
bun run typecheck
```

Before opening a PR / 提 PR 之前：

- `bun test` and `bun run typecheck` pass / 测试和类型检查都通过
- UI text goes in [`src/web/i18n.ts`](src/web/i18n.ts) / 界面文案放在 `src/web/i18n.ts`
- If you changed the server entry or the frontend, run `bun run build` and launch the built app once / 改了服务端入口或前端，要 `bun run build` 并实际启动一次打包产物
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), e.g. `feat: 新增 Rust target 目录规则` / 提交信息用 Conventional Commits 格式

## Ground rules / 硬性约定

These keep diskboard safe and will not be relaxed / 以下约定是安全底线，不会放宽：

- No permanent deletion. Cleaning only goes through `/usr/bin/trash` or shows an official command / 不做永久删除，清理只走 `/usr/bin/trash` 或显示官方命令
- Every `/api` request goes through the token and `Host` check / 所有 `/api` 请求都要过令牌和 `Host` 校验
- Sizes are allocated blocks (`st_blocks × 512`), hard links counted once, no crossing volumes, no following symlinks / 大小按实际占用，硬链接去重，不跨卷，不跟随符号链接
- No network access and no telemetry / 不联网，不收集数据

See [SPEC.md](SPEC.md) for the full design (in Chinese).
完整设计见 [SPEC.md](SPEC.md)。
