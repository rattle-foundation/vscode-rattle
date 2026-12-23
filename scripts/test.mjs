// node --test with every out/test/*.test.js (Node 20 has no glob for --test)
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const files = readdirSync("out/test").filter((f) => f.endsWith(".test.js")).map((f) => `out/test/${f}`);
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
process.exit(r.status ?? 1);
