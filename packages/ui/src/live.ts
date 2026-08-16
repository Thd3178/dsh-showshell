/**
 * Per-session live overlay store: holds executions streamed over the showshell
 * WS channel (exec-start / output / exec-end) and exposes an immutable,
 * subscribable snapshot for the Shell view. Independent of the conversation
 * event pipeline — the two are merged in the component via {@link bindLive}.
 */
import type { ShowshellMessage, ShowshellStream } from "@dsh-showshell/protocol";

export interface LiveLine {
	stream: ShowshellStream;
	text: string;
}

export interface LiveExecution {
	executionId: string;
	command: string;
	lines: LiveLine[];
	running: boolean;
	exitCode: number | null;
	status: "success" | "failed" | "killed" | "timeout" | "start-failed" | null;
	durationMs: number | null;
	startedAt: number;
	endedAt: number | null;
}

export interface LiveSessionState {
	executions: LiveExecution[];
}

export const MAX_EXECUTIONS_PER_SESSION = 500;
export const MAX_LINES_PER_EXECUTION = 5000;

export class LiveStore {
	private state: LiveSessionState = { executions: [] };
	private readonly listeners = new Set<() => void>();

	handleMessage(message: ShowshellMessage): void {
		switch (message.type) {
			case "exec-start":
				this.addExecution(message);
				break;
			case "output":
				this.appendOutput(message);
				break;
			case "exec-end":
				this.endExecution(message);
				break;
		}
	}

	private addExecution(message: Extract<ShowshellMessage, { type: "exec-start" }>): void {
		const execution: LiveExecution = {
			executionId: message.executionId,
			command: message.command,
			lines: [],
			running: true,
			exitCode: null,
			status: null,
			durationMs: null,
			startedAt: message.time,
			endedAt: null,
		};
		let executions = [...this.state.executions, execution];
		if (executions.length > MAX_EXECUTIONS_PER_SESSION) {
			executions = executions.slice(executions.length - MAX_EXECUTIONS_PER_SESSION);
		}
		this.setState({ executions });
	}

	private appendOutput(message: Extract<ShowshellMessage, { type: "output" }>): void {
		const { executions } = this.state;
		const index = executions.findIndex((e) => e.executionId === message.executionId);
		if (index < 0) return;
		const execution = executions[index]!;
		let lines = [...execution.lines, { stream: message.stream, text: message.text }];
		if (lines.length > MAX_LINES_PER_EXECUTION) {
			lines = lines.slice(lines.length - MAX_LINES_PER_EXECUTION);
		}
		const next = [...executions];
		next[index] = { ...execution, lines };
		this.setState({ executions: next });
	}

	private endExecution(message: Extract<ShowshellMessage, { type: "exec-end" }>): void {
		const { executions } = this.state;
		const index = executions.findIndex((e) => e.executionId === message.executionId);
		if (index < 0) return;
		const execution = executions[index]!;
		const next = [...executions];
		next[index] = {
			...execution,
			running: false,
			exitCode: message.exitCode,
			status: message.status,
			durationMs: message.durationMs,
			endedAt: message.time,
		};
		this.setState({ executions: next });
	}

	private setState(state: LiveSessionState): void {
		this.state = state;
		for (const listener of this.listeners) {
			try {
				listener();
			} catch {
				// a failing listener must not break the store
			}
		}
	}

	/** Immutable snapshot for useSyncExternalStore. */
	getSnapshot(): LiveSessionState {
		return this.state;
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		let disposed = false;
		return () => {
			if (disposed) return;
			disposed = true;
			this.listeners.delete(listener);
		};
	}
}

// ── per-session registry ─────────────────────────────────────────────────────

const stores = new Map<string, LiveStore>();

export function getLiveStore(sessionId: string): LiveStore {
	let store = stores.get(sessionId);
	if (store === undefined) {
		store = new LiveStore();
		stores.set(sessionId, store);
	}
	return store;
}

/** Drop stores for sessions that are no longer listed (bounded memory). */
export function pruneLiveStores(known: Iterable<string>): void {
	const knownSet = new Set(known);
	for (const key of stores.keys()) {
		if (!knownSet.has(key)) stores.delete(key);
	}
}

/** Session-id of the showshell WS endpoint for one session. */
export function showshellWsUrl(sessionId: string): string {
	const base = `${window.location.protocol}//${window.location.host}`;
	return `${base}/api/showshell/events?sessionId=${encodeURIComponent(sessionId)}`;
}
