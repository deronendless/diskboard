# Changelog

Notable changes to diskboard. Each release on GitHub uses the matching section below as its notes.

## [Unreleased]

## [1.4.0] - 2026-12-18

### Added

- An "Old pnpm store" suggestion for the v3 store used by pnpm 7–9. It can be moved to the Trash; projects pinned to pnpm 7–9 then download their packages again.

### Changed

- Cleanup commands run inside diskboard after you confirm, instead of in Terminal. diskboard measures the folders before and after and shows how much space was actually freed, or why nothing was. The list updates right away without a new scan.
- "Can free" totals only count cleanups that are sure to free the whole item. Commands that only remove part of the data, such as `pnpm store prune` and `docker system prune`, are marked as such and left out.
- Files a program is still writing to are no longer moved to the Trash, since that frees nothing. diskboard names the programs to quit first.
- Every built-in command runs without input: Docker, Conda and Dart get their no-prompt flags; simulator runtimes and nvm versions get per-item commands (the default nvm version, which nvm won't remove, has none); Ollama now only shows a hint.
- The pnpm store is pruned with the pnpm version that owns each folder (`npx pnpm@N store prune --store-dir …`). The Homebrew, npm, Yarn and CocoaPods caches move to the Trash.
- Simulator devices are listed one by one with their device name, and only when unused for 30 days, judged by `device.plist` rather than files the system touches in the background. Each has its own `xcrun simctl delete` command. Before, the whole Devices folder was offered with `xcrun simctl delete unavailable`, which often freed nothing.
- The pnpm store suggestion covers every store version folder (v10, v11, …) and explains that `pnpm store prune` only frees packages no project uses.
- The Bun cache is moved to the Trash instead of running `bun pm cache rm`, which fails outside a project folder.
- Per-item commands sit on their own row, so they no longer squeeze the path.

## [1.3.1] - 2026-12-15

### Added

- Cleanup commands have a "Run in Terminal" button. It opens Terminal with the command shown and waits for you to press Return, so nothing runs until you confirm. Only commands diskboard generated itself can be run this way.

### Fixed

- Read-only folders, such as the `__MACOSX` folder left by unzipping, are no longer sent to the Trash only to fail with a long system error. diskboard checks write permission first, explains the problem, and gives a `chmod` command to make the folder writable. Other system errors are folded away.

## [1.3.0] - 2026-12-15

### Added

- Unused git worktrees, such as the ones AI coding tools (Claude Code, Codex, Cursor) leave behind for each task. diskboard finds them through their main repository, including those inside `~/.codex` and `~/.cursor`, and shows the `git worktree remove` command, which refuses to remove uncommitted changes.
- Log files over 1 GB anywhere in your home folder, such as a database error log that keeps growing.

## [1.2.1] - 2026-12-15

### Added

- If Time Machine keeps local snapshots, the "not counted" note on the Disk page shows the command to delete them.

## [1.2.0] - 2026-12-15

### Added

- 17 new cleanup rules: Rust `target` folders and Python virtual environments, caches of Yarn, CocoaPods, Conda, Go, Flutter/Dart and Cargo, web caches of apps like VS Code and Slack, sandboxed app caches, old JetBrains IDE data, SwiftUI preview simulators, Android system images, iPhone and iPad backups, and chat files of WeChat, QQ and WeCom.
- OrbStack and Colima disks are recognized along with Docker Desktop.
- Rules can require a file to exist next to the match with `requires`, such as `../Cargo.toml`.

## [1.1.0] - 2026-12-14

### Added

- English UI. diskboard follows your browser's language and you can switch between English and Chinese at the bottom of the sidebar.
- Built-in cleanup rules have English names, descriptions and hints. Your own rules can add them with an `en` block.

### Changed

- Placeholders in cleanup commands are now in English, such as `<runtime-id>` and `<model>`.
- Errors in your `rules.yaml` are reported in English.

## [1.0.1] - 2026-12-14

### Changed

- New logo and app icon, also used in the sidebar and as the browser tab icon.

## [1.0.0] - 2026-12-14

First public release.

- Scan the whole data volume and see where the space went, folder by folder, with a layered band chart.
- Cleanup suggestions from built-in rules (Xcode, simulators, Docker, package caches, stale `node_modules`, old installers and more), each rated by risk.
- Move items to the Trash, or copy the official cleanup command. Nothing is ever deleted permanently.
- Compare any two scans to find the folders that grew.
- Demo mode with made-up data: `bun run demo`.

[Unreleased]: https://github.com/deronendless/diskboard/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/deronendless/diskboard/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/deronendless/diskboard/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/deronendless/diskboard/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/deronendless/diskboard/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/deronendless/diskboard/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/deronendless/diskboard/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/deronendless/diskboard/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/deronendless/diskboard/releases/tag/v1.0.0
