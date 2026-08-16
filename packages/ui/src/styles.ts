/**
 * Terminal-style stylesheet for the showshell terminal panel, injected once
 * per page under the `dssh-` class prefix.
 *
 * Visual direction:
 * - continuous stream, not card stack: entries flow as prompt + output lines
 *   with breathing room, no card borders/backgrounds; state shown by a slim
 *   left accent bar (failed/running) instead of a full red frame
 * - soft modern terminal palette (GitHub-Dark-ish): muted blues/greens/reds
 *   instead of neon; dim secondary text; the panel itself stays dark even in
 *   light themes (a deliberate terminal look), with theme-token borders
 * - interaction affordances appear on hover (copy), collapse stays visible
 */
const CSS = `
.dssh-root {
	display: flex;
	flex-direction: column;
	height: 100%;
	min-height: 0;
	background: #0a0e14;
	color: #d5d8de;
	font-family: var(--ds-font-family-code, 'SF Mono', 'JetBrains Mono', 'Fira Code', Consolas, 'Courier New', monospace);
	font-size: 12.5px;
	line-height: 1.6;
}

/* ── toolbar (filters) ─────────────────────────────────────────────────── */
.dssh-toolbar {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 14px;
	border-bottom: 1px solid var(--dsw-alias-border-l1, #161b22);
	font-size: 12px;
	flex-wrap: wrap;
	background: #0d1117;
}
.dssh-toolbar select {
	appearance: none;
	background: #161b22;
	color: #c9d1d9;
	border: 1px solid #21262d;
	border-radius: 6px;
	font-size: 12px;
	padding: 3px 8px;
	cursor: pointer;
}
.dssh-toolbar select:hover { border-color: #30363d; }
.dssh-count { color: #8b949e; margin-left: auto; font-size: 11.5px; }
.dssh-load-older {
	background: transparent;
	border: 1px solid #21262d;
	color: #9aa4b2;
	border-radius: 6px;
	padding: 3px 10px;
	font-size: 12px;
	cursor: pointer;
}
.dssh-load-older:hover { background: #161b22; color: #e6edf3; }

/* ── scroll area ───────────────────────────────────────────────────────── */
.dssh-scroll {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	padding: 10px 14px 28px;
}

/* ── entries: continuous stream ────────────────────────────────────────── */
.dssh-entry {
	position: relative;
	padding: 8px 0 8px 10px;
	border-left: 2px solid transparent;
}
/* one command's run is separated from the next by a green hairline */
.dssh-entry + .dssh-entry {
	border-top: 1px solid rgba(63, 185, 80, 0.35);
	padding-top: 11px;
}
.dssh-entry[data-status="failed"] { border-left-color: #f85149; }
.dssh-entry[data-status="running"] { border-left-color: #d29922; }

.dssh-header {
	display: flex;
	align-items: baseline;
	gap: 8px;
	line-height: 1.5;
}
.dssh-prompt { font-weight: 600; white-space: nowrap; user-select: none; }
.dssh-prompt-pwsh { color: #58a6ff; }
.dssh-prompt-bash { color: #7ee787; }
.dssh-command {
	color: #e6edf3;
	white-space: pre-wrap;
	word-break: break-all;
	flex: 1;
	min-width: 0;
}
.dssh-time { color: #6e7681; font-size: 11px; white-space: nowrap; flex: none; }
.dssh-entry-actions {
	display: inline-flex;
	gap: 2px;
	flex: none;
	align-items: center;
}
.dssh-btn {
	background: transparent;
	border: 1px solid transparent;
	color: #8b949e;
	border-radius: 5px;
	padding: 0 5px;
	font-size: 11px;
	cursor: pointer;
	white-space: nowrap;
	line-height: 18px;
	opacity: 0;
	transition: opacity .12s ease, background .12s ease, color .12s ease;
}
.dssh-entry:hover .dssh-btn { opacity: 1; }
.dssh-btn:hover { background: #21262d; color: #e6edf3; }
.dssh-btn.dssh-collapse-btn { opacity: 0.75; }
.dssh-btn.dssh-collapse-btn:hover { opacity: 1; }

.dssh-body {
	padding: 3px 0 0;
	white-space: pre-wrap;
	word-break: break-word;
}
.dssh-line-stdout { color: #d5d8de; }
.dssh-line-stderr { color: #ff7b72; }
.dssh-line-sec { color: #8b949e; font-style: italic; }

.dssh-meta {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 3px 0 0;
	font-size: 11px;
	color: #8b949e;
}
.dssh-exit-0 { color: #7ee787; }
.dssh-exit-n { color: #ff7b72; font-weight: 600; }
.dssh-running { color: #d29922; }
.dssh-cursor {
	display: inline-block;
	width: 7px;
	height: 13px;
	background: #d29922;
	animation: dssh-blink 1s step-start infinite;
	vertical-align: -2px;
	margin-left: 6px;
	border-radius: 1px;
}
@keyframes dssh-blink { 50% { opacity: 0; } }

.dssh-empty {
	color: #8b949e;
	padding: 56px 24px;
	text-align: center;
	font-size: 13px;
	line-height: 1.7;
}
.dssh-note { color: #8b949e; font-style: italic; }

/* ── header toggle button ──────────────────────────────────────────────── */
.dssh-toggle {
	background: transparent;
	border: 1px solid transparent;
	border-radius: 6px;
	color: var(--dsw-alias-label-secondary, #9aa4b2);
	font-size: 12px;
	padding: 4px 10px;
	cursor: pointer;
	white-space: nowrap;
}
.dssh-toggle:hover { background: var(--dsw-alias-interactive-bg-hover, #161b22); color: var(--dsw-alias-label-primary, #e6edf3); }
.dssh-toggle-active {
	border-color: var(--dsw-alias-border-l2, #30363d);
	background: var(--dsw-alias-interactive-bg-active, #161b22);
	color: var(--dsw-alias-label-primary, #e6edf3);
}

/* ── right-side terminal panel (shell.overlay layer) ───────────────────── */
.dssh-panel {
	position: absolute;
	top: 12px;
	right: 12px;
	bottom: 12px;
	width: min(700px, calc(100vw - 56px));
	display: flex;
	flex-direction: column;
	min-height: 0;
	border: 1px solid var(--dsw-alias-border-l2, #21262d);
	border-radius: 12px;
	background: #0d1117;
	box-shadow:
		0 2px 8px rgba(0, 0, 0, 0.28),
		0 16px 48px rgba(0, 0, 0, 0.5);
	overflow: hidden;
}
.dssh-panel-header {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 9px 14px;
	border-bottom: 1px solid var(--dsw-alias-border-l1, #161b22);
	background: #0d1117;
}
.dssh-panel-dots {
	display: inline-flex;
	gap: 6px;
	flex: none;
	padding-right: 2px;
}
.dssh-panel-dot {
	width: 10px;
	height: 10px;
	border-radius: 50%;
}
.dssh-panel-dot-r { background: #ff5f56; }
.dssh-panel-dot-y { background: #ffbd2e; }
.dssh-panel-dot-g { background: #27c93f; }
.dssh-panel-title { font-weight: 600; color: #e6edf3; font-size: 12.5px; }
.dssh-panel-session {
	color: #8b949e;
	font-size: 11px;
	font-family: var(--ds-font-family-code, Consolas, monospace);
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.dssh-panel-close {
	opacity: 1;
	font-size: 11.5px;
}
`;

let injected = false;

export function ensureStyles(): void {
	if (injected || typeof document === "undefined") return;
	injected = true;
	const style = document.createElement("style");
	style.setAttribute("data-plugin", "@dsh-showshell/ui");
	style.textContent = CSS;
	document.head.appendChild(style);
}
