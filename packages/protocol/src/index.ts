/**
 * @dsh-showshell/protocol — shared wire contract for the dsh-showshell live
 * channel (ADR-2 message model). Pure types + small text helpers, no runtime
 * dependencies. Host packages (executor/server) import it at runtime; the
 * client (ui) imports it with `import type` only, so mounting the ui package
 * never requires this package at runtime.
 */

// ── wire messages (JSON-line framed over the WS channel) ────────────────────

/** Shell family of one execution. */
export type ShowshellShellKind = "pwsh" | "bash";

/** Output stream identity for one message. */
export type ShowshellStream = "stdout" | "stderr";

/**
 * Terminal state of one execution as seen by the live channel.
 * - success: process exited 0
 * - failed: process exited non-zero
 * - killed: process died from a signal or was terminated
 * - timeout: the executor's own timeout cut it short
 * - start-failed: the process never spawned (infrastructure error)
 */
export type ShowshellExecStatus =
  | "success"
  | "failed"
  | "killed"
  | "timeout"
  | "start-failed";

/** A process began (published as soon as the executor starts the run). */
export interface ShowshellExecStart {
  type: "exec-start";
  sessionId: string;
  /** Unique per execution: `sessionId` + a session-scoped counter. */
  executionId: string;
  /** Exact command text as passed to the shell (matches the tool-call's `arguments.command`). */
  command: string;
  shell: ShowshellShellKind;
  /** Effective working directory, when known. */
  workdir?: string;
  /** Epoch milliseconds when the run started. */
  time: number;
}

/**
 * One chunk of process output. The host splits output into lines (see
 * {@link chunkText}); `text` is always a single logical line (no newline
 * inside). `seq` is the per-execution line counter (1-based, ordered).
 */
export interface ShowshellOutput {
  type: "output";
  sessionId: string;
  executionId: string;
  stream: ShowshellStream;
  text: string;
  seq: number;
  time: number;
}

/** The run settled (published exactly once after exec-start). */
export interface ShowshellExecEnd {
  type: "exec-end";
  sessionId: string;
  executionId: string;
  exitCode: number | null;
  status: ShowshellExecStatus;
  durationMs: number;
  time: number;
}

export type ShowshellMessage = ShowshellExecStart | ShowshellOutput | ShowshellExecEnd;

// ── ANSI / control-sequence cleaning (ADR-5) ─────────────────────────────────

const CSI = /\x1b\[[0-9;:?]*[ -/]*[@-~]/g;
const OSC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const OTHER = /[\x00-\x08\x0b\x0c\x0e-\x1a\x1c-\x1f]/g;

/**
 * Strip ANSI escape sequences (SGR colours, cursor moves, erase, OSC title
 * sequences) plus stray C0 control bytes from a process-output chunk, keeping
 * line structure (LF/CR) intact. Deterministic and lossless for pure text:
 * stripping never joins or drops line breaks.
 */
export function stripAnsi(text: string): string {
  return text
    .replace(CSI, "")
    .replace(OSC, "")
    .replace(OTHER, "");
}

// ── line chunking (ADR-2: line-level push) ───────────────────────────────────

/**
 * Split raw output text into complete lines, keeping a trailing partial line
 * buffered for the next chunk. CR, LF, and CRLF each terminate a line (a lone
 * CR is how progress bars redraw in place; each frame becomes a line).
 *
 * Stateful: call once per incoming chunk with the same instance; retrieve the
 * final partial line with {@link flush}.
 */
export class LineBuffer {
  private buffer = "";
  private emitted = 0;

  /**
   * @param maxLinesPerChunk host-side safety cap: when a single chunk yields
   * more lines than this, only the last `maxLinesPerChunk` lines are returned
   * and the rest are dropped (spill-tail semantics, see security design).
   */
  constructor(private readonly maxLinesPerChunk = 500) {}

  /** Feed one chunk; returns complete lines (never ending with a newline). */
  push(chunk: string): string[] {
    const cleaned = stripAnsi(chunk);
    if (cleaned.length === 0) return [];
    const text = this.buffer + cleaned;
    this.buffer = "";
    const parts = text.split(/\r\n|\r|\n/);
    // The last part is either a trailing empty (text ended with a separator)
    // or a partial line — neither is complete.
    const complete = parts.slice(0, -1);
    this.buffer = /[\r\n]$/.test(text) ? "" : (parts[parts.length - 1] ?? "");
    const lines = complete;
    this.emitted += lines.length;
    if (lines.length > this.maxLinesPerChunk) {
      return lines.slice(lines.length - this.maxLinesPerChunk);
    }
    return lines;
  }

  /** Remaining buffered partial line, if any. Call once at process settle. */
  flush(): string[] {
    const tail = this.buffer;
    this.buffer = "";
    return tail.length > 0 ? [tail] : [];
  }
}
