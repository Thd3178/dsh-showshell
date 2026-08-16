/**
 * End-to-end test of the streaming executor against the real Cordis runtime,
 * subprocess service, sandbox policy, and a real pwsh process. Proves the
 * runArgv bypass: messages stream while the result stays official-shaped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Context, Service } from "@deepseek-ai/cordis";
import { LocalSubprocessRuntime } from "@deepseek-ai/dsh-subprocess-local";
import { LocalSandboxProvider } from "@deepseek-ai/dsh-sandbox-local";
import { SandboxPolicyService } from "@deepseek-ai/dsh-sandbox-policy";
import type { ShowshellMessage, ShowshellExecEnd, ShowshellOutput } from "@dsh-showshell/protocol";
import { ShowshellPwshExecutor } from "../pwsh.js";

async function makeRuntime(): Promise<{ ctx: Context; messages: ShowshellMessage[] }> {
	const messages: ShowshellMessage[] = [];
	const ctx = new Context();
	class FakeShowshell extends Service {
		constructor(context: Context) {
			super(context, "showshell");
		}
		publish(_sessionId: string, message: ShowshellMessage): void {
			messages.push(message);
		}
		subscribe(): () => void {
			return () => {};
		}
	}
	await ctx.plugin(LocalSubprocessRuntime);
	await ctx.plugin(LocalSandboxProvider);
	await ctx.plugin(SandboxPolicyService, { mode: "danger-full-access", workspaceRoot: process.cwd() });
	await ctx.plugin(FakeShowshell);
	await ctx.plugin(ShowshellPwshExecutor);
	return { ctx, messages };
}

test("real pwsh run streams output and returns an official-shaped result", async () => {
	const { ctx, messages } = await makeRuntime();
	try {
		const shell = ctx.shell as ShowshellPwshExecutor;
		const spec = shell.resolve({
			command: '1..3 | ForEach-Object { "line $_"; Start-Sleep -Milliseconds 150 }',
			dshEnv: { DSH_SESSION_ID: "session-integration" },
		});
		const result = await shell.run(spec);

		// Result is byte-equivalent to the official shape.
		assert.equal(result.exitCode, 0);
		assert.equal(result.signal, null);
		assert.equal(result.timedOut, false);
		assert.equal(result.aborted, false);
		assert.match(result.stdout.text, /line 1/);
		assert.match(result.stdout.text, /line 3/);

		// Live channel: exec-start → output* → exec-end, session-scoped.
		assert.ok(messages.length > 0, "expected streamed messages");
		assert.equal(messages[0]!.type, "exec-start");
		assert.equal((messages[0] as { sessionId: string }).sessionId, "session-integration");
		assert.equal((messages[0] as { executionId: string }).executionId, "session-integration:1");
		const outputs = messages.filter((m): m is ShowshellOutput => m.type === "output");
		assert.ok(outputs.length >= 3, `expected ≥3 output lines, got ${outputs.length}`);
		const texts = outputs.map((o) => o.text);
		assert.ok(texts.includes("line 1") && texts.includes("line 2") && texts.includes("line 3"));
		// Per-execution line seq is monotonic.
		const seqs = outputs.map((o) => o.seq);
		assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));

		const end = messages[messages.length - 1] as ShowshellExecEnd;
		assert.equal(end.type, "exec-end");
		assert.equal(end.exitCode, 0);
		assert.equal(end.status, "success");
		assert.ok(end.durationMs > 0);
	} finally {
		await (ctx as unknown as { dispose(): Promise<void> }).dispose?.();
	}
});

test("non-zero exit publishes a failed exec-end and a matching result", async () => {
	const { ctx, messages } = await makeRuntime();
	try {
		const shell = ctx.shell as ShowshellPwshExecutor;
		const result = await shell.run(
			shell.resolve({ command: "Write-Error 'boom'; exit 3", dshEnv: { DSH_SESSION_ID: "session-integration" } }),
		);
		assert.equal(result.exitCode, 3);
		assert.match(result.stderr.text, /boom/);
		const end = messages[messages.length - 1] as ShowshellExecEnd;
		assert.equal(end.type, "exec-end");
		assert.equal(end.exitCode, 3);
		assert.equal(end.status, "failed");
	} finally {
		await (ctx as unknown as { dispose(): Promise<void> }).dispose?.();
	}
});
