# dsh-showshell

终端风格 Shell 视图插件 —— 为 DeepSeek Harness（DSH）的 Web UI 提供一个**可折叠的右侧终端面板**，
以连续终端样式呈现 Agent 的 pwsh/bash 命令执行过程：**历史回放（A）** + **执行中实时滚动（B）**，
支持折叠/过滤/复制/耗时/退出码。

目标版本：DSH `0.1.0-rc.6`。

## 包结构

| 包 | 平台 | 职责 |
|---|---|---|
| `@dsh-showshell/ui` | client | 右侧终端面板（`shell.overlay`）：连续流渲染、历史重建（会话事件）、实时叠加（WS）、折叠/过滤/复制 |
| `@dsh-showshell/executor` | host | 覆盖官方 `pwsh-sandbox` / `bash-sandbox`（继承官方沙箱执行器、只重写流式旁路），`ShellRunResult` 与官方一致 |
| `@dsh-showshell/server` | host | 实时通道：`ctx.showshell` 总线 + WS `/api/showshell/events`（loopback、按 sessionId 隔离、ANSI 清洗、重放） |
| `@dsh-showshell/protocol` | 共享 | 线上消息契约 + ANSI/分行纯函数（ui 仅 `import type` 引用，运行期零依赖） |

## 开发

```bash
pnpm install
pnpm build     # 编译四个包到各自 lib/（ui 产出 __ModuleLoader__ 包裹的浏览器 bundle）
pnpm test      # 单测 + 集成测试（真实 pwsh 进程流式输出）
```

> 注意：devDependencies 中的 `file:` 依赖指向本地 DSH 安装（`@deepseek-ai/*` rc.6 尚未发布到
> npm registry），克隆后需按本机路径调整才能构建；运行期依赖由宿主 DSH 以 peer 形式提供。

## 挂载要点

- **host 包**（executor/server）：在 profile 的 `cordis.patch.yml` 中按 id **禁用**官方
  `pwsh-sandbox`/`bash-sandbox`，再插入 `@dsh-showshell/executor/pwsh`、
  `@dsh-showshell/executor/bash`、`@dsh-showshell/server`（补丁不能改行 `name`）。
- **client 包**（ui）：必须装入 profile `node_modules`（`dsh-client-modules` 按包名
  `require.resolve`），插入 `@dsh-showshell/ui` 行。会话头部出现「终端」按钮，点击展开右面板。

## 设计要点

- **观测不改**：执行器继承官方沙箱执行器，只覆盖 `runArgv` 做流式旁路；旁路是 fire-and-forget，
  模型拿到的 `ShellRunResult` 与官方一致（沙箱语义零漂移）。
- **实时关联**：执行器生成会话内递增 `executionId`，消息带 `command`；客户端按 command 精确
  匹配 + 双向 FIFO 绑定到 tool/call 条目（纯函数可重算）。
- **历史重建**：会话事件经引擎的 Definition 管线（回放与实时同路径），不另建存储。
- **安全**：WS 仅 loopback（可配 `trustedHosts`）、sessionId 校验、downlink-only、通道边界
  ANSI 清洗与行节流。
