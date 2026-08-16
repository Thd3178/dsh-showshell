/**
 * Terminal-style stylesheet for the Shell view, injected once per page under
 * the `dssh-` class prefix. Fixed dark palette for terminal fidelity with
 * theme-token fallbacks where sensible.
 */
const CSS = `
.dssh-root {
	display: flex;
	flex-direction: column;
	height: 100%;
	min-height: 0;
	background: #0a0d12;
	color: #d6dae1;
	font-family: var(--ds-font-family-code, 'SF Mono', 'JetBrains Mono', Consolas, 'Courier New', monospace);
	font-size: 12.5px;
	line-height: 1.5;
}
.dssh-toolbar {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 7px 12px;
	border-bottom: 1px solid var(--dsw-alias-border-l1, #1c2330);
	font-size: 12px;
	flex-wrap: wrap;
}
.dssh-toolbar select {
	background: #12161f;
	color: #d6dae1;
	border: 1px solid #2a3140;
	border-radius: 4px;
	font-size: 12px;
	padding: 2px 6px;
}
.dssh-count { color: #7c8794; margin-left: auto; }
.dssh-load-older {
	background: transparent;
	border: 1px solid #2a3140;
	color: #9aa4b2;
	border-radius: 4px;
	padding: 2px 8px;
	font-size: 12px;
	cursor: pointer;
}
.dssh-load-older:hover { background: #1b2230; color: #dfe4ec; }
.dssh-scroll {
	flex: 1;
	min-height: 0;
	overflow-y: auto;
	padding: 12px 16px 24px;
}
.dssh-entry {
	margin-bottom: 10px;
	border: 1px solid #1d2430;
	border-radius: 6px;
	overflow: hidden;
	background: #0d1117;
}
.dssh-entry[data-status="failed"] { border-color: rgba(255, 107, 107, 0.4); }
.dssh-entry[data-status="running"] { border-color: rgba(255, 209, 102, 0.35); }
.dssh-header {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 6px 10px;
	background: #12161f;
}
.dssh-prompt { font-weight: 600; white-space: nowrap; }
.dssh-prompt-pwsh { color: #5ea0ff; }
.dssh-prompt-bash { color: #6ccb5f; }
.dssh-command {
	color: #e6e9ef;
	white-space: pre-wrap;
	word-break: break-all;
	flex: 1;
	min-width: 0;
}
.dssh-time { color: #6b7686; font-size: 11px; white-space: nowrap; }
.dssh-btn {
	background: transparent;
	border: 1px solid #2a3140;
	color: #9aa4b2;
	border-radius: 4px;
	padding: 1px 7px;
	font-size: 11px;
	cursor: pointer;
	white-space: nowrap;
}
.dssh-btn:hover { background: #1b2230; color: #dfe4ec; }
.dssh-body {
	padding: 8px 12px;
	white-space: pre-wrap;
	word-break: break-word;
	border-top: 1px solid #161d29;
}
.dssh-line-stdout { color: #d6dae1; }
.dssh-line-stderr { color: #ff8080; }
.dssh-line-sec { color: #8b95a5; }
.dssh-meta {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 4px 12px 8px;
	font-size: 11.5px;
	color: #8b95a5;
}
.dssh-exit-0 { color: #6ccb5f; }
.dssh-exit-n { color: #ff8080; }
.dssh-running { color: #ffd166; }
.dssh-cursor {
	display: inline-block;
	width: 7px;
	height: 13px;
	background: #ffd166;
	animation: dssh-blink 1s step-start infinite;
	vertical-align: -2px;
	margin-left: 6px;
}
@keyframes dssh-blink { 50% { opacity: 0; } }
.dssh-empty {
	color: #7c8794;
	padding: 48px 20px;
	text-align: center;
	font-size: 13px;
}
.dssh-note { color: #8b95a5; font-style: italic; }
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
