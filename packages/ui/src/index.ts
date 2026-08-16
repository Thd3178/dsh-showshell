/**
 * @dsh-showshell/ui — host half: pure browser plugin. The empty `apply` exists
 * so the plugin row is a valid host Loader entry (the same pattern as
 * `dsh-client-ui-trajectory`); all behavior ships through the `./client`
 * bundle (lib/client.js), discovered via the package.json `dsh.client`
 * declaration. Mount as a row:
 *
 * ```yaml
 * - insert:
 *     - id: showshell-ui
 *       name: '@dsh-showshell/ui'
 * ```
 */

/** Host loader entry for the browser-only showshell view plugin. */
function apply(): void {}

export { apply };
