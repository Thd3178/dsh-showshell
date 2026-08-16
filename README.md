# dsh-showshell

终端风格 Shell 视图插件 —— 为 DeepSeek Harness（DSH）的 Web UI 增加一个 "Shell" 标签页，
以连续终端样式呈现 Agent 的 pwsh/bash 命令执行过程，支持**历史回放（A）**与**执行中实时滚动（B）**。

> 配套文档：[需求文档](docs/需求文档.md) · [设计文档](docs/设计文档.md)
> 目标版本：DSH `0.1.0-rc.6`

## 包结构

| 包 | 平台 | 职责 |
|---|---|---|
| `@dsh-showshell/ui` | client | "Shell" 会话视图：终端样式渲染、历史重建、折叠/过滤/复制、实时订阅 |
| `@dsh-showshell/executor` | host | 覆盖官方 `pwsh-sandbox` / `bash-sandbox` 执行器行，实现 `ShellExecutor` seam，执行中流式旁路输出 |
| `@dsh-showshell/server` | host | 实时通道：WS `/api/showshell/events`（loopback、按 sessionId 隔离、ANSI 清洗） |

## 开发

```bash
pnpm install
pnpm build     # 编译三个包到各自 lib/
pnpm test      # 运行单测
```

## 挂载

见 [docs/挂载指南.md](docs/挂载指南.md)（构建完成后补齐）。
