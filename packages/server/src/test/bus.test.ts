import { test } from "node:test";
import assert from "node:assert/strict";
import { ShowshellBus } from "../bus.js";
import type { ShowshellMessage, ShowshellOutput } from "@dsh-showshell/protocol";

function start(sessionId: string, command = "npm install"): ShowshellMessage {
	return { type: "exec-start", sessionId, executionId: `${sessionId}:1`, command, shell: "pwsh", workdir: "D:\\app", time: 1 };
}

function output(sessionId: string, executionId: string, text: string, stream: "stdout" | "stderr" = "stdout"): ShowshellMessage {
	return { type: "output", sessionId, executionId, stream, text, seq: 1, time: 2 };
}

function end(sessionId: string, executionId: string, exitCode: number): ShowshellMessage {
	return { type: "exec-end", sessionId, executionId, exitCode, status: exitCode === 0 ? "success" : "failed", durationMs: 100, time: 3 };
}

test("publish fans out to that session's listeners only", () => {
	const bus = new ShowshellBus();
	const receivedA: ShowshellMessage[] = [];
	const receivedB: ShowshellMessage[] = [];
	bus.subscribe("session-a", (m) => receivedA.push(m));
	bus.subscribe("session-b", (m) => receivedB.push(m));

	bus.publish("session-a", start("session-a"));
	bus.publish("session-b", start("session-b"));
	bus.publish("session-a", end("session-a", "session-a:1", 0));

	assert.equal(receivedA.length, 2);
	assert.equal(receivedB.length, 1);
	assert.equal(receivedA[1]!.type, "exec-end");
});

test("subscribe disposer stops delivery", () => {
	const bus = new ShowshellBus();
	const received: ShowshellMessage[] = [];
	const detach = bus.subscribe("s", (m) => received.push(m));
	bus.publish("s", start("s"));
	detach();
	bus.publish("s", output("s", "s:1", "line"));
	assert.equal(received.length, 1);
});

test("replay ring returns messages published before subscription", () => {
	const bus = new ShowshellBus();
	bus.publish("s", start("s"));
	bus.publish("s", output("s", "s:1", "line1"));

	const received: ShowshellMessage[] = [];
	bus.subscribe("s", (m) => received.push(m));
	// Replay for a subscriber that has seen nothing yet (sinceSeq -1):
	const replay = bus.replaySince("s", -1);
	assert.equal(replay.length, 2);
	assert.equal(replay[1]!.type, "output");

	// Late joiner: replay after having consumed seq 1 live.
	const sinceOne = bus.replaySince("s", 1);
	assert.equal(sinceOne.length, 1);
	assert.equal((sinceOne[0] as ShowshellOutput).text, "line1");
});

test("replay ring is bounded and keeps the tail", () => {
	const bus = new ShowshellBus(3);
	for (let i = 0; i < 5; i++) bus.publish("s", output("s", "s:1", `line${i}`));
	const replay = bus.replaySince("s", -1);
	assert.equal(replay.length, 3);
	assert.equal((replay[0] as ShowshellOutput).text, "line2");
	assert.equal((replay[2] as ShowshellOutput).text, "line4");
});

test("bus seq is monotonic and replaySince is exclusive", () => {
	const bus = new ShowshellBus();
	const seq1 = bus.publish("s", start("s"));
	const seq2 = bus.publish("s", output("s", "s:1", "x"));
	assert.ok(seq2 > seq1);
	assert.equal(bus.replaySince("s", seq1).length, 1);
	assert.equal(bus.replaySince("s", seq2).length, 0);
});

test("output text is ANSI-stripped at the channel boundary", () => {
	const bus = new ShowshellBus();
	const received: ShowshellMessage[] = [];
	bus.subscribe("s", (m) => received.push(m));
	bus.publish("s", output("s", "s:1", "\u001b[31mred\u001b[0m\nplain"));
	const out = received[0] as ShowshellOutput;
	assert.equal(out.text, "red\nplain");
});

test("a throwing subscriber does not break the channel", () => {
	const bus = new ShowshellBus();
	bus.subscribe("s", () => {
		throw new Error("boom");
	});
	const received: ShowshellMessage[] = [];
	bus.subscribe("s", (m) => received.push(m));
	bus.publish("s", start("s"));
	assert.equal(received.length, 1);
});
