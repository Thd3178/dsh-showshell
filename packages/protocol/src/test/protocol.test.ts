import { test } from "node:test";
import assert from "node:assert/strict";
import { LineBuffer, stripAnsi } from "../index.js";

test("stripAnsi removes SGR colour sequences", () => {
	assert.equal(stripAnsi("\u001b[31mred\u001b[0m"), "red");
	assert.equal(stripAnsi("a\u001b[1;32mb\u001b[0m c"), "ab c");
});

test("stripAnsi removes cursor/erase sequences and OSC titles", () => {
	assert.equal(stripAnsi("line\u001b[2K\u001b[1Anext"), "linenext");
	assert.equal(stripAnsi("\u001b]0;title\u0007body"), "body");
});

test("stripAnsi keeps line structure intact", () => {
	assert.equal(stripAnsi("one\n\u001b[31mtwo\u001b[0m\nthree"), "one\ntwo\nthree");
});

test("stripAnsi removes stray C0 control bytes but keeps tab/newline", () => {
	assert.equal(stripAnsi("a\u0000b\u0007c\td\ne"), "abc\td\ne");
});

test("LineBuffer yields complete lines and buffers partials", () => {
	const buffer = new LineBuffer();
	assert.deepEqual(buffer.push("line1\nline2\npar"), ["line1", "line2"]);
	assert.deepEqual(buffer.push("tial\n"), ["partial"]);
	assert.deepEqual(buffer.flush(), []);
});

test("LineBuffer flushes a trailing partial line", () => {
	const buffer = new LineBuffer();
	assert.deepEqual(buffer.push("no-newline"), []);
	assert.deepEqual(buffer.flush(), ["no-newline"]);
});

test("LineBuffer strips ANSI before splitting", () => {
	const buffer = new LineBuffer();
	assert.deepEqual(buffer.push("\u001b[32mgreen\u001b[0m\n"), ["green"]);
});

test("LineBuffer caps a huge chunk to its tail", () => {
	const buffer = new LineBuffer(3);
	const lines = buffer.push(Array.from({ length: 10 }, (_, i) => `l${i}`).join("\n") + "\n");
	assert.equal(lines.length, 3);
	assert.deepEqual(lines, ["l7", "l8", "l9"]);
});
