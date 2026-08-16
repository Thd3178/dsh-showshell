/**
 * Pure model for the Shell view: parsing tool/call + tool/result events,
 * parsing the official result text into structured output, and the
 * command-FIFO binding of live executions to entries (ADR-3). No React, no
 * cordis — unit-testable in isolation.
 */
import type { ShowshellExecStatus, ShowshellStream } from "@dsh-showshell/protocol";

// ── event parsing ────────────────────────────────────────────────────────────

export type ShellKind = "pwsh" | "bash";

/** A tool/call event reduced to the fields the Shell view needs. */
export interface ShellToolCall {
	callId: string;
	kind: ShellKind;
	command: string;
	workdir?: string;
	time: number;
	seq: number;
}

/** A tool/result event reduced to the fields the Shell view needs. */
export interface ShellToolResult {
	callId: string;
	/** Joined text content of the tool-result block (official rendered text). */
	text: string;
	isError: boolean;
	error?: { name: string; code: string };
	time: number;
	seq: number;
}

const SHELL_NAMES: ReadonlySet<string> = new Set(["pwsh", "bash"]);

/**
 * Parse a `tool/call` event. Returns null for any non-shell tool or a call
 * without a usable `command` argument (the arguments field is raw JSON).
 */
export function parseToolCall(event: { type: string; data: { callId: unknown; name: unknown; arguments: unknown }; time: number; seq: number }): ShellToolCall | null {
	if (event.type !== "tool/call") return null;
	const { name, arguments: argsRaw } = event.data;
	if (typeof name !== "string" || !SHELL_NAMES.has(name)) return null;
	if (typeof argsRaw !== "string") return null;
	let args: unknown;
	try {
		args = JSON.parse(argsRaw);
	} catch {
		return null;
	}
	if (typeof args !== "object" || args === null) return null;
	const command = (args as { command?: unknown }).command;
	if (typeof command !== "string" || command.length === 0) return null;
	const workdir = (args as { workdir?: unknown }).workdir;
	return {
		callId: String(event.data.callId),
		kind: name as ShellKind,
		command,
		...typeof workdir === "string" && workdir.length > 0 ? { workdir } : {},
		time: event.time,
		seq: event.seq,
	};
}

/**
 * Parse a `tool/result` event into the official result text. Returns null for
 * anything that does not carry a tool-result block.
 */
export function parseToolResult(event: {
	type: string;
	data: { message?: { content?: unknown[]; source?: { callId?: unknown } }; error?: { name: string; code: string } };
	time: number;
	seq: number;
}): ShellToolResult | null {
	if (event.type !== "tool/result") return null;
	const message = event.data.message;
	if (message === undefined) return null;
	const block = message.content?.[0] as { content?: Array<{ type?: string; text?: string }>; isError?: boolean } | undefined;
	const callId = message.source?.callId;
	if (callId === undefined) return null;
	const text = (block?.content ?? [])
		.filter((part) => part?.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("");
	return {
		callId: String(callId),
		text,
		isError: block?.isError === true,
		...event.data.error === undefined ? {} : { error: event.data.error },
		time: event.time,
		seq: event.seq,
	};
}

// ── official result text → structured output ─────────────────────────────────

export interface ParsedResult {
	/** stdout section lines (empty array when absent). */
	stdout: string[];
	/** stderr section lines (empty array when absent). */
	stderr: string[];
	exitCode: number | null;
	signal: string | null;
	timedOut: boolean;
	/** The timeout value in ms, when the official marker carries it. */
	timedOutMs: number | null;
	/** Whether any section carries the official truncation note. */
	truncated: boolean;
}

/**
 * Parse the tool-rendered result text (`renderResult` shape):
 * `<stdout>` optionally followed by `[stderr]\n<stderr>`, then trailing
 * markers `[exit code: N]` / `[killed by signal: X]` / `[timed out after
 * Nms]`. `(no output)` and empty text both yield empty sections.
 */
export function parseResultText(text: string): ParsedResult {
	const lines = text.split(/\r?\n/);
	let exitCode: number | null = null;
	let signal: string | null = null;
	let timedOut = false;
	let timedOutMs: number | null = null;
	while (lines.length > 0) {
		const last = lines[lines.length - 1] ?? "";
		const exit = /^\[exit code: (\d+)\]$/.exec(last);
		if (exit !== null) {
			exitCode = Number(exit[1]);
			lines.pop();
			continue;
		}
		const sig = /^\[killed by signal: ([^\]]+)\]$/.exec(last);
		if (sig !== null) {
			signal = sig[1] ?? null;
			lines.pop();
			continue;
		}
		const timeout = /^\[timed out after (\d+)ms\]$/.exec(last);
		if (timeout !== null) {
			timedOut = true;
			timedOutMs = Number(timeout[1]);
			lines.pop();
			continue;
		}
		break;
	}
	const body = lines.join("\n");
	// Official parseExitStatus: no marker at all means a clean exit 0.
	if (exitCode === null && signal === null && !timedOut) exitCode = 0;
	const truncated = /\[output truncated; full output: [^\]]*\]/.test(body);
	let stdout: string[];
	let stderr: string[];
	if (body === "(no output)") {
		stdout = [];
		stderr = [];
	} else {
		const marker = "\n[stderr]\n";
		const idx = body.indexOf(marker);
		if (idx >= 0) {
			stdout = splitLines(body.slice(0, idx));
			stderr = splitLines(body.slice(idx + marker.length));
		} else if (body.startsWith("[stderr]\n")) {
			stdout = [];
			stderr = splitLines(body.slice("[stderr]\n".length));
		} else {
			stdout = splitLines(body);
			stderr = [];
		}
	}
	return { stdout, stderr, exitCode, signal, timedOut, timedOutMs, truncated };
}

