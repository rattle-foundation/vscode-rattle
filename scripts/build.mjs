// Bundles src/extension.ts and vscode-languageclient into dist/extension.js (one file, no node_modules at run time).
// dist/meta.json lists what went into the bundle: scripts/notices.mjs writes the license texts of those packages.
import { writeFileSync } from "node:fs";
import { build } from "esbuild";

const result = await build({
  entryPoints: ["src/extension.ts"],
  bundle: true,
  platform: "node",
  target: "node18",
  format: "cjs",
  outfile: "dist/extension.js",
  external: ["vscode"],
  minify: false,
  sourcemap: false,
  metafile: true,
  logLevel: "info",
});
writeFileSync("dist/meta.json", JSON.stringify({ inputs: Object.keys(result.metafile.inputs) }, null, 1) + "\n");
