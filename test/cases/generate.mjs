// Writes the two cases that cannot be committed as they are: a file of about 5,000 lines (it would be 90 KB), and a copy of
// the four small cases with CRLF line ends (git turns them back to LF here, see .gitattributes).
// Usage: node test/cases/generate.mjs   -> test/cases/generated/big.rt and test/cases/generated/all-crlf.rt
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "generated");
mkdirSync(out, { recursive: true });

let big = "";
for (let i = 0; i < 715; i++) {
  big += `fn f${i}(x: u32) -> u32
    requires { x < ${i + 10} }
    ensures { result >= x }
{
    let s = "{ ${i} }"; // brace {
    x + ${i}
}
`;
}
writeFileSync(join(out, "big.rt"), big);

const small = ["multiline.rt", "strings.rt", "macros.rt", "impls.rt"].map((f) => readFileSync(join(here, f), "utf8")).join("");
writeFileSync(join(out, "all.rt"), small);
writeFileSync(join(out, "all-crlf.rt"), small.replace(/\n/g, "\r\n"));
console.log(`big.rt: ${big.split("\n").length - 1} lines; all.rt and all-crlf.rt: ${small.split("\n").length - 1} lines`);
