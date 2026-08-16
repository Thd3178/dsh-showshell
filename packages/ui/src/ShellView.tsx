/**
 * The Shell conversation-view component: terminal-style transcript of
 * pwsh/bash executions. Reads the conversation snapshot (replay + live tool
 * calls, engine-driven) and merges the WS live overlay, then renders with
 * filters, collapse, copy, running indicators, and follow-bottom scrolling.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { ConversationSnapshot, UseProjection } from "@deepseek-ai/dsh-client-runtime/client";
import type { SnapshotSelectorHook } from "@deepseek-ai/dsh-client-ui-slots";
import { EMPTY_SHELL_SNAPSHOT } from "./definition.js";
import type { ShellViewSnapshot } from "./definition.js";
import { getLiveStore } from "./live.js";
import {
	COLLAPSE_LINE_THRESHOLD,
	bindLive,
	entryDurationMs,
	entryLineCount,
	entryStatus,
	filterEntries,
} from "./model.js";
import type { BoundEntry } from "./model.js";
import { ensureStyles } from "./styles.js";
import { connectShowshell } from "./ws.js";

export type ShellT = (key: string, params?: Record<string, unknown>) => string;
export interface ShellViewProps {
	useSession: SnapshotSelectorHook<ConversationSnapshot>;
	sessionId: string;
	useProjection?: UseProjection;
	/** Injected face (per-session): page older history into the window. */
	loadOlder?: () => Promise<boolean>;
	/** Namespace-bound translator (loosely typed here; keys are validated in client.ts). */
	t: (key: string, params?: Record<string, unknown>) => string;
}

export function ShellView({ useSession, sessionId, loadOlder, t }: ShellViewProps) {
	ensureStyles();

	const shell = useSession((snapshot) => snapshot.views.get("shell")) ?? EMPTY_SHELL_SNAPSHOT;
	const openState = useSession((snapshot) => snapshot.openState);
	const loadingOlder = useSession((snapshot) => snapshot.loadingOlder);

	const liveStore = useMemo(() => getLiveStore(sessionId), [sessionId]);
	const subscribeLive = useMemo(() => liveStore.subscribe.bind(liveStore), [liveStore]);
	const live = useSyncExternalStore(subscribeLive, liveStore.getSnapshot.bind(liveStore));

	// The WS live channel lives only while this view is mounted.
	useEffect(() => connectShowshell(sessionId, liveStore), [sessionId, liveStore]);

	const [typeFilter, setTypeFilter] = useState<"all" | "pwsh" | "bash">("all");
	const [statusFilter, setStatusFilter] = useState<"all" | "success" | "failed">("all");
	const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
	const [copied, setCopied] = useState<string | null>(null);
	const [now, setNow] = useState(() => Date.now());

	const bound = useMemo(
		() => bindLive(shell.entries, live.executions),
		[shell.entries, live.executions],
	);
	const visible = useMemo(
		() => filterEntries(bound, typeFilter, statusFilter),
		[bound, typeFilter, statusFilter],
	);

	// Tick while any entry is running (running durations + cursor).
	const hasRunning = useMemo(
		() => bound.some((entry) => entryStatus(entry, entry.live) === "running"),
		[bound],
	);
	useEffect(() => {
		if (!hasRunning) return;
		const timer = window.setInterval(() => setNow(Date.now()), 500);
		return () => window.clearInterval(timer);
	}, [hasRunning]);

	// Follow-bottom: stay pinned while the user is near the bottom.
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const followRef = useRef(true);
	const onScroll = () => {
		const el = scrollRef.current;
		if (el === null) return;
		followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
	};
	useEffect(() => {
		const el = scrollRef.current;
		if (el !== null && followRef.current) el.scrollTop = el.scrollHeight;
	}, [bound, now]);

	const toggleCollapse = (callId: string) => {
		setCollapsed((prev) => ({ ...prev, [callId]: !isCollapsed(prev[callId], entryFor(bound, callId)) }));
	};

	const copyCommand = async (entry: BoundEntry) => {
		const ok = await copyText(entry.command);
		if (ok) {
			setCopied(entry.callId);
			window.setTimeout(() => setCopied((c) => (c === entry.callId ? null : c)), 1200);
		}
	};

	return (
		<div className="dssh-root">
			<div className="dssh-toolbar">
				<select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as "all" | "pwsh" | "bash")} aria-label={t("filter.all")}>
					<option value="all">{t("filter.all")}</option>
					<option value="pwsh">{t("filter.pwsh")}</option>
					<option value="bash">{t("filter.bash")}</option>
				</select>
				<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | "success" | "failed")} aria-label={t("status.all")}>
					<option value="all">{t("status.all")}</option>
					<option value="failed">{t("status.failed")}</option>
					<option value="success">{t("status.success")}</option>
				</select>
				{loadOlder !== undefined && (
					<button className="dssh-load-older" onClick={() => void loadOlder()} disabled={loadingOlder}>
						{t("action.loadOlder")}
					</button>
				)}
				<span className="dssh-count">
					{visible.length} / {bound.length}
				</span>
			</div>
			<div className="dssh-scroll" ref={scrollRef} onScroll={onScroll}>
				{openState === "loading" && bound.length === 0 ? (
					<div className="dssh-empty">{t("state.loading")}</div>
				) : visible.length === 0 ? (
					<div className="dssh-empty">{t("state.empty")}</div>
				) : (
					visible.map((entry) => {
						const collapsedState = isCollapsed(collapsed[entry.callId], entry);
						return (
							<Entry
								key={entry.callId}
								entry={entry}
								collapsed={collapsedState}
								copied={copied === entry.callId}
								now={now}
								t={t}
								onToggle={() => toggleCollapse(entry.callId)}
								onCopy={() => void copyCommand(entry)}
							/>
						);
					})
				)}
			</div>
		</div>
	);
}

