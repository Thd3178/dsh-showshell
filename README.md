# dsh-showshell

终端风格 Shell 视图插件 —— 为 DeepSeek Harness（DSH）的 Web UI 增加一个 "Shell" 标签页，
以连续终端样式呈现 Agent 的 pwsh/bash 命令执行过程，支持**历史回放（A）**与**执行中实时滚动（B）**。

> 配套文档：[需求文档](docs/需求文档.md) · [设计文档](docs/设计文档.md) ·
> [实现说明](docs/实现说明.md) · [挂载指南](docs/挂载指南.md)
> 目标版本：DSH `0.1.0-rc.6`

## 包结构

| 包 | 平台 | 职责 |
|---|---|---|
| `@dsh-showshell/ui` | client | "Shell" 会话视图：终端样式渲染、历史重建（会话事件）、实时叠加（WS）、折叠/过滤/复制/耗时/退出码 |
| `@dsh-showshell/executor` | host | 覆盖官方 `pwsh-sandbox` / `bash-sandbox` 执行器行（继承官方沙箱执行器、只重写流式旁路），`ShellRunResult` 与官方一致 |
| `@dsh-showshell/server` | host | 实时通道：`ctx.showshell` 总线 + WS `/api/showshell/events`（loopback、按 sessionId 隔离、ANSI 清洗、重放） |
| `@dsh-showshell/protocol` | 共享 | 线上消息契约 + ANSI/分行纯函数（ui 仅 `import type` 引用，运行期零依赖） |

## 开发

```bash
pnpm install
pnpm build     # 编译四个包到各自 lib/（ui 产出 __ModuleLoader__ 包裹的浏览器 bundle）
pnpm test      # 单测 + 集成测试（真实 pwsh 进程流式输出）
```

当前测试：protocol 8 · server 7 · executor 12（含 2 条真实 pwsh 集成）· ui 11。

## 挂载

见 [docs/挂载指南.md](docs/挂载指南.md)。要点：

- **host 包**（executor/server）：`cordis.patch.yml` 按 id **禁用**官方
  `pwsh-sandbox`/`bash-sandbox`，再插入 `@dsh-showshell/executor/pwsh`、
  `@dsh-showshell/executor/bash`、`@dsh-showshell/server`（补丁不能改行 `name`）。
- **client 包**（ui）：必须装入 profile `node_modules`（`dsh-client-modules` 按包名
  `require.resolve`），插入 `@dsh-showshell/ui` 行。

## 设计要点

- **观测不改（NFR-01/03）**：执行器继承官方沙箱执行器，只覆盖 `runArgv` 做流式旁路；
  旁路是 fire-and-forget，模型拿到的 `ShellRunResult` 与官方一致。
- **实时关联（ADR-3）**：执行器生成会话内递增 `executionId`，消息带 `command`；
  客户端按 command 精确匹配 + 双向 FIFO 绑定到 tool/call 条目（纯函数可重算）。
- **历史重建（ADR-4）**：会话事件经引擎的 Definition 管线（回放与实时同路径），
  不另建存储。
- **安全（设计 §7）**：WS 仅 loopback（可配 `trustedHosts`）、sessionId 校验、
  downlink-only、通道边界 ANSI 清洗与行节流。
