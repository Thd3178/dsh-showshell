/**
 * Browser-trust fence for the showshell live channel, mirroring
 * `dsh-client-connection`'s api-request-trust logic (loopback Host check plus
 * same-origin browser markers). The official helpers are not exported from
 * that package, so this plugin carries a small copy of the same algorithm.
 * MIT-licensed upstream (deepseek-ai/deepseek-harness).
 */
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

function header(headers: IncomingMessage["headers"], name: string): string | undefined {
	const value = headers[name];
	return typeof value === "string" ? value : undefined;
}

function parseAuthority(authority: string): URL | undefined {
	try {
		return new URL(`http://${authority}`);
	} catch {
		return undefined;
	}
}

function isLoopbackHostname(hostname: string): boolean {
	if (hostname === "localhost" || hostname === "[::1]") return true;
	const parts = hostname.split(".");
	return (
		parts.length === 4 &&
		parts[0] === "127" &&
		parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
	);
}

/**
 * Loopback-or-trusted decision for one upgrade request. Accepts the request
 * when the Host header names a loopback address (or a configured
 * `trustedHosts` authority) and any attached browser markers are same-origin.
 * @param req - the HTTP upgrade request.
 * @param trustedHosts - bare `host` / `host:port` LAN authorities this
 * deployment serves; empty pins the channel to loopback (the default posture).
 */
export function isTrustedApiRequest(req: IncomingMessage, trustedHosts: readonly string[]): boolean {
	const host = header(req.headers, "host");
	if (host === undefined) return false;
	const hostUrl = parseAuthority(host);
	if (hostUrl === undefined) return false;
	if (!isLoopbackHostname(hostUrl.hostname) && !isTrustedAuthority(hostUrl, trustedHosts)) return false;
	if (header(req.headers, "sec-fetch-site") === "cross-site") return false;
	const origin = header(req.headers, "origin");
	if (origin === undefined) return true;
	try {
		return new URL(origin).host === hostUrl.host;
	} catch {
		return false;
	}
}

function isTrustedAuthority(hostUrl: URL, trustedHosts: readonly string[]): boolean {
	return trustedHosts.some((entry) => {
		const entryUrl = parseAuthority(entry);
		if (entryUrl === undefined) return false;
		const entryHost = entryUrl.port === "" ? entryUrl.hostname : entryUrl.host;
		const host = hostUrl.port === "" ? hostUrl.hostname : hostUrl.host;
		return entryHost === host;
	});
}

/** Reject an untrusted upgrade before protocol negotiation (raw 403, same as the official fence). */
export function rejectUpgrade(socket: Duplex): void {
	socket.end(
		[
			"HTTP/1.1 403 Forbidden",
			"Connection: close",
			"Content-Type: text/plain; charset=utf-8",
			"Content-Length: 9",
			"",
			"forbidden",
		].join("\r\n"),
	);
}
