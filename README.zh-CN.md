<p align="center"><img src="assets/icon.svg" width="128" alt="diskboard logo" /></p>

# diskboard

macOS 本地磁盘看板：看清空间都去了哪里，再安全地清掉不需要的东西。

[English](README.md)

![逐层查看占用、勾选清理、对比两次扫描](docs/zh/demo.gif)

## 功能

- **看清空间去哪了**：扫描整个数据卷，按实际占用计算，和 `du` 一致；可以一层层往下看。
- **给出清理建议**：内置规则能找出 Xcode 数据、模拟器、Docker 镜像、各种包缓存、很久没动的 `node_modules` 和虚拟环境、AI 编程工具留下的 git worktree、超大日志、聊天软件文件、iPhone 备份、旧安装包等，每条都标了风险。
- **对比历史**：每次扫描都会保存，任选两次就能看出哪些目录变大了。
- **中英文界面**：跟随浏览器语言，也可以在侧栏底部切换。

| 磁盘 | 清理 | 历史 |
|---|---|---|
| ![磁盘页](docs/zh/disk.png) | ![清理页](docs/zh/clean.png) | ![历史页](docs/zh/history.png) |

## 安全

- **不做永久删除**：只移到废纸篓，可以放回原处；Docker 这类工具用它们的官方清理命令，确认后由 diskboard 运行，运行完重新量一遍，告诉你实际腾出了多少。
- **关键目录碰不了**：系统目录、主目录下的标准文件夹、不属于你的文件都不能移走。
- **只在本机运行**：只监听 `127.0.0.1`，不联网，不收集任何数据。

## 安装

需要 macOS 13 或更高版本，Apple 芯片和 Intel 都可以。

1. 从 [Releases](https://github.com/deronendless/diskboard/releases) 下载 zip：Apple 芯片选 `arm64`，Intel 选 `x64`。
2. 解压，把 `Diskboard.app` 拖进「应用程序」。
3. App 没有经过公证，第一次打开会被拦下：到「系统设置 → 隐私与安全性」里点「仍要打开」，或者执行 `xattr -dr com.apple.quarantine /Applications/Diskboard.app`。
4. 在「系统设置 → 隐私与安全性 → 完全磁盘访问权限」里加入这个 App，才能统计受保护的目录。

看板在浏览器里打开，退出按钮在侧栏底部。

**从源码运行**（需要 [Bun](https://bun.sh) 1.3 以上）：

```bash
git clone https://github.com/deronendless/diskboard.git && cd diskboard
bun install
bun run start   # 或 bun run demo：虚构数据，不扫描
```

## 自定义规则

在 `~/Library/Application Support/diskboard/rules.yaml` 里可以新增、覆盖或关闭规则。字段说明见 [`default-rules.yaml`](src/server/default-rules.yaml) 开头，示例见 [CONTRIBUTING.md](CONTRIBUTING.md#custom-rules--自定义规则)。

## 参与贡献

欢迎报告问题和补充清理规则，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE)