function isCollapsed(explicit: boolean | undefined, entry: BoundEntry | undefined): boolean {
	if (explicit !== undefined) return explicit;
	if (entry === undefined) return false;
	return entryLineCount(entry) > COLLAPSE_LINE_THRESHOLD;
}

function entryFor(entries: readonly BoundEntry[], callId: string): BoundEntry | undefined {
	return entries.find((entry) => entry.callId === callId);
}

// ── one entry ─────────────────────────────────────────────────────────────────

interface EntryProps {
	entry: BoundEntry;
	collapsed: boolean;
	copied: boolean;
	now: number;
	t: ShellT;
	onToggle: () => void;
	onCopy: () => void;
}

function Entry({ entry, collapsed, copied, now, t, onToggle, onCopy }: EntryProps) {
	const status = entryStatus(entry, entry.live);
	const durationMs = entryDurationMs(entry);
	const exitCode = entry.result?.exitCode ?? entry.live?.exitCode ?? null;
	const signal = entry.result?.signal ?? null;
	const timedOut = entry.result?.timedOut ?? entry.live?.status === "timeout";
	const running = entry.live?.running ?? status === "running";
	const bodyLines = renderBody(entry, t);
	const promptClass = entry.kind === "pwsh" ? "dssh-prompt-pwsh" : "dssh-prompt-bash";
	const promptText = entry.kind === "pwsh" ? `PS${entry.workdir !== undefined ? ` ${entry.workdir}` : ""}>` : "$";

	return (
		<div className="dssh-entry" data-status={running ? "running" : status === "failed" ? "failed" : "success"}>
			<div className="dssh-header">
				<span className={`dssh-prompt ${promptClass}`}>{promptText}</span>
				<span className="dssh-command">{entry.command}</span>
				<span className="dssh-time">{formatTime(entry.startedAt)}</span>
				<button className="dssh-btn" onClick={onCopy} title={t("action.copy")}>
					{copied ? t("action.copied") : "\u2398"}
				</button>
				<button className="dssh-btn" onClick={onToggle} title={collapsed ? t("action.expand") : t("action.collapse")}>
					{collapsed ? "\u25b8" : "\u25be"}
				</button>
			</div>
			{!collapsed && bodyLines.length > 0 && <div className="dssh-body">{bodyLines}</div>}
			<div className="dssh-meta">
				{renderMeta(t, { status, running, exitCode, signal, timedOut, timeoutMs: entry.result?.timedOutMs ?? null, durationMs, startedAt: entry.startedAt, now })}
			</div>
		</div>
	);
}

