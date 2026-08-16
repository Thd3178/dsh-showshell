/**
 * PowerShell streaming executor: a drop-in replacement for the official
 * `@deepseek-ai/dsh-pwsh-sandbox` row. Subclasses the sandbox executor so
 * confinement, denial classification, runner-failure reporting, and the
 * capability fact (`sandboxMode`) are inherited unchanged (NFR-01/03); only
 * the foreground spawn/collect seam is replaced with a streaming twin.
 */
import type { ShellExecSpec, ShellRunResult } from "@deepseek-ai/dsh-shell";
import { SandboxPwshExecutor } from "@deepseek-ai/dsh-pwsh-sandbox";
import { ENV_OVERRIDES } from "@deepseek-ai/dsh-pwsh-local";
import { runStreamingArgv } from "./stream.js";

export class ShowshellPwshExecutor extends SandboxPwshExecutor {
	static override inject: string[] = ["subprocess", "sandbox", "sandboxPolicy"];

	/** The foreground run with the streaming bypass (background start stays official). */
	protected override runArgv(spec: ShellExecSpec, argv: readonly string[]): Promise<ShellRunResult> {
		return runStreamingArgv(
			{ ctx: this.ctx, config: this.config, envOverrides: ENV_OVERRIDES, shellKind: "pwsh" },
			spec,
			argv,
			spec.stdoutMaxBytes,
		);
	}
}

export default ShowshellPwshExecutor;
