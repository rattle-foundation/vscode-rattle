import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";

const root = path.resolve(__dirname, "..", "..");
const read = (n: string) => fs.readFileSync(path.join(root, n), "utf8");

test("package: every picture that goes into the .vsix is shown somewhere in it", () => {
  const used = read("README.md") + read("CHANGELOG.md") + read("package.json");
  const allowed = read(".vscodeignore").split(/\r?\n/).filter((l) => l.startsWith("!media/")).map((l) => l.slice(1));
  assert.ok(allowed.length > 0);
  for (const pattern of allowed) {
    const dir = path.posix.dirname(pattern);
    const re = new RegExp("^" + path.posix.basename(pattern).replace(/\./g, "\\.").replace(/\*/g, ".*") + "$");
    for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => re.test(n))) {
      assert.ok(used.includes(`${dir}/${f}`), `${dir}/${f} is packed and never shown`);
    }
  }
});

test("package: no text holds a placeholder link, which the Marketplace would turn into a page that does not exist", () => {
  for (const n of ["README.md", "CHANGELOG.md"]) {
    assert.doesNotMatch(read(n), /\]\((url|link)\)/, n);
  }
});
