/**
 * @dsh-showshell/ui — host half: nothing to contribute host-side. The browser
 * half (the `./client` entry, bundled to lib/client.js) is the Shell view
 * plugin; mount it as a `dsh.client` row (see docs/挂载指南.md):
 *
 * ```yaml
 * - insert:
 *     - id: showshell-ui
 *       name: '@dsh-showshell/ui'
 * ```
 */
export {};
