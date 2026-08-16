import { test } from "node:test";
import assert from "node:assert/strict";
import {
	bindLive,
	entryStatus,
	filterEntries,
	parseResultText,
	parseToolCall,
	parseToolResult,
} from "../model.js";

// ── tool/call parsing ────────────────────────────────────────────────────────

test("parseToolCall accepts pwsh/bash with a command", () => {
	const call = parseToolCall({
		type: "tool/call",
		data: { callId: "call_1", name: "pwsh", arguments: JSON.stringify({ command: "Get-ChildItem", workdir: "D:\\app" }) },
		time: 100,
		seq: 5,
	});
	assert.deepEqual(call, { callId: "call_1", kind: "pwsh", command: "Get-ChildItem", workdir: "D:\\app", time: 100, seq: 5 });
});

test("parseToolCall rejects non-shell tools and malformed args", () => {
	assert.equal(parseToolCall({ type: "tool/call", data: { callId: "1", name: "read", arguments: "{}" }, time: 0, seq: 0 }), null);
	assert.equal(parseToolCall({ type: "tool/call", data: { callId: "1", name: "pwsh", arguments: "not-json" }, time: 0, seq: 0 }), null);
	assert.equal(parseToolCall({ type: "tool/call", data: { callId: "1", name: "pwsh", arguments: JSON.stringify({}) }, time: 0, seq: 0 }), null);
	assert.equal(parseToolCall({ type: "tool/call", data: { callId: "1", name: "pwsh", arguments: JSON.stringify({ command: "" }) }, time: 0, seq: 0 }), null);
	assert.equal(parseToolCall({ type: "tool/result", data: {} as never, time: 0, seq: 0 }), null);
});

// ── tool/result parsing ──────────────────────────────────────────────────────

test("parseToolResult extracts the text content and isError", () => {
	const result = parseToolResult({
		type: "tool/result",
		data: {
			message: {
				source: { callId: "call_1" },
				content: [
					{
						type: "tool-result",
						content: [{ type: "text", text: "hello\nworld" }, { type: "reasoning", text: "skip" }],
						isError: true,
					},
				],
			},
		},
		time: 200,
		seq: 9,
	});
	assert.equal(result?.callId, "call_1");
	assert.equal(result?.text, "hello\nworld");
	assert.equal(result?.isError, true);
});

// ── result-text parsing ──────────────────────────────────────────────────────

test("parseResultText splits stdout/stderr and markers", () => {
	const parsed = parseResultText("out line 1\nout line 2\n[stderr]\nerr line\n[exit code: 3]");
	assert.deepEqual(parsed.stdout, ["out line 1", "out line 2"]);
	assert.deepEqual(parsed.stderr, ["err line"]);
	assert.equal(parsed.exitCode, 3);
	assert.equal(parsed.signal, null);
	assert.equal(parsed.timedOut, false);
});

test("parseResultText handles clean exit, signal, timeout, and no output", () => {
	assert.equal(parseResultText("done").exitCode, 0); // no marker → clean exit 0
	assert.equal(parseResultText("[exit code: 0]").exitCode, 0);
	assert.equal(parseResultText("no marker").exitCode, 0);
	const killed = parseResultText("x\n[killed by signal: SIGTERM]");
	assert.equal(killed.signal, "SIGTERM");
	assert.equal(killed.exitCode, null);
	const to = parseResultText("[timed out after 60000ms]");
	assert.equal(to.timedOut, true);
	assert.equal(to.timedOutMs, 60000);
	assert.deepEqual(parseResultText("(no output)").stdout, []);
	assert.deepEqual(parseResultText("").stdout, []);
});

test("parseResultText keeps only-stderr bodies", () => {
	const parsed = parseResultText("[stderr]\nboom\n[exit code: 1]");
	assert.deepEqual(parsed.stdout, []);
	assert.deepEqual(parsed.stderr, ["boom"]);
	assert.equal(parsed.exitCode, 1);
});

