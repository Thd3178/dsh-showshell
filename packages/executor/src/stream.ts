/**
 * Streaming bypass (ADR-1): the run-side seam that interleaves live output
 * pumping with the official spawn/collect mechanics. Extracted so both the
 * pwsh and bash executor subclasses share one implementation and it stays
 * unit-testable without a Cordis runtime.
 */
import type { Context } from "@deepseek-ai/cordis";
import type { ShellExecSpec, ShellRunResult } from "@deepseek-ai/dsh-shell";
import type { CollectedOutput, SubprocessHandle, SubprocessOutcome, SubprocessOutputReader, SubprocessSpawnSpec } from "@deepseek-ai/dsh-subprocess";
import { deadline, timeoutOf } from "@deepseek-ai/dsh-timeout";
import { LineBuffer } from "@dsh-showshell/protocol";
import type { ShowshellExecStatus, ShowshellMessage, ShowshellShellKind, ShowshellStream } from "@dsh-showshell/protocol";

// ── execution identity (ADR-3) ───────────────────────────────────────────────

const counters = new Map<string, number>();

/** Session-scoped incrementing execution id: `<sessionId>:<n>`. */
export function nextExecutionId(sessionId: string): string {
	const next = (counters.get(sessionId) ?? 0) + 1;
	counters.set(sessionId, next);
	return `${sessionId}:${next}`;
}

// ── live stream wrapper ──────────────────────────────────────────────────────

/** Anything that can publish showshell messages (the executor's optional ctx.showshell). */
export interface ShowshellPublisher {
	publish(sessionId: string, message: ShowshellMessage): void;
}

export interface ExecutionStreamOptions {
	publish: (message: ShowshellMessage) => void;
	sessionId: string;
	executionId: string;
	command: string;
	shell: ShowshellShellKind;
	workdir?: string;
}

/** One execution's live-channel writer: exec-start → output* → exec-end. */
export class ExecutionStream {
	readonly startTime = Date.now();
	private lineSeq = 0;
	private ended = false;

	constructor(private readonly options: ExecutionStreamOptions) {}

	/** Publish exec-start (called once, after the process spawned). */
	start(): void {
		this.publish({
			type: "exec-start",
			sessionId: this.options.sessionId,
			executionId: this.options.executionId,
			command: this.options.command,
			shell: this.options.shell,
			...this.options.workdir === undefined ? {} : { workdir: this.options.workdir },
			time: this.startTime,
		});
	}

	/** Publish one output line (1-based per-execution seq). */
	output(stream: ShowshellStream, text: string): void {
		if (this.ended) return;
		this.publish({
			type: "output",
			sessionId: this.options.sessionId,
			executionId: this.options.executionId,
			stream,
			text,
			seq: ++this.lineSeq,
			time: Date.now(),
		});
	}

	/** Publish exec-end exactly once. */
	end(exitCode: number | null, status: ShowshellExecStatus, durationMs: number): void {
		if (this.ended) return;
		this.ended = true;
		this.publish({
			type: "exec-end",
			sessionId: this.options.sessionId,
			executionId: this.options.executionId,
			exitCode,
			status,
			durationMs,
			time: Date.now(),
		});
	}

	private publish(message: ShowshellMessage): void {
		try {
			this.options.publish(message);
		} catch {
			// Fire-and-forget: a failing channel must never affect the run.
		}
	}
}

// ── the pump: poll collect readers → split lines → throttle → publish ────────

export interface PumpSource {
	stdout: SubprocessOutputReader;
	stderr: SubprocessOutputReader;
}

export interface PumpOptions {
	/** Reader poll interval (default 50ms → ~20Hz). */
	pollMs?: number;
	/** Host-side line cap per second (default 200; excess drops the oldest, keeps the tail). */
	linesPerSecond?: number;
}

/**
 * Start pumping one execution's collected output into the live stream.
 * @returns the stop function: final-flushes buffered partial lines and
 * releases the timer. Idempotent.
 */
export function startPump(source: PumpSource, stream: ExecutionStream, options: PumpOptions = {}): () => void {
	const pollMs = options.pollMs ?? 50;
	const linesPerSecond = options.linesPerSecond ?? 200;
	const stdoutBuffer = new LineBuffer();
	const stderrBuffer = new LineBuffer();
	let outOffset = 0;
	let errOffset = 0;
	let stopped = false;
	const pending: Array<{ stream: ShowshellStream; text: string }> = [];
	const sentAt: number[] = [];

	const flush = () => {
		if (pending.length === 0) return;
		const now = Date.now();
		while (sentAt.length > 0 && now - sentAt[0]! > 1000) sentAt.shift();
		const budget = Math.max(0, linesPerSecond - sentAt.length);
		// Always copy: the queue is cleared below, and the slice must survive it.
		const lines = pending.length > budget ? pending.slice(pending.length - budget) : pending.slice();
		pending.length = 0;
		for (const line of lines) {
			stream.output(line.stream, line.text);
			sentAt.push(Date.now());
		}
	};

	const read = () => {
		if (stopped) return;
		try {
			const out = source.stdout.readFrom(outOffset);
			outOffset = out.nextOffset;
			for (const text of stdoutBuffer.push(out.text)) pending.push({ stream: "stdout", text });
			const err = source.stderr.readFrom(errOffset);
			errOffset = err.nextOffset;
			for (const text of stderrBuffer.push(err.text)) pending.push({ stream: "stderr", text });
		} catch {
			// Readers may be sealed mid-teardown; ignore and flush what we have.
		}
		flush();
	};

	read();
	const timer = setInterval(read, pollMs);

	let stoppedOnce = false;
	return () => {
		if (stoppedOnce) return;
		stoppedOnce = true;
		stopped = true;
		clearInterval(timer);
		try {
			for (const text of stdoutBuffer.flush()) pending.push({ stream: "stdout", text });
			for (const text of stderrBuffer.flush()) pending.push({ stream: "stderr", text });
		} catch {
			// ignore
		}
		flush();
	};
}

