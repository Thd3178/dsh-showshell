import { test } from "node:test";
import assert from "node:assert/strict";
import { LineBuffer } from "@dsh-showshell/protocol";
import type { ShowshellMessage, ShowshellOutput } from "@dsh-showshell/protocol";
import { ExecutionStream, finalOutput, nextExecutionId, startPump, statusOf } from "../stream.js";

class FakeReader {
	private readonly data: string;
	constructor(text: string) {
		this.data = text;
	}
	readFrom(fromByte: number): { text: string; nextOffset: number; lossy: boolean } {
		return { text: this.data.slice(fromByte), nextOffset: this.data.length, lossy: false };
	}
}

function collector() {
	const messages: ShowshellMessage[] = [];
	return {
		messages,
		publish: (m: ShowshellMessage) => messages.push(m),
	};
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("nextExecutionId is per-session incrementing", () => {
	const a1 = nextExecutionId("s-a");
	const a2 = nextExecutionId("s-a");
	const b1 = nextExecutionId("s-b");
	assert.equal(a1, "s-a:1");
	assert.equal(a2, "s-a:2");
	assert.equal(b1, "s-b:1");
});

test("ExecutionStream emits start, outputs, then end exactly once", () => {
	const c = collector();
	const stream = new ExecutionStream({
		publish: c.publish,
		sessionId: "s",
		executionId: "s:1",
		command: "echo hi",
		shell: "bash",
		workdir: "/app",
	});
	stream.start();
	stream.output("stdout", "hi");
	stream.output("stderr", "err");
	stream.end(0, "success", 12);
	stream.end(0, "success", 99); // second end is a no-op

	assert.equal(c.messages.length, 4);
	assert.deepEqual(c.messages[0], { type: "exec-start", sessionId: "s", executionId: "s:1", command: "echo hi", shell: "bash", workdir: "/app", time: stream.startTime });
	assert.equal((c.messages[1] as ShowshellOutput).seq, 1);
	assert.equal((c.messages[2] as ShowshellOutput).seq, 2);
	assert.equal(c.messages[3]!.type, "exec-end");
	assert.equal((c.messages[3] as { durationMs: number }).durationMs, 12);
});

test("a throwing publisher does not break the stream", () => {
	const stream = new ExecutionStream({ publish: () => { throw new Error("channel down"); }, sessionId: "s", executionId: "s:1", command: "x", shell: "pwsh" });
	stream.start();
	stream.output("stdout", "line");
	stream.end(0, "success", 1);
	assert.ok(true);
});

test("statusOf maps outcomes", () => {
	assert.equal(statusOf({ exitCode: 0, signal: null }, false, false), "success");
	assert.equal(statusOf({ exitCode: 1, signal: null }, false, false), "failed");
	assert.equal(statusOf({ exitCode: null, signal: "SIGTERM" }, false, false), "killed");
	assert.equal(statusOf({ exitCode: null, signal: null }, true, false), "timeout");
	assert.equal(statusOf({ exitCode: null, signal: null }, false, true), "killed");
	assert.equal(statusOf(undefined, false, false), "start-failed");
});

test("finalOutput projects a reader with truncation", () => {
	const out = finalOutput(new FakeReader("hello\nworld"));
	assert.deepEqual(out, { text: "hello\nworld", truncated: false });
	assert.deepEqual(finalOutput(undefined), { text: "", truncated: false });
});

test("pump streams lines split across chunks and strips ANSI", async () => {
	const c = collector();
	const stream = new ExecutionStream({ publish: c.publish, sessionId: "s", executionId: "s:1", command: "x", shell: "bash" });
	const stop = startPump(
		{ stdout: new FakeReader("line1\n\u001b[31mline2\u001b[0m\npartial"), stderr: new FakeReader("") },
		stream,
		{ pollMs: 5, linesPerSecond: 1000 },
	);
	await sleep(30);
	stop();
	const outputs = c.messages.filter((m): m is ShowshellOutput => m.type === "output");
	const texts = outputs.map((o) => o.text);
	assert.deepEqual(texts, ["line1", "line2", "partial"]);
});

test("pump keeps stdout and stderr separate", async () => {
	const c = collector();
	const stream = new ExecutionStream({ publish: c.publish, sessionId: "s", executionId: "s:1", command: "x", shell: "bash" });
	const stop = startPump(
		{ stdout: new FakeReader("out1\nout2\n"), stderr: new FakeReader("err1\n") },
		stream,
		{ pollMs: 5, linesPerSecond: 1000 },
	);
	await sleep(25);
	stop();
	const outputs = c.messages.filter((m): m is ShowshellOutput => m.type === "output");
	assert.deepEqual(outputs.map((o) => [o.stream, o.text]), [
		["stdout", "out1"],
		["stdout", "out2"],
		["stderr", "err1"],
	]);
});

test("pump throttles: over budget drops the oldest, keeps the tail", async () => {
	const c = collector();
	const stream = new ExecutionStream({ publish: c.publish, sessionId: "s", executionId: "s:1", command: "x", shell: "bash" });
	const stop = startPump(
		{ stdout: new FakeReader(Array.from({ length: 10 }, (_, i) => `line${i}`).join("\n") + "\n"), stderr: new FakeReader("") },
		stream,
		{ pollMs: 5, linesPerSecond: 4 },
	);
	await sleep(20);
	stop();
	const texts = c.messages.filter((m): m is ShowshellOutput => m.type === "output").map((o) => o.text);
	assert.ok(texts.length <= 6, `published ${texts.length} lines, expected ≤6`);
	assert.equal(texts[texts.length - 1], "line9", "the tail line survives");
});

test("pump stop flushes a trailing partial line", async () => {
	const c = collector();
	const stream = new ExecutionStream({ publish: c.publish, sessionId: "s", executionId: "s:1", command: "x", shell: "bash" });
	const stop = startPump({ stdout: new FakeReader("tail-without-newline"), stderr: new FakeReader("") }, stream, { pollMs: 5, linesPerSecond: 1000 });
	await sleep(15);
	stop();
	const texts = c.messages.filter((m): m is ShowshellOutput => m.type === "output").map((o) => o.text);
	assert.deepEqual(texts, ["tail-without-newline"]);
});

test("LineBuffer splits CR frames and CRLF", () => {
	const buf = new LineBuffer();
	const lines = buf.push("a\rb\r\nc\n");
	assert.deepEqual(lines, ["a", "b", "c"]);
	assert.deepEqual(buf.flush(), []);
});
