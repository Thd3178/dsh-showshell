/**
 * Bash streaming executor: a drop-in replacement for the official
 * `@deepseek-ai/dsh-bash-sandbox` row. Same inheritance strategy as the pwsh
 * twin — sandbox semantics inherited, only the foreground spawn/collect seam
 * streams (NFR-01/03).
 */
import type { ShellExecSpec, ShellRunResult } from "@deepseek-ai/dsh-shell";
import { SandboxBashExecutor } from "@deepseek-ai/dsh-bash-sandbox";
import { ENV_OVERRIDES } from "@deepseek-ai/dsh-bash-local";
import { runStreamingArgv } from "./stream.js";

export class ShowshellBashExecutor extends SandboxBashExecutor {
	static override inject: string[] = ["subprocess", "sandbox", "sandboxPolicy"];

	/** The foreground run with the streaming bypass (background start stays official). */
	protected override runArgv(spec: ShellExecSpec, argv: readonly string[]): Promise<ShellRunResult> {
		return runStreamingArgv(
			{ ctx: this.ctx, config: this.config, envOverrides: ENV_OVERRIDES, shellKind: "bash" },
			spec,
			argv,
			spec.stdoutMaxBytes,
		);
	}
}

export default ShowshellBashExecutor;