// ── result assembly (official semantics) ─────────────────────────────────────

/** Project a settled collect reader exactly like the official executors. */
export function finalOutput(reader: SubprocessOutputReader | undefined): CollectedOutput {
	if (reader === undefined) return { text: "", truncated: false };
	const read = reader.readFrom(0);
	return {
		text: read.text,
		truncated: read.lossy,
		...read.spillPath !== undefined ? { spillPath: read.spillPath } : {},
	};
}

// ── the shared runArgv body ──────────────────────────────────────────────────

/** What the two executor subclasses expose to the shared streaming run. */
export interface StreamingExecutorHost {
	ctx: Context;
	config: { maxOutputBytes: number; maxSpillBytes: number; graceMs: number };
	envOverrides: Readonly<Record<string, string>>;
	shellKind: ShowshellShellKind;
}

/** The official spawn spec shape, reproduced from dsh-pwsh-local/dsh-bash-local. */
export function buildSpawnSpec(
	host: StreamingExecutorHost,
	spec: ShellExecSpec,
	argv: readonly string[],
	stdoutMaxBytes: number,
	signal: AbortSignal | undefined,
): SubprocessSpawnSpec {
	const collect = (maxBytes: number) => ({ maxBytes, spill: { maxBytes: host.config.maxSpillBytes } });
	return {
		argv: [...argv],
		cwd: spec.workdir,
		stdio: {
			stdin: spec.stdin !== undefined ? { data: spec.stdin } : "ignore",
			stdout: collect(stdoutMaxBytes),
			stderr: collect(host.config.maxOutputBytes),
		},
		graceMs: host.config.graceMs,
		signal,
		env: { ...host.envOverrides, ...spec.env, ...spec.dshEnv },
	};
}

/** The outcome → live-channel terminal status. */
export function statusOf(outcome: SubprocessOutcome | undefined, timedOut: boolean, aborted: boolean): ShowshellExecStatus {
	if (outcome === undefined) return "start-failed";
	if (timedOut) return "timeout";
	if (outcome.signal !== null || aborted) return "killed";
	return outcome.exitCode === 0 ? "success" : "failed";
}

/**
 * The overridden `runArgv` body: spawn with the official spec, pump output
 * into the live stream (when a showshell service and session are present),
 * await settle, publish exec-end, and return the official ShellRunResult.
 * The result is never altered by the bypass (NFR-01).
 */
export async function runStreamingArgv(host: StreamingExecutorHost, spec: ShellExecSpec, argv: readonly string[], stdoutMaxBytes: number): Promise<ShellRunResult> {
	const deadlineHandle = deadline(spec.signal, spec.timeoutMs, "BASH_TIMEOUT");
	try {
		const handle = host.ctx.subprocess.spawn(
			buildSpawnSpec(host, spec, argv, stdoutMaxBytes, deadlineHandle.signal),
		);
		const stream = beginStream(host, spec);
		const stopPump = startPump({ stdout: handle.collected.stdout!, stderr: handle.collected.stderr! }, stream);
		let outcome: SubprocessOutcome | undefined;
		let failure: unknown;
		try {
			outcome = await handle.done;
		} catch (error) {
			failure = error;
		}
		stopPump();
		const timedOut = timeoutOf(deadlineHandle.signal, "BASH_TIMEOUT") !== undefined;
		const aborted = deadlineHandle.signal.aborted && !timedOut;
		finishStream(stream, outcome, timedOut, aborted);
		if (failure !== undefined) throw failure;
		return {
			...(outcome as SubprocessOutcome),
			timedOut,
			aborted,
			timeoutMs: spec.timeoutMs,
			stdout: finalOutput(handle.collected.stdout),
			stderr: finalOutput(handle.collected.stderr),
		};
	} finally {
		// Dispose the fused deadline timer exactly like the official executor.
		(deadlineHandle as unknown as { [Symbol.dispose](): void })[Symbol.dispose]?.();
	}
}

function beginStream(host: StreamingExecutorHost, spec: ShellExecSpec): ExecutionStream {
	const showshell = host.ctx.get("showshell") as ShowshellPublisher | undefined;
	const sessionId = spec.dshEnv?.DSH_SESSION_ID;
	if (showshell === undefined || sessionId === undefined) {
		// No live channel (server not mounted) or no session context: the run
		// still proceeds — pure replay (A) mode.
		return new ExecutionStream({ publish: () => {}, sessionId: sessionId ?? "unknown", executionId: "none", command: spec.command, shell: host.shellKind });
	}
	const stream = new ExecutionStream({
		publish: (message) => showshell.publish(sessionId, message),
		sessionId,
		executionId: nextExecutionId(sessionId),
		command: spec.command,
		shell: host.shellKind,
		workdir: spec.workdir,
	});
	stream.start();
	return stream;
}

function finishStream(stream: ExecutionStream, outcome: SubprocessOutcome | undefined, timedOut: boolean, aborted: boolean): void {
	stream.end(outcome?.exitCode ?? null, statusOf(outcome, timedOut, aborted), Date.now() - stream.startTime);
}
