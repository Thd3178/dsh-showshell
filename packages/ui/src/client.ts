/**
 * The terminal view client plugin: event Definition + per-session builder feed
 * the transcript; a header "终端" button toggles the right-side overlay panel
 * (shell.overlay); the panel follows the current session.
 */
import type { Context } from "@deepseek-ai/cordis";
import "./types.js";
import { shellToolDefinition, shellViewDefinition } from "./definition.js";
import { startSessionFollow } from "./panel.js";
import { TerminalToggle } from "./TerminalToggle.js";
import { TerminalOverlay } from "./TerminalOverlay.js";
import { pruneLiveStores } from "./live.js";
import { ensureStyles } from "./styles.js";

const NS = "showshell";

const zh = {
	"view.terminal": "终端",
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
	"action.close": "关闭",
	"state.empty": "还没有终端命令。Agent 执行 pwsh/bash 时会在这里显示。",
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
	"view.terminal": "Terminal",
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
	"action.close": "Close",
	"state.empty": "No terminal commands yet. pwsh/bash executions will appear here.",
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

	// "终端" toggle button in the conversation header action group.
	ctx.slots.inject("conversation.session.header.actions", () =>
		ctx.slots.register(
			{
				name: "conversation.session.header.actions",
				id: "terminal",
				order: 30,
				locale: NS,
			} as never,
			TerminalToggle as never,
		),
	);

	// The right-side terminal panel over the frame (root scope; always rendered,
	// the component renders nothing while collapsed).
	ctx.slots.inject("shell.overlay", () =>
		ctx.slots.register(
			{
				name: "shell.overlay",
				id: "terminal-overlay",
				order: 0,
				locale: NS,
			} as never,
			TerminalOverlay as never,
		),
	);

	// Follow the current (latest) session so the panel shows its transcript.
	ctx.effect(() => startSessionFollow(ctx), "showshell-ui: session follow");

	// Bound per-session live stores: drop sessions that are no longer listed.
	ctx.effect(() => {
		const prune = () => {
			pruneLiveStores(ctx.sessions.list.getSnapshot().ids);
		};
		prune();
		return ctx.sessions.list.subscribe(prune);
	}, "showshell-ui: live store pruning");

	ensureStyles();
}