test("parseResultText flags truncation", () => {
	const parsed = parseResultText("big output\n[output truncated; full output: D:\\spill.log]\n[exit code: 0]");
	assert.equal(parsed.truncated, true);
});

// ── status / binding / filters ───────────────────────────────────────────────

const entry = (over: Partial<import("../model.js").ShellEntry> = {}) => ({
	callId: "c1",
	kind: "pwsh" as const,
	command: "npm install",
	startedAt: 1000,
	seq: 1,
	...over,
});

test("entryStatus derives from result, live, or defaults to running", () => {
	assert.equal(entryStatus(entry()), "running");
	assert.equal(entryStatus(entry({ result: { stdout: [], stderr: [], exitCode: 0, signal: null, timedOut: false, timedOutMs: null, truncated: false, isError: false, arrivedAt: 2000 } })), "success");
	assert.equal(entryStatus(entry({ result: { stdout: [], stderr: [], exitCode: 1, signal: null, timedOut: false, timedOutMs: null, truncated: false, isError: false, arrivedAt: 2000 } })), "failed");
	assert.equal(entryStatus(entry(), { executionId: "e1", lines: [], running: true, exitCode: null, status: null, durationMs: null }), "running");
	assert.equal(entryStatus(entry(), { executionId: "e1", lines: [], running: false, exitCode: 0, status: "success", durationMs: 10 }), "success");
	assert.equal(entryStatus(entry(), { executionId: "e1", lines: [], running: false, exitCode: 1, status: "failed", durationMs: 10 }), "failed");
});

test("bindLive matches by command FIFO and reuses executions once", () => {
	const entries = [
		entry({ callId: "a", command: "npm install", seq: 1 }),
		entry({ callId: "b", command: "git status", seq: 2 }),
		entry({ callId: "c", command: "npm install", seq: 3 }),
	];
	const executions = [
		{ executionId: "e1", command: "npm install", lines: [{ stream: "stdout" as const, text: "added 1" }], running: true, exitCode: null, status: null, durationMs: null },
		{ executionId: "e2", command: "npm install", lines: [], running: true, exitCode: null, status: null, durationMs: null },
	];
	const bound = bindLive(entries, executions);
	assert.equal(bound[0]!.live?.executionId, "e1");
	assert.equal(bound[1]!.live, undefined);
	assert.equal(bound[2]!.live?.executionId, "e2");
});

test("bindLive binds an execution that arrived before its entry", () => {
	const entries = [entry({ callId: "a", command: "dir", seq: 1 })];
	const executions = [{ executionId: "e1", command: "dir", lines: [], running: true, exitCode: null, status: null, durationMs: null }];
	const bound = bindLive(entries, executions);
	assert.equal(bound[0]!.live?.executionId, "e1");
});

test("filterEntries filters by type and status", () => {
	const entries = [
		{ ...entry({ callId: "a", kind: "pwsh" as const, command: "x", seq: 1 }), result: { stdout: [], stderr: [], exitCode: 0, signal: null, timedOut: false, timedOutMs: null, truncated: false, isError: false, arrivedAt: 2 } },
		{ ...entry({ callId: "b", kind: "bash" as const, command: "y", seq: 2 }), result: { stdout: [], stderr: [], exitCode: 1, signal: null, timedOut: false, timedOutMs: null, truncated: false, isError: false, arrivedAt: 3 } },
		{ ...entry({ callId: "c", kind: "pwsh" as const, command: "z", seq: 3 }) },
	];
	assert.deepEqual(filterEntries(entries, "pwsh", "all").map((e) => e.callId), ["a", "c"]);
	assert.deepEqual(filterEntries(entries, "all", "failed").map((e) => e.callId), ["b"]);
	assert.deepEqual(filterEntries(entries, "all", "success").map((e) => e.callId), ["a"]);
	assert.deepEqual(filterEntries(entries, "all", "all").map((e) => e.callId), ["a", "b", "c"]);
});
