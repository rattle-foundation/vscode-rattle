// Writes THIRD-PARTY-NOTICES.txt: the license text of every package that dist/extension.js contains. The MIT and ISC licenses
// ask for their text to travel with a copy, and NOTICE alone does not carry it. Run by `npm run package` after the build.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import * as path from "node:path";

const inputs = JSON.parse(readFileSync("dist/meta.json", "utf8")).inputs;
const roots = new Set();
for (const f of inputs) {
  const at = f.lastIndexOf("node_modules/");
  if (at < 0) {
    continue;
  }
  const rest = f.slice(at + "node_modules/".length).split("/");
  const name = rest[0].startsWith("@") ? rest.slice(0, 2).join("/") : rest[0];
  roots.add(f.slice(0, at + "node_modules/".length) + name);
}
let out = "The bundled file dist/extension.js contains the packages below. Each one is under the license printed with it.\n";
for (const dir of [...roots].sort()) {
  const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"));
  const file = readdirSync(dir).find((n) => /^licen[sc]e(\.(md|txt))?$/i.test(n));
  if (!file) {
    throw new Error(`${dir} has no license file`);
  }
  out += `\n${"=".repeat(78)}\n${pkg.name} ${pkg.version} (${pkg.license})\n${"=".repeat(78)}\n\n${readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n").trim()}\n`;
}
if (!existsSync("dist")) {
  throw new Error("run the build first");
}
writeFileSync("THIRD-PARTY-NOTICES.txt", out);
console.log(`THIRD-PARTY-NOTICES.txt: ${roots.size} packages`);
