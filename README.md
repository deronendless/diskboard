# diskboard

macOS 本地磁盘看板：看清整个数据卷的目录和文件占用，标记并安全清理不需要的内容。需求见 [SPEC.md](SPEC.md)。

## 使用

```bash
bun install
bun run start
```

启动后会自动在浏览器打开带访问令牌的网址。服务只监听 `127.0.0.1`。

建议先在「系统设置 → 隐私与安全性 → 完全磁盘访问权限」里加入运行 diskboard 的终端，否则部分目录会显示为「无权限」。

## 开发

```bash
bun run dev        # 热更新
bun test           # 单元测试
bun run typecheck  # 类型检查
```

环境变量：

| 变量 | 作用 | 默认 |
|---|---|---|
| `DISKBOARD_DATA` | 数据目录 | `~/Library/Application Support/diskboard` |
| `DISKBOARD_PORT` | 端口 | 随机空闲端口 |
| `DISKBOARD_TOKEN` | 访问令牌 | 每次启动随机生成 |
| `DISKBOARD_NO_OPEN` | 设为任意值则不自动打开浏览器 | — |
