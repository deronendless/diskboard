<p align="center"><img src="assets/icon.svg" width="128" alt="diskboard logo" /></p>

# diskboard

A local disk-usage dashboard for macOS. Scan your whole data volume, see where the space went, and safely clean what you don't need.

[中文说明](README.zh-CN.md)

![Disk view](docs/disk.png)

> The interface is currently in **Chinese only**. An English UI is planned; all strings live in [`src/web/i18n.ts`](src/web/i18n.ts).

## Features

- **Whole-volume scan.** Measures real disk usage (`st_blocks × 512`, the same as `du`). Hard links are counted once, other volumes are skipped and symlinks are not followed.
- **Layered band chart.** Each top-level folder gets its own color and its subfolders inherit it. The darker part of a cell is the space you can reclaim. Click a cell to drill down.
- **Cleanup suggestions from rules.** Built-in YAML rules cover Xcode, simulators, Docker, package-manager caches, stale `node_modules`, Ollama models, logs, old installers and more. Each item is rated *safe*, *check first* or *don't delete directly*.
- **History.** Every scan is a snapshot. You can compare any two, find the folders that grew, and drill down level by level.
- **Light and dark mode.**

| Cleanup | History |
|---|---|
| ![Cleanup view](docs/clean.png) | ![History view](docs/history.png) |

## Safety

diskboard is built to be hard to misuse:

- **Never deletes permanently.** Cleaning only moves items to the Trash with the system's `/usr/bin/trash`, so *Put Back* still works.
- **Official commands where they exist.** For items such as Docker images or simulator runtimes, it shows the official command (`docker system prune`, `xcrun simctl …`) instead of touching files.
- **Protected paths are refused.** Key folders such as `/System`, `/Applications`, your home folder and its standard subfolders can never be moved as a whole. Neither can anything covered by a "danger" rule, diskboard's own data, or files you don't own.
- **Local only.** The server listens on `127.0.0.1`. Every API request must carry a random per-launch token and a local `Host` header.
- **No network access, no telemetry.**

## Install

### Download the app

1. Download `Diskboard-<version>-macos-<arch>.zip` from [Releases](https://github.com/deronendless/diskboard/releases). Use `arm64` for Apple Silicon and `x64` for Intel.
2. Unzip it and move `Diskboard.app` to `/Applications`.
3. The app is not notarized, so macOS blocks the first launch. Allow it in either of these ways:
   - Open it once, then go to **System Settings → Privacy & Security** and click **Open Anyway**.
   - Run this in Terminal:

     ```bash
     xattr -dr com.apple.quarantine /Applications/Diskboard.app
     ```
4. Add `Diskboard.app` under **System Settings → Privacy & Security → Full Disk Access**. Without it, protected folders show up as "no permission".

The app has no Dock icon. It opens the dashboard in your browser, and you quit it from the sidebar. Opening it again brings back the running instance.

### Run from source

Requires [Bun](https://bun.sh) 1.3 or later and macOS 13 or later.

```bash
git clone https://github.com/deronendless/diskboard.git
cd diskboard
bun install
bun run start
```

To scan protected folders, give your terminal app Full Disk Access.

### Try it without scanning

```bash
bun run demo
```

Demo mode loads a made-up disk (`/Users/demo`) with two snapshots a week apart. It never scans and never touches any file. The screenshots above were taken this way.

## Custom rules

The built-in rules are in [`src/server/default-rules.yaml`](src/server/default-rules.yaml); the header of that file documents every field. To add, override or disable rules, create `~/Library/Application Support/diskboard/rules.yaml`:

```yaml
rules:
  # Add a rule
  - id: my-build-output
    name: 项目构建产物
    category: dev
    risk: safe
    description: dist folders in my projects; rebuild to restore.
    paths: [~/Workspace/*/dist]
    minSize: 50MB
    cleanup: trash
  # Turn off a built-in rule
  - id: big-stale-files
    disabled: true
```

A rule with the same `id` as a built-in one replaces it. Reload the page to apply changes.

## Development

```bash
bun run dev        # hot reload
bun test           # unit tests
bun run typecheck  # tsc --noEmit
bun run build      # build dist/diskboard, dist/Diskboard.app and a zip
```

The stack is Bun (`Bun.serve`, `bun:sqlite`, HTML imports) and React 19, with no other build tooling. [SPEC.md](SPEC.md) describes the design decisions (in Chinese).

| Environment variable | Purpose | Default |
|---|---|---|
| `DISKBOARD_DATA` | Data directory | `~/Library/Application Support/diskboard` |
| `DISKBOARD_PORT` | Port | random free port |
| `DISKBOARD_TOKEN` | Access token | random per launch |
| `DISKBOARD_NO_OPEN` | Don't open the browser | — |
| `DISKBOARD_SCAN_ROOT` | Scan only this folder | the whole data volume |
| `DISKBOARD_DEMO` | Demo mode with made-up data | — |

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Suggestions for new cleanup rules are especially welcome.

## License

[MIT](LICENSE)
