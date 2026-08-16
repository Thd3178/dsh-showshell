/**
 * The Shell view client plugin: registers the `shell` conversation view
 * target, the tool-call/tool-result event Definition, the "Shell" tab in the
 * conversation view ring, and the per-session live-channel plumbing.
 */
import type { Context } from "@deepseek-ai/cordis";
import type { SessionId } from "@deepseek-ai/dsh-client-runtime/client";
import "./types.js";
import { shellToolDefinition, shellViewDefinition } from "./definition.js";
import { ShellView } from "./ShellView.js";
import { pruneLiveStores } from "./live.js";
import { ensureStyles } from "./styles.js";

const NS = "showshell";

const zh = {
	"view.shell": "Shell",
	"filter.all": "全部",
	"filter.pwsh": "PowerShell",
	"filter.bash": "Bash",
	"status.all": "全部",
	"status.success": "仅成功",
	"status.failed": "仅失败",
	"action.copy": "复制命令",
	"action.copied": "已复制",
	"action.collapse": "折叠输出",
	"action.expand": "展开输出",
	"action.loadOlder": "加载更早",
	"state.empty": "还没有 Shell 命令。Agent 执行 pwsh/bash 时会在这里显示。",
	"state.loading": "正在加载会话历史…",
	"state.running": "运行中",
	"state.exitCode": "exit code: {code}",
	"state.killed": "killed by signal: {signal}",
	"state.timedOut": "timed out after {ms}ms",
	"state.duration": "{s}s",
	"state.noResult": "（无输出）",
	"label.stdout": "stdout",
	"label.stderr": "stderr",
};

const en: Record<keyof typeof zh, string> = {
	"view.shell": "Shell",
	"filter.all": "All",
	"filter.pwsh": "PowerShell",
	"filter.bash": "Bash",
	"status.all": "All",
	"status.success": "Succeeded",
	"status.failed": "Failed",
	"action.copy": "Copy command",
	"action.copied": "Copied",
	"action.collapse": "Collapse output",
	"action.expand": "Expand output",
	"action.loadOlder": "Load older",
	"state.empty": "No shell commands yet. pwsh/bash executions will appear here.",
	"state.loading": "Loading session history…",
	"state.running": "running",
	"state.exitCode": "exit code: {code}",
	"state.killed": "killed by signal: {signal}",
	"state.timedOut": "timed out after {ms}ms",
	"state.duration": "{s}s",
	"state.noResult": "(no output)",
	"label.stdout": "stdout",
	"label.stderr": "stderr",
};

export const name = "showshell-ui";

export const inject = ["slots", "conversationEvents", "conversationViews", "sessions", "locale"] as const;

export function apply(ctx: Context): void {
	ctx.effect(() => ctx.locale.register(NS, { zh, en }), "showshell-ui: dictionaries");
	const t = ctx.locale.bind(NS);

	// Per-session snapshot builder (history replay + live appends, engine-driven).
	ctx.conversationViews.register(shellViewDefinition);
	// tool/call + tool/result → shell entries.
	ctx.conversationEvents.register(shellToolDefinition);

	// The "Shell" tab in the conversation view ring (after chat 0 / trajectory 10).
	ctx.slots.inject("conversation.view", () =>
		ctx.slots.register(
			{
				name: "conversation.view",
				id: "shell",
				order: 20,
				locale: NS,
				label: () => t("view.shell"),
				inject: (sessionId: SessionId) => {
					const session = ctx.sessions.binding(sessionId)?.session;
					if (session === undefined) throw new Error(`showshell-ui: session "${sessionId}" is unavailable`);
					return {
						loadOlder: async () => {
							const before = session.getSnapshot().views.get("shell");
							await session.loadOlder();
							return session.getSnapshot().views.get("shell") !== before;
						},
					};
				},
			} as never,
			ShellView as never,
		),
	);

	ensureStyles();

	// Bound per-session live stores: drop sessions that are no longer listed.
	ctx.effect(() => {
		const prune = () => {
			pruneLiveStores(ctx.sessions.list.getSnapshot().ids);
		};
		prune();
		return ctx.sessions.list.subscribe(prune);
	}, "showshell-ui: live store pruning");
}
