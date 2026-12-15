# diskboard

需求和设计决定见 SPEC.md，改动前先读。

- 运行时用 Bun：`bun test`、`bun run dev`、`bun:sqlite`、`Bun.serve`；前端用 HTML imports，不用 Vite
- 扫描器（src/server/scanner.ts）只遍历和汇总，结果通过 sink 输出；改动后必须跑 `bun test`
- 大小一律按实际占用（st_blocks × 512），硬链接去重，不跨卷，不跟随符号链接
- 所有 /api 请求都要过 guard（token + Host 校验）
- 不实现永久删除；清理只走 `/usr/bin/trash` 或显示官方命令
- 改了前端后跑 `bun run test:ui`（演示模式 + 无头 Chrome，中英文各走一遍三个页面）
- 界面文案放在 src/web/i18n.ts，zh 和 en 两份都要写；内置规则要带 en（名称、说明、补充说明）；后端给界面的错误只返回代码（src/server/errors.ts）
- 试用界面用 `bun run demo`（虚构数据，不扫描、不动文件）；改了界面后用 `bun run screenshots` 重新生成 README 截图，`bun run demo-gif` 重录动图
- 用户能感知到的改动要在 CHANGELOG.md 的 `## [Unreleased]` 下记一行；发版流程见 CONTRIBUTING.md
- 打包用 `bun run build`；改了服务端入口或前端后，打包产物要实际启动验证（可用 DISKBOARD_DATA / DISKBOARD_SCAN_ROOT 指向临时目录）
- Commit message 用英文，conventional 风格（如 `ci: run workflows on Intel macOS runners`）
