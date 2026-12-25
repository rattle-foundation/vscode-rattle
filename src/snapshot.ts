// The files of a package as they are, in one string: two proofs of the same string are proofs of the same text.

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

const MINE = /\.(rt|antt)$|^Rattle(\.lock)?\.json$/;
const SKIP = new Set(["target", ".git", "node_modules"]);

/** Undefined when the package cannot be read whole: then nothing counts as unchanged */
export function snapshot(folder: string, maxFiles = 5000, maxBytes = 64 << 20): string | undefined {
  const hash = crypto.createHash("sha256");
  let files = 0;
  let bytes = 0;
  const walk = (dir: string): boolean => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && !walk(full)) {
          return false;
        }
      } else if (MINE.test(e.name)) {
        try {
          const st = fs.statSync(full);
          if (!st.isFile() || ++files > maxFiles || (bytes += st.size) > maxBytes) {
            return false;
          }
          const content = fs.readFileSync(full);
          hash.update(`${path.relative(folder, full)}\0${content.length}\0`);
          hash.update(content);
        } catch {
          return false;
        }
      }
    }
    return true;
  };
  return walk(folder) ? hash.digest("hex") : undefined;
}