function renderBody(entry: BoundEntry, t: ShellT): ReactNode[] {
	const lines: ReactNode[] = [];
	if (entry.result !== undefined) {
		// Official result (replay/live A path) — structured stdout/stderr.
		if (entry.result.stdout.length === 0 && entry.result.stderr.length === 0) {
			lines.push(<span key="empty" className="dssh-line-sec">{t("state.noResult")}</span>);
		}
		appendLines(lines, entry.result.stdout, "dssh-line-stdout");
		if (entry.result.stderr.length > 0) {
			lines.push(<span key="stderr-sec" className="dssh-line-sec">[stderr]</span>);
			appendLines(lines, entry.result.stderr, "dssh-line-stderr");
		}
	} else if (entry.live !== undefined) {
		// Live streamed lines (B path) while the official result is pending.
		appendLines(lines, entry.live.lines.map((line) => ({ text: line.text, cls: line.stream === "stderr" ? "dssh-line-stderr" : "dssh-line-stdout" })));
		if (entry.live.running && lines.length === 0) {
			lines.push(<span key="waiting" className="dssh-line-sec">{t("state.running")}</span>);
		}
	}
	return lines;
}

function appendLines(
	lines: ReactNode[],
	input: string[] | Array<{ text: string; cls: string }>,
	cls = "dssh-line-stdout",
	keyPrefix = "l",
): void {
	const isStructured = input.length > 0 && typeof input[0] === "object";
	const items = isStructured ? (input as Array<{ text: string; cls: string }>) : (input as string[]).map((text) => ({ text, cls }));
	items.forEach((item, index) => {
		lines.push(
			<span key={`${keyPrefix}-${index}`} className={item.cls}>
				{item.text}
				{"\n"}
			</span>,
		);
	});
}

function renderMeta(
	t: ShellT,
	facts: { status: string; running: boolean; exitCode: number | null; signal: string | null; timedOut: boolean; timeoutMs: number | null; durationMs: number | null; startedAt: number; now: number },
): ReactNode[] {
	const parts: ReactNode[] = [];
	if (facts.running) {
		parts.push(
			<span key="run" className="dssh-running">
				[{t("state.running")}] {durationText(facts.now - facts.startedAt)}
				<span className="dssh-cursor" />
			</span>,
		);
		return parts;
	}
	if (facts.timedOut) {
		parts.push(
			<span key="to" className="dssh-exit-n">
				[{t("state.timedOut", { ms: String(facts.timeoutMs ?? facts.durationMs ?? "") })}]
			</span>,
		);
	} else if (facts.signal !== null) {
		parts.push(
			<span key="sig" className="dssh-exit-n">
				[{t("state.killed", { signal: facts.signal })}]
			</span>,
		);
	} else if (facts.exitCode !== null) {
		parts.push(
			<span key="ec" className={facts.exitCode === 0 ? "dssh-exit-0" : "dssh-exit-n"}>
				[{t("state.exitCode", { code: String(facts.exitCode) })}]
			</span>,
		);
	}
	if (facts.durationMs !== null) {
		parts.push(<span key="dur">({durationText(facts.durationMs)})</span>);
	}
	return parts;
}

function durationText(ms: number): string {
	if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
	return `${Math.max(0, Math.round(ms))}ms`;
}

function formatTime(ms: number): string {
	const date = new Date(ms);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		try {
			const textarea = document.createElement("textarea");
			textarea.value = text;
			textarea.style.position = "fixed";
			textarea.style.opacity = "0";
			document.body.appendChild(textarea);
			textarea.select();
			const ok = document.execCommand("copy");
			document.body.removeChild(textarea);
			return ok;
		} catch {
			return false;
		}
	}
}

