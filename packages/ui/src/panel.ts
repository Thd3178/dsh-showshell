/**
 * Terminal panel shared state + current-session following.
 *
 * The toggle button (session-scope header action) and the overlay panel
 * (root-scope `shell.overlay` entry) live in different scopes, so they
 * communicate through module-level stores: `terminalPanel` (open/closed) and
 * `followedSession` (the current session's face + snapshot, maintained by
 * {@link startSessionFollow}).
 */
import type { Context } from "@deepseek-ai/cordis";
import type { ConversationSnapshot, SessionFace, SessionId } from "@deepseek-ai/dsh-client-runtime/client";

// ── panel open/closed ────────────────────────────────────────────────────────

export interface TerminalPanelState {
	open: boolean;
}

export class TerminalPanelStore {
	private state: TerminalPanelState = { open: false };
	private readonly listeners = new Set<() => void>();

	toggle(): void {
		this.setState({ open: !this.state.open });
	}

	close(): void {
		if (this.state.open) this.setState({ open: false });
	}

	getSnapshot(): TerminalPanelState {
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

	private setState(state: TerminalPanelState): void {
		this.state = state;
		for (const listener of this.listeners) {
			try {
				listener();
			} catch {
				// ignore
			}
		}
	}
}

export const terminalPanel = new TerminalPanelStore();

// ── followed (current/latest) session ────────────────────────────────────────

export interface FollowedSession {
	id: SessionId;
	face: SessionFace;
	snapshot: ConversationSnapshot;
}

export class FollowedSessionStore {
	private state: FollowedSession | undefined;
	private readonly listeners = new Set<() => void>();

	set(state: FollowedSession | undefined): void {
		this.state = state;
		for (const listener of this.listeners) {
			try {
				listener();
			} catch {
				// ignore
			}
		}
	}

	getSnapshot(): FollowedSession | undefined {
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

export const followedSession = new FollowedSessionStore();

/**
 * Follow the staged (current) session — the "latest" session the user is
 * working in. On session switch the followed face + snapshot update, so the
 * terminal panel always shows the active session's transcript and re-scrolls
 * to its latest output. Returns the disposer (call inside ctx.effect).
 */
export function startSessionFollow(ctx: Context): () => void {
	let face: SessionFace | undefined;
	let faceUnsub: (() => void) | undefined;
	let disposed = false;

	const update = () => {
		if (disposed) return;
		const id = ctx.sessions.list.getSnapshot().current;
		if (id !== undefined && face !== undefined) {
			followedSession.set({ id, face, snapshot: face.getSnapshot() });
		} else {
			followedSession.set(undefined);
		}
	};

	const resolve = () => {
		if (disposed) return;
		const id = ctx.sessions.list.getSnapshot().current;
		const next = id === undefined ? undefined : ctx.sessions.binding(id)?.session;
		if (next !== face) {
			if (faceUnsub !== undefined) faceUnsub();
			faceUnsub = undefined;
			face = next;
			if (face !== undefined) faceUnsub = face.subscribe(update);
		}
		update();
	};

	const listUnsub = ctx.sessions.list.subscribe(resolve);
	resolve();

	return () => {
		disposed = true;
		listUnsub();
		if (faceUnsub !== undefined) faceUnsub();
		followedSession.set(undefined);
	};
}
