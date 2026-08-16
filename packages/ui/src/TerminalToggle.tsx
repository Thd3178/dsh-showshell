/**
 * The "终端" toggle button in the conversation header action group. Opens and
 * closes the right-side terminal panel (shared `terminalPanel` store).
 */
import { useSyncExternalStore } from "react";
import { terminalPanel } from "./panel.js";
import type { ShellT } from "./Transcript.js";

export interface TerminalToggleProps {
	t: ShellT;
}

export function TerminalToggle({ t }: TerminalToggleProps) {
	const panel = useSyncExternalStore(
		terminalPanel.subscribe.bind(terminalPanel),
		terminalPanel.getSnapshot.bind(terminalPanel),
	);
	return (
		<button
			type="button"
			className={`dssh-toggle${panel.open ? " dssh-toggle-active" : ""}`}
			onClick={() => terminalPanel.toggle()}
			title={t("view.terminal")}
			aria-pressed={panel.open}
		>
			{t("view.terminal")}
		</button>
	);
}
