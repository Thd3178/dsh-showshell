/**
 * Pure in-memory publish/subscribe bus for the showshell live channel. No ws,
 * no cordis — fully unit-testable. Owns per-session listener fan-out, a
 * bounded per-session replay ring (late-joining browsers resume), and a
 * bus-wide monotonic seq used to dedupe live-vs-replay delivery.
 */
import { stripAnsi } from "@dsh-showshell/protocol";
import type { ShowshellMessage, ShowshellOutput } from "@dsh-showshell/protocol";

/** A subscriber receives each published message with its bus seq. */
export type ShowshellListener = (message: ShowshellMessage, seq: number) => void;

interface Replayed {
	seq: number;
	message: ShowshellMessage;
}

export class ShowshellBus {
	private readonly listeners = new Map<string, Set<ShowshellListener>>();
	private readonly replay = new Map<string, Replayed[]>();
	private seq = 0;

	/**
	 * @param maxReplayPerSession - messages retained per session for late
	 * joiners. The ring keeps the most recent messages (spill-tail semantics).
	 */
	constructor(private readonly maxReplayPerSession = 500) {}

	/** Subscribe to one session's stream. Returns the disposer. */
	subscribe(sessionId: string, listener: ShowshellListener): () => void {
		let set = this.listeners.get(sessionId);
		if (set === undefined) {
			set = new Set();
			this.listeners.set(sessionId, set);
		}
		set.add(listener);
		let disposed = false;
		return () => {
			if (disposed) return;
			disposed = true;
			set!.delete(listener);
			if (set!.size === 0) this.listeners.delete(sessionId);
		};
	}

	/**
	 * Publish one message to a session. `output` text passes an ANSI strip
	 * (defense in depth — the executor already cleans, but the server is the
	 * channel boundary). Messages are appended to the replay ring and fanned
	 * out to live listeners.
	 * @returns the assigned bus seq.
	 */
	publish(sessionId: string, message: ShowshellMessage): number {
		if (message.type === "output") {
			message = { ...message, text: stripAnsi(message.text) } as ShowshellOutput;
		}
		const seq = ++this.seq;
		const set = this.listeners.get(sessionId);
		if (set !== undefined) {
			for (const listener of set) {
				try {
					listener(message, seq);
				} catch {
					// A failing subscriber must not break the channel.
				}
			}
		}
		let ring = this.replay.get(sessionId);
		if (ring === undefined) {
			ring = [];
			this.replay.set(sessionId, ring);
		}
		ring.push({ seq, message });
		if (ring.length > this.maxReplayPerSession) ring.splice(0, ring.length - this.maxReplayPerSession);
		return seq;
	}

	/** Messages published after `sinceSeq` (exclusive), oldest first. */
	replaySince(sessionId: string, sinceSeq: number): ShowshellMessage[] {
		const ring = this.replay.get(sessionId);
		if (ring === undefined) return [];
		const out: ShowshellMessage[] = [];
		for (const entry of ring) {
			if (entry.seq > sinceSeq) out.push(entry.message);
		}
		return out;
	}

	/** Drop a session's retained replay (used when a session ends). */
	clear(sessionId: string): void {
		this.replay.delete(sessionId);
		this.listeners.delete(sessionId);
	}
}
