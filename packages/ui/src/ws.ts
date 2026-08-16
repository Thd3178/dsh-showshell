/**
 * Showshell WS client: opens `/api/showshell/events?sessionId=...` (loopback,
 * downlink-only), feeds parsed messages into the session's LiveStore, and
 * reconnects with capped backoff while the owning view is mounted.
 */
import type { ShowshellMessage } from "@dsh-showshell/protocol";
import type { LiveStore } from "./live.js";
import { showshellWsUrl } from "./live.js";

export function connectShowshell(sessionId: string, store: LiveStore): () => void {
	let socket: WebSocket | null = null;
	let closed = false;
	let retryTimer: number | undefined;
	let attempts = 0;

	const scheduleRetry = () => {
		if (closed || retryTimer !== undefined) return;
		attempts += 1;
		const delay = Math.min(1000 * attempts, 10000);
		retryTimer = window.setTimeout(() => {
			retryTimer = undefined;
			open();
		}, delay);
	};

	const open = () => {
		if (closed) return;
		let ws: WebSocket;
		try {
			ws = new WebSocket(showshellWsUrl(sessionId));
		} catch {
			scheduleRetry();
			return;
		}
		socket = ws;
		ws.onopen = () => {
			attempts = 0;
		};
		ws.onmessage = (event) => {
			try {
				const message = JSON.parse(String(event.data)) as ShowshellMessage;
				store.handleMessage(message);
			} catch {
				// malformed frame — ignore
			}
		};
		ws.onerror = () => {
			ws.close();
		};
		ws.onclose = () => {
			if (socket === ws) socket = null;
			if (!closed) scheduleRetry();
		};
	};

	open();

	return () => {
		closed = true;
		if (retryTimer !== undefined) window.clearTimeout(retryTimer);
		if (socket !== null) socket.close();
		socket = null;
	};
}
