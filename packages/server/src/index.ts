/**
 * @dsh-showshell/server — the live channel host plugin.
 *
 * Provides `ctx.showshell` (publish/subscribe bus) and registers the
 * loopback WS upgrade `/api/showshell/events?sessionId=...`. Mount as a
 * host row:
 *
 * ```yaml
 * - insert:
 *     - id: showshell-server
 *       name: '@dsh-showshell/server'
 * ```
 */
export { ShowshellService, ShowshellService as default } from "./service.js";
export { ShowshellBus } from "./bus.js";
export type { ShowshellListener } from "./bus.js";
export type { ShowshellServiceConfig } from "./service.js";
