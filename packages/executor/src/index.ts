/**
 * @dsh-showshell/executor — streaming pwsh/bash executor rows.
 *
 * Mount as two rows (the official `pwsh-sandbox`/`bash-sandbox` rows are
 * disabled by id, then these are inserted; see docs/挂载指南.md):
 *
 * ```yaml
 * - id: pwsh-sandbox
 *   disabled: true
 * - id: bash-sandbox
 *   disabled: true
 * - insert:
 *     - id: showshell-pwsh
 *       name: '@dsh-showshell/executor/pwsh'
 *       disabled: !!js process.platform !== 'win32'
 *     - id: showshell-bash
 *       name: '@dsh-showshell/executor/bash'
 *       disabled: !!js process.platform === 'win32'
 * ```
 */
export { ShowshellPwshExecutor } from "./pwsh.js";
export { ShowshellBashExecutor } from "./bash.js";
export {
	ExecutionStream,
	buildSpawnSpec,
	finalOutput,
	nextExecutionId,
	runStreamingArgv,
	startPump,
	statusOf,
} from "./stream.js";
export type { ExecutionStreamOptions, PumpOptions, PumpSource, ShowshellPublisher, StreamingExecutorHost } from "./stream.js";
