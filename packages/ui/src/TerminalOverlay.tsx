/**
 * The right-side terminal panel, rendered into the frame-wide `shell.overlay`
 * layer. Follows the current (latest) session via {@link followedSession};
 * renders nothing while collapsed. The transcript mounts only while open, so
 * the WS live channel connects exactly when the user is watching.
 */
import { useSyncExternalStore } from "react";
import { EMPTY_SHELL_SNAPSHOT } from "./definition.js";
import { followedSession, terminalPanel } from "./panel.js";
import { TerminalTranscript } from "./Transcript.js";
import type { ShellT } from "./Transcript.js";

export interface TerminalOverlayProps {
	t: ShellT;
}

export function TerminalOverlay({ t }: TerminalOverlayProps) {
	const panel = useSyncExternalStore(
		terminalPanel.subscribe.bind(terminalPanel),
		terminalPanel.getSnapshot.bind(terminalPanel),
	);
	const followed = useSyncExternalStore(
		followedSession.subscribe.bind(followedSession),
		followedSession.getSnapshot.bind(followedSession),
	);

	if (!panel.open) return null;

	return (
		<div className="dssh-panel" role="complementary" aria-label={t("view.terminal")}>
			<div className="dssh-panel-header">
				<span className="dssh-panel-dots">
					<span className="dssh-panel-dot dssh-panel-dot-r" />
					<span className="dssh-panel-dot dssh-panel-dot-y" />
					<span className="dssh-panel-dot dssh-panel-dot-g" />
				</span>
				<span className="dssh-panel-title">{t("view.terminal")}</span>
				{followed !== undefined && <span className="dssh-panel-session">{followed.id}</span>}
				<button type="button" className="dssh-btn dssh-panel-close" onClick={() => terminalPanel.close()} title={t("action.close")}>
					{t("action.close")} ✕
				</button>
			</div>
			{followed !== undefined ? (
				<TerminalTranscript
					sessionId={followed.id}
					shell={followed.snapshot.views.get("shell") ?? EMPTY_SHELL_SNAPSHOT}
					t={t}
					loadOlder={async () => {
						await followed.face.loadOlder();
						return true;
					}}
					loadingOlder={followed.snapshot.loadingOlder}
					loading={followed.snapshot.openState === "loading"}
				/>
			) : (
				<div className="dssh-empty">{t("state.empty")}</div>
			)}
		</div>
	);
}