function splitLines(text: string): string[] {
	if (text.length === 0) return [];
	return text.split(/\r?\n/);
}

// ── entries, status, filters ─────────────────────────────────────────────────

export interface ShellEntryResult extends ParsedResult {
	isError: boolean;
	error?: { name: string; code: string };
	arrivedAt: number;
}

export interface ShellEntry {
	callId: string;
	kind: ShellKind;
	command: string;
	workdir?: string;
	startedAt: number;
	/** tool/call event seq — the stable ordering anchor. */
	seq: number;
	result?: ShellEntryResult;
}

export type EntryStatus = "running" | "success" | "failed";

export function entryStatus(entry: ShellEntry, live?: LiveFacts): EntryStatus {
	if (entry.result !== undefined) {
		const r = entry.result;
		if (r.signal !== null || r.timedOut || (r.exitCode !== null && r.exitCode !== 0) || r.isError) return "failed";
		return "success";
	}
	if (live !== undefined) {
		if (live.running) return "running";
		return live.exitCode === 0 ? "success" : "failed";
	}
	return "running";
}

export interface LiveFacts {
	executionId: string;
	lines: Array<{ stream: ShowshellStream; text: string }>;
	running: boolean;
	exitCode: number | null;
	status: ShowshellExecStatus | null;
	durationMs: number | null;
}

export interface BoundEntry extends ShellEntry {
	live?: LiveFacts;
}

/**
 * Bind live executions to entries by exact command match, FIFO in both orders
 * (ADR-3): each entry binds the first not-yet-used execution with the same
 * command; an execution may bind at most one entry. Deterministic given the
 * same inputs, so it is safe to recompute on every render.
 */
export function bindLive(entries: readonly ShellEntry[], executions: readonly { executionId: string; command: string; lines: Array<{ stream: ShowshellStream; text: string }>; running: boolean; exitCode: number | null; status: ShowshellExecStatus | null; durationMs: number | null }[]): BoundEntry[] {
	const used = new Set<string>();
	return entries.map((entry) => {
		const execution = executions.find((e) => !used.has(e.executionId) && e.command === entry.command);
		if (execution === undefined) return entry;
		used.add(execution.executionId);
		return {
			...entry,
			live: {
				executionId: execution.executionId,
				lines: execution.lines,
				running: execution.running,
				exitCode: execution.exitCode,
				status: execution.status,
				durationMs: execution.durationMs,
			},
		};
	});
}

export type TypeFilter = "all" | ShellKind;
export type StatusFilter = "all" | "success" | "failed";

export function filterEntries(entries: readonly BoundEntry[], type: TypeFilter, status: StatusFilter): BoundEntry[] {
	return entries.filter((entry) => {
		if (type !== "all" && entry.kind !== type) return false;
		if (status === "all") return true;
		const s = entryStatus(entry, entry.live);
		return s === status;
	});
}

/** Total output line count of an entry (for auto-collapse decisions). */
export function entryLineCount(entry: BoundEntry): number {
	if (entry.result !== undefined) return entry.result.stdout.length + entry.result.stderr.length;
	if (entry.live !== undefined) return entry.live.lines.length;
	return 0;
}

/** Long-output threshold (FR-205): beyond this the entry auto-collapses. */
export const COLLAPSE_LINE_THRESHOLD = 200;

/** Duration in seconds for an entry, preferring the live channel's exact value. */
export function entryDurationMs(entry: BoundEntry): number | null {
	if (entry.live?.durationMs !== null && entry.live?.durationMs !== undefined) return entry.live.durationMs;
	if (entry.result !== undefined) return entry.result.arrivedAt - entry.startedAt;
	return null;
}
