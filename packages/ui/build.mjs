/**
 * Build the browser bundle into lib/client.js in the exact DSH module-loader
 * shape: `window.__ModuleLoader__.load({ id, factory: (require) => {...} })`.
 * Externals (react*, @deepseek-ai/*) resolve through the loader at runtime;
 * everything else is inlined. lib/client.js is produced by tsc first (types
 * + index emit) and overwritten here with the wrapped bundle.
 */
import { build } from "esbuild";
import { mkdirSync } from "node:fs";

const ID = "@dsh-showshell/ui";

mkdirSync("lib", { recursive: true });

const banner = `window.__ModuleLoader__.load({
\tid: ${JSON.stringify(ID)},
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;`;

const footer = `\t\treturn module.exports;
\t}
});`;

await build({
	entryPoints: ["src/client.ts"],
	bundle: true,
	outfile: "lib/client.js",
	format: "cjs",
	platform: "browser",
	target: "es2022",
	external: ["react", "react-dom", "react/jsx-runtime", "@deepseek-ai/*"],
	banner: { js: banner },
	footer: { js: footer },
	sourcemap: true,
	logLevel: "info",
});

console.log(`[showshell-ui] bundled lib/client.js (${ID})`);
