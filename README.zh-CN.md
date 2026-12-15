<p align="center"><img src="assets/icon.svg" width="128" alt="diskboard logo" /></p>

# diskboard

macOS 本地磁盘看板：扫描整个数据卷，看清空间都去了哪里，再安全地清掉不需要的东西。

[English](README.md)

![磁盘页](docs/disk.png)

## 功能

- **扫描整个数据卷**：按实际占用计算大小（`st_blocks × 512`，和 `du` 一致）。硬链接只算一次，不跨卷，也不跟随符号链接。
- **层带图**：第一层的每个目录各有一种颜色，子目录跟着同色。格子里深色的那段就是能腾出的空间。点格子可以逐层进入。
- **按规则给出清理建议**：内置 YAML 规则，覆盖 Xcode、模拟器、Docker、各种包管理器缓存、很久没动的 `node_modules`、Ollama 模型、日志、旧安装包等。每条都标了风险：放心清、先确认、别直接删。
- **历史对比**：每次扫描都存成快照。可以任选两次对比，找出变大最多的目录，也可以逐层对比。
- **浅色和深色模式**。

| 清理 | 历史 |
|---|---|
| ![清理页](docs/clean.png) | ![历史页](docs/history.png) |

## 安全

- **不做永久删除**：清理只调用系统的 `/usr/bin/trash` 移到废纸篓，可以「放回原处」。
- **有官方命令就用官方命令**：Docker 镜像、模拟器运行时这类项目，只显示 `docker system prune`、`xcrun simctl …` 等命令，不直接动文件。
- **受保护的路径一律拒绝**，包括：
  - `/System`、`/Applications`、主目录及其下的标准文件夹，这些不能整体移走；
  - 危险规则覆盖的目录；
  - diskboard 自己的数据；
  - 不属于当前用户的文件。
- **只在本机访问**：服务只监听 `127.0.0.1`。每次启动生成随机令牌，所有接口请求都要校验令牌和 `Host` 头。
- **不联网，不收集任何数据**。

## 安装

### 下载 App

1. 从 [Releases](https://github.com/deronendless/diskboard/releases) 下载 `Diskboard-<版本>-macos-<架构>.zip`。Apple 芯片选 `arm64`，Intel 选 `x64`。
2. 解压后把 `Diskboard.app` 拖进「应用程序」。
3. App 没有经过 Apple 公证，第一次打开会被拦下。用下面任一方法放行：
   - 先打开一次，再到「系统设置 → 隐私与安全性」里点「仍要打开」。
   - 在终端执行：

     ```bash
     xattr -dr com.apple.quarantine /Applications/Diskboard.app
     ```
4. 在「系统设置 → 隐私与安全性 → 完全磁盘访问权限」里加入 `Diskboard.app`。不加的话，受保护的目录会显示「无权限」。

App 没有 Dock 图标：启动后会在浏览器里打开看板，退出按钮在侧栏底部。重复打开 App 不会启动第二个，而是回到已在运行的那个。

### 从源码运行

需要 [Bun](https://bun.sh) 1.3 或更高版本，macOS 13 或更高版本。

```bash
git clone https://github.com/deronendless/diskboard.git
cd diskboard
bun install
bun run start
```

要扫描受保护的目录，需要给运行它的终端开「完全磁盘访问权限」。

### 不扫描，先看看

```bash
bun run demo
```

演示模式会加载一块虚构的磁盘（`/Users/demo`），带两次相隔一周的快照。它不扫描，也不会动任何文件。上面的截图就是这样截的。

## 自定义规则

内置规则在 [`src/server/default-rules.yaml`](src/server/default-rules.yaml)，文件开头有每个字段的说明。

要新增、覆盖或关闭规则，新建 `~/Library/Application Support/diskboard/rules.yaml`：

```yaml
rules:
  # 新增一条
  - id: my-build-output
    name: 项目构建产物
    category: dev
    risk: safe
    description: 各项目的 dist 目录，重新构建即可恢复。
    paths: [~/Workspace/*/dist]
    minSize: 50MB
    cleanup: trash
  # 关闭一条内置规则
  - id: big-stale-files
    disabled: true
```

`id` 和内置规则相同时，会覆盖那条内置规则。改完刷新页面即可生效。

## 开发

```bash
bun run dev        # 热更新
bun test           # 单元测试
bun run typecheck  # 类型检查
bun run build      # 打包出 dist/diskboard、dist/Diskboard.app 和 zip
```

技术栈是 Bun（`Bun.serve`、`bun:sqlite`、HTML imports）加 React 19，没有其他构建工具。需求和设计决定见 [SPEC.md](SPEC.md)。

| 环境变量 | 作用 | 默认 |
|---|---|---|
| `DISKBOARD_DATA` | 数据目录 | `~/Library/Application Support/diskboard` |
| `DISKBOARD_PORT` | 端口 | 随机空闲端口 |
| `DISKBOARD_TOKEN` | 访问令牌 | 每次启动随机生成 |
| `DISKBOARD_NO_OPEN` | 不自动打开浏览器 | — |
| `DISKBOARD_SCAN_ROOT` | 只扫描这个目录 | 整个数据卷 |
| `DISKBOARD_DEMO` | 演示模式，用虚构数据 | — |

提 PR 之前请先看 [CONTRIBUTING.md](CONTRIBUTING.md)。特别欢迎补充清理规则。

## 许可证

[MIT](LICENSE)
