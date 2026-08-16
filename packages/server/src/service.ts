/**
 * The `ctx.showshell` service: publish/subscribe bus plus the loopback
 * WebSocket channel `/api/showshell/events` (ADR-2). The executor publishes
 * into the bus; browsers subscribe through the WS upgrade, one session per
 * connection, with a bounded replay ring so a late-joining tab resumes the
 * current execution.
 */
import { Context, Service } from "@deepseek-ai/cordis";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import WebSocket, { WebSocketServer } from "ws";
// Loads the `Context.webServer` module augmentation from dsh-host-webserver.
import type {} from "@deepseek-ai/dsh-host-webserver";
import type { ShowshellMessage } from "@dsh-showshell/protocol";
import { ShowshellBus } from "./bus.js";
import type { ShowshellListener } from "./bus.js";
import { isTrustedApiRequest, rejectUpgrade } from "./trust.js";

export interface ShowshellServiceConfig {
	/** WS upgrade path (default `/api/showshell/events`). */
	path?: string;
	/** Replay messages retained per session for late joiners (default 500). */
	replayLines?: number;
	/** Extra LAN authorities served beyond loopback (bare `host` / `host:port`). */
	trustedHosts?: string[];
}

const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

export class ShowshellService extends Service {
	static inject = ["webServer", "sessions"] as const;

	private readonly bus: ShowshellBus;
	private readonly wss = new WebSocketServer({ noServer: true });
	private readonly path: string;
	private readonly trustedHosts: readonly string[];

	constructor(ctx: Context, config: ShowshellServiceConfig = {}) {
		super(ctx, "showshell");
		this.path = config.path ?? "/api/showshell/events";
		this.trustedHosts = config.trustedHosts ?? [];
		this.bus = new ShowshellBus(config.replayLines ?? 500);

		ctx.effect(
			() =>
				ctx.webServer.registerUpgrade({
					path: this.path,
					handler: (req, socket, head) => this.handleUpgrade(req, socket, head),
				}),
			"showshell-server: upgrade route",
		);
		// A plain (non-upgrade) GET on the channel answers 426 like the official
		// downlinks, instead of falling through to the /api proxy bridge.
		ctx.effect(
			() =>
				ctx.webServer.register({
					kind: "exact",
					path: this.path,
					handler: (_req, res) => {
						res.writeHead(426, { connection: "Upgrade", upgrade: "websocket" });
						res.end();
					},
				}),
			"showshell-server: upgrade-required route",
		);
		ctx.effect(
			() => () => {
				for (const socket of this.wss.clients) socket.terminate();
				this.wss.close();
			},
			"showshell-server: websocket teardown",
		);
	}

	/** Publish one message to a session's live stream (called by the executor). */
	publish(sessionId: string, message: ShowshellMessage): void {
		this.bus.publish(sessionId, message);
	}

	/** Subscribe a generic listener to one session's stream. Returns the disposer. */
	subscribe(sessionId: string, listener: ShowshellListener): () => void {
		return this.bus.subscribe(sessionId, listener);
	}

	private handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
		if (!isTrustedApiRequest(req, this.trustedHosts)) {
			rejectUpgrade(socket);
			return;
		}
		const url = new URL(req.url ?? "/", "http://localhost");
		const sessionId = url.searchParams.get("sessionId");
		if (sessionId === null || !this.isValidSession(sessionId)) {
			rejectUpgrade(socket);
			return;
		}
		this.wss.handleUpgrade(req, socket, head, (websocket) => {
			this.attach(sessionId, websocket);
		});
	}

	private isValidSession(sessionId: string): boolean {
		if (sessionId.length === 0 || sessionId.length > 256 || !SESSION_ID_PATTERN.test(sessionId)) return false;
		// `sessions` is a hard inject; refuse unknown session ids (defense in
		// depth — the browser only ever knows its own id, and the fence already
		// pinned the connection to loopback/trusted hosts).
		const store = this.ctx.get("sessions") as { get(id: string): unknown } | undefined;
		return store === undefined || store.get(sessionId) !== undefined;
	}

	private attach(sessionId: string, websocket: WebSocket): void {
		websocket.on("message", () => websocket.close(1008, "downlink only"));
		websocket.on("error", () => websocket.terminate());
		let lastSeq = -1;
		const detach = this.bus.subscribe(sessionId, (message, seq) => {
			lastSeq = seq;
			this.send(websocket, message);
		});
		websocket.on("close", () => detach());
		// Replay retained messages published before this socket subscribed.
		// Live delivery advances `lastSeq` first, so nothing is duplicated.
		for (const message of this.bus.replaySince(sessionId, lastSeq)) {
			this.send(websocket, message);
		}
	}

	private send(websocket: WebSocket, message: ShowshellMessage): void {
		if (websocket.readyState === WebSocket.OPEN) {
			websocket.send(JSON.stringify(message));
		}
	}
}

export default ShowshellService;
