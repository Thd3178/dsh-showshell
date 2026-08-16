/**
 * Declaration merging for the terminal plugin's registered names:
 * - the `shell` conversation view snapshot (per-session entry ledger)
 * - the `showshell` locale namespace
 * The side-effect type imports load the Context augmentations (locale,
 * slots/`conversation.view` + header actions, `shell.overlay`) from the
 * corresponding client packages.
 */
import type {} from "@deepseek-ai/dsh-client-locale/client";
import type {} from "@deepseek-ai/dsh-client-ui-conversation/client";
import type {} from "@deepseek-ai/dsh-client-ui-layout/client";
import type { ShellViewSnapshot } from "./definition.js";

declare module "@deepseek-ai/dsh-client-runtime/client" {
	interface ConversationViewSnapshotMap {
		shell: ShellViewSnapshot;
	}
}

declare module "@deepseek-ai/dsh-client-ui-slots" {
	interface LocaleNamespaceMap {
		showshell:
			| "view.terminal"
			| "filter.all"
			| "filter.pwsh"
			| "filter.bash"
			| "status.all"
			| "status.success"
			| "status.failed"
			| "action.copy"
			| "action.copied"
			| "action.collapse"
			| "action.expand"
			| "action.loadOlder"
			| "action.close"
			| "state.empty"
			| "state.loading"
			| "state.running"
			| "state.exitCode"
			| "state.killed"
			| "state.timedOut"
			| "state.duration"
			| "state.noResult"
			| "label.stdout"
			| "label.stderr";
	}
}

export {};
