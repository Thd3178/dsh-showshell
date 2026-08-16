/**
 * Engine wiring for the Shell view: one event Definition (tool/call +
 * tool/result lifecycle) and one per-session view builder. The engine feeds
 * both replay and live events through the same pipeline, so history rebuild
 * (FR-401) and live appends (FR-402) share one code path.
 */
import type {
	ConversationNodeContext,
	ConversationNodeDefinition,
	ConversationViewBuilder,
	ConversationViewDefinition,
	ConversationViewNode,
	ConversationMatch,
} from "@deepseek-ai/dsh-client-runtime/client";
import type { SessionEvent } from "@deepseek-ai/dsh-session/types";
import {
	parseResultText,
	parseToolCall,
	parseToolResult,
} from "./model.js";
import type { ShellEntry, ShellKind } from "./model.js";

// ── the Definition's state ───────────────────────────────────────────────────

export interface ShellNodeState {
	callId: string;
	kind: ShellKind;
	command: string;
	workdir?: string;
	time: number;
	seq: number;
	result?: {
		text: string;
		isError: boolean;
		error?: { name: string; code: string };
		time: number;
		seq: number;
	};
}

// ── the event Definition ─────────────────────────────────────────────────────

export const shellToolDefinition: ConversationNodeDefinition<ShellNodeState> = {
	kind: "showshell-tool",
	target: "shell",

	match: (event: SessionEvent): { id: string; role: "start" | "update" } | null => {
		const call = parseToolCall(event as Parameters<typeof parseToolCall>[0]);
		if (call !== null) return { id: call.callId, role: "start" };
		if (event.type === "tool/result") {
			const callId = event.data.message?.source?.callId;
			if (typeof callId === "string") return { id: callId, role: "update" };
		}
		return null;
	},

	start: (context: ConversationNodeContext<ShellNodeState>, match: ConversationMatch): ShellNodeState => {
		const call = parseToolCall(match.event as Parameters<typeof parseToolCall>[0]);
		if (call === null) {
			// Only a matched tool/call can start this Context.
			return { callId: context.id, kind: "bash", command: "", time: match.event.time, seq: match.event.seq };
		}
		return {
			callId: call.callId,
			kind: call.kind,
			command: call.command,
			...call.workdir === undefined ? {} : { workdir: call.workdir },
			time: call.time,
			seq: call.seq,
		};
	},

	update: (context: ConversationNodeContext<ShellNodeState> & { readonly state: ShellNodeState }, match: ConversationMatch): ShellNodeState => {
		if (context.state === undefined || match.event.type !== "tool/result") return context.state;
		const result = parseToolResult(match.event as Parameters<typeof parseToolResult>[0]);
		if (result === null) return context.state;
		return {
			...context.state,
			result: {
				text: result.text,
				isError: result.isError,
				...result.error === undefined ? {} : { error: result.error },
				time: result.time,
				seq: result.seq,
			},
		};
	},

	buildViewNode: (context: ConversationNodeContext<ShellNodeState>): ConversationViewNode | null => {
		if (context.state === undefined || context.state.command.length === 0) return null;
		return {
			key: context.key,
			kind: context.kind,
			id: context.id,
			target: "shell",
			data: context.state,
		};
	},
};

// ── the per-session view builder ─────────────────────────────────────────────

export interface ShellViewSnapshot {
	entries: ShellEntry[];
}

export const EMPTY_SHELL_SNAPSHOT: ShellViewSnapshot = { entries: [] };

function entryFromNode(node: ConversationViewNode): ShellEntry | null {
	const state = node.data as ShellNodeState | undefined;
	if (state === undefined || state.command.length === 0) return null;
	return {
		callId: state.callId,
		kind: state.kind,
		command: state.command,
		...state.workdir === undefined ? {} : { workdir: state.workdir },
		startedAt: state.time,
		seq: state.seq,
		...state.result === undefined
			? {}
			: {
					result: {
						...parseResultText(state.result.text),
						isError: state.result.isError,
						...state.result.error === undefined ? {} : { error: state.result.error },
						arrivedAt: state.result.time,
					},
				},
	};
}

export class ShellViewBuilder implements ConversationViewBuilder<ConversationViewNode, ShellViewSnapshot> {
	readonly empty: ShellViewSnapshot = EMPTY_SHELL_SNAPSHOT;
	private entries: ShellEntry[] = [];

	replace(input: { nodes: readonly ConversationViewNode[]; timeline: unknown }): ShellViewSnapshot {
		this.entries = input.nodes
			.map(entryFromNode)
			.filter((entry): entry is ShellEntry => entry !== null)
			.sort((a, b) => a.seq - b.seq);
		return this.snapshot();
	}

	apply(input: { upserts: readonly ConversationViewNode[]; timeline: unknown }): ShellViewSnapshot {
		let next: ShellEntry[] | null = null;
		for (const node of input.upserts) {
			const entry = entryFromNode(node);
			if (entry === null) continue;
			const snapshot: ShellEntry[] = next ?? this.entries;
			const index = snapshot.findIndex((e) => e.callId === entry.callId);
			if (index >= 0) {
				const updated: ShellEntry[] = [...snapshot];
				updated[index] = entry;
				next = updated;
			} else {
				next = [...snapshot, entry].sort((a, b) => a.seq - b.seq);
			}
		}
		if (next !== null) this.entries = next;
		return this.snapshot();
	}

	snapshot(): ShellViewSnapshot {
		return { entries: this.entries };
	}
}

export const shellViewDefinition: ConversationViewDefinition<ConversationViewNode, ShellViewSnapshot> = {
	target: "shell",
	create: () => new ShellViewBuilder(),
};
