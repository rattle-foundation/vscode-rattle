// Bundles src/extension.ts and vscode-languageclient into dist/extension.js (one file, no node_modules at run time).
import { build } from "esbuild";

await build({
  entryPoints: ["src/extension.ts"],
  bundle: true,
  platform: "node",
  target: "node18",
  format: "cjs",
  outfile: "dist/extension.js",
  external: ["vscode"],
  minify: false,
  sourcemap: false,
  logLevel: "info",
});
