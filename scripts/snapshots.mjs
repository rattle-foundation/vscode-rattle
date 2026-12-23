// Writes test/fixtures/snapshots again from the grammar. Read the diff before you commit it.
import { spawnSync } from "node:child_process";

const r = spawnSync(process.execPath, ["--test", "out/test/grammar.test.js"], {
  stdio: "inherit",
  env: { ...process.env, UPDATE_SNAPSHOTS: "1" },
});
process.exit(r.status ?? 1);
