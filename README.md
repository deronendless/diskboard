<p align="center"><img src="assets/icon.svg" width="128" alt="diskboard logo" /></p>

# diskboard

A local disk-usage dashboard for macOS. See where your space went and safely clean what you don't need.

[中文说明](README.zh-CN.md)

![Browse the disk, pick items to clean and compare scans](docs/en/demo.gif)

## Features

- **See where the space went.** Scans the whole data volume and measures real usage, the same as `du`. Drill down folder by folder.
- **Get cleanup suggestions.** Built-in rules find Xcode data, simulators, Docker images, package caches, stale `node_modules` and virtual environments, git worktrees left by AI coding tools, huge log files, chat app files, iPhone backups, old installers and more, each rated by risk.
- **Compare over time.** Every scan is saved, so you can see which folders grew between any two scans.
- **English and Chinese.** Follows your browser's language; switch it at the bottom of the sidebar.

| Disk | Cleanup | History |
|---|---|---|
| ![Disk view](docs/en/disk.png) | ![Cleanup view](docs/en/clean.png) | ![History view](docs/en/history.png) |

## Safety

- **Never deletes permanently.** Items go to the Trash, so you can put them back. For tools like Docker, it runs their official cleanup command after you confirm, then measures again and shows how much space it actually freed.
- **Key folders are off-limits.** System folders, your home folder's standard folders and files you don't own can't be moved.
- **Stays on your Mac.** It only listens on `127.0.0.1`, never goes online and collects no data.

## Install

Requires macOS 13 or later, on Apple Silicon or Intel.

1. Download the zip from [Releases](https://github.com/deronendless/diskboard/releases): `arm64` for Apple Silicon, `x64` for Intel.
2. Unzip it and move `Diskboard.app` to `/Applications`.
3. The app isn't notarized. After the first launch is blocked, click **Open Anyway** in **System Settings → Privacy & Security**, or run `xattr -dr com.apple.quarantine /Applications/Diskboard.app`.
4. Add the app under **System Settings → Privacy & Security → Full Disk Access**, so it can measure protected folders.

The dashboard opens in your browser. Quit it from the sidebar.

**From source** (needs [Bun](https://bun.sh) 1.3+):

```bash
git clone https://github.com/deronendless/diskboard.git && cd diskboard
bun install
bun run start   # or: bun run demo — made-up data, no scanning
```

## Custom rules

Add, override or turn off rules in `~/Library/Application Support/diskboard/rules.yaml`. The fields are documented at the top of [`default-rules.yaml`](src/server/default-rules.yaml); there's an example in [CONTRIBUTING.md](CONTRIBUTING.md#custom-rules--自定义规则).

## Contributing

Bug reports and new cleanup rules are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
