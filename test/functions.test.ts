// What stands above a function, and the text that goes into proofs/. The outputs are recorded from the preview 2 package.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Context, FunctionInfo, findFunction, lineState, parseStatus } from "../src/functions";
import { addAnswer, addTactic, answerName } from "../src/proofs";
import { snapshot } from "../src/snapshot";
import { linuxHere, windowsHelp } from "../src/windows";
import { Goal, parseJsonLine } from "../src/messages";

const root = path.resolve(__dirname, "..", "..");
const json = (n: string) => fs.readFileSync(path.join(root, "test", "fixtures", "json", n), "utf8");
const quiet: Context = { provedHere: false, changed: false, proving: false, goals: 0 };

test("status: the functions of a package, with their state and line", () => {
  const s = parseStatus(json("preview2-status-proved.json"))!;
  assert.equal(s.crates, 1);
  assert.deepEqual(s.functions.map((f) => [f.short, f.line, f.state]), [["max", 3, "proved"], ["main", 11, "no-contract"]]);
  assert.equal(parseStatus('{"format":2,"crates":[]}'), undefined);
  assert.equal(parseStatus("cargo-rattle: no such command"), undefined);
  assert.equal(parseStatus("null"), undefined);
});

test("Proved needs both: status says so, and a proof of this window ran on these files", () => {
  const proved = parseStatus(json("preview2-status-proved.json"))!.functions[0];
  const unproved = parseStatus(json("preview2-status-unproved.json"))!.functions[0];
  assert.equal(lineState(proved, { ...quiet, provedHere: true }).mark, "proved");
  // status alone: an earlier verdict is not called proved
  assert.equal(lineState(proved, quiet).mark, "unproved");
  assert.equal(lineState(proved, quiet).label.includes("Proved"), false);
  // our own run alone: not enough either
  assert.equal(lineState(unproved, { ...quiet, provedHere: true }).mark, "unproved");
  // a changed file beats everything that was true before
  assert.equal(lineState(proved, { ...quiet, provedHere: true, changed: true }).mark, "changed");
  assert.equal(lineState(proved, { ...quiet, provedHere: true, proving: true }).mark, "proving");
  assert.equal(lineState(unproved, { ...quiet, goals: 2 }).label, "$(error) 2 open goals");
  assert.equal(lineState(unproved, { ...quiet, goals: 1 }).label, "$(error) 1 open goal");
  const none = parseStatus(json("preview2-status-proved.json"))!.functions[1];
  assert.equal(lineState(none, { ...quiet, provedHere: true }).mark, "no-contract");
  assert.equal(lineState({ ...proved, state: "proved-up-to", upTo: ["getpid"] }, { ...quiet, provedHere: true }).label, "$(pass) Proved up to assumptions");
  assert.equal(lineState({ ...proved, state: "foreign" }, { ...quiet, provedHere: true }).mark, "foreign");
  assert.equal(lineState({ ...proved, state: "proved-alone" }, { ...quiet, provedHere: true }).label, "$(pass) Proved for this library alone");
  assert.equal(lineState({ ...proved, state: "proved-alone" }, quiet).label, "$(circle-outline) Not proved in this window");
});

test("a function is found where it stands now, not where status last saw it", () => {
  const f = { short: "max", line: 3 } as FunctionInfo;
  assert.equal(findFunction(["", "// fn max", "fn maximum()", "fn min()", "", "pub fn max(x: u8)"], f), 5);
  assert.equal(findFunction(["fn max()", "x", "x", "x", "x", "x", "fn max()"], f), 0);
  assert.equal(findFunction(["fn other()"], f), undefined);
  assert.equal(findFunction(["fn max()"], { ...f, short: "a)|(" }), undefined);
});

test("the answer and the default tactic go into proofs/Lib.antt, `from` lines above every declaration", () => {
  const goals = json("preview2-prove-open.jsonl").split("\n").map((l) => parseJsonLine(l)).filter((i): i is Goal => i?.kind === "goal");
  const answer = goals[0].paste.find((p) => p.purpose === "answer")!.text;
  const tactic = goals[0].paste.find((p) => p.purpose === "default_tactic")!.text;
  assert.equal(answerName(answer), "max-returns-clause-at_least_x");
  // no file yet: the text as it is
  assert.equal(addAnswer("", answer), answer);
  // twice: nothing
  assert.equal(addAnswer(answer, answer), undefined);
  // the order that the compiler accepts (checked on the preview 2 package): the tactic line, the header, the answer
  const withTactic = addTactic("", tactic)!;
  assert.equal(withTactic, tactic.trim() + "\n");
  assert.equal(addTactic(withTactic, tactic), undefined);
  const both = addAnswer(withTactic, answer)!;
  assert.match(both, /^pub from Rattle\.core\.specs\.Lemmas\.Auto use auto as default_tactic\nfrom RattleGenerated\.Prelude use ThisTarget\nmod proofs /);
  // the tactic line added to a file with an answer stands above it
  assert.equal(addTactic(answer, tactic)!.startsWith(tactic.trim()), true);
  // a second answer: one header, its `from` line at the top, its definition at the end
  const second = answer.replaceAll("at_least_x", "at_least_y");
  const two = addAnswer(answer, second)!;
  assert.equal(two.match(/^mod proofs /gm)!.length, 1);
  assert.equal(two.match(/^from RattleGenerated/gm)!.length, 1);
  assert.ok(two.indexOf("max-returns-clause-at_least_y-goal") < two.indexOf("\npub max-returns-clause-at_least_x "), two);
  assert.ok(two.lastIndexOf("max-returns-clause-at_least_y known = grind_qf") > two.indexOf("max-returns-clause-at_least_x known"), two);
  // a file with a declaration and no header, and CRLF
  const old = "pub from A use b\r\n\r\n-- about c\r\npub mod c\r\n";
  const merged = addAnswer(old, answer)!;
  assert.equal(merged.includes("\r\n"), true);
  assert.ok(merged.indexOf("mod proofs ") < merged.indexOf("-- about c") && merged.indexOf("-- about c") < merged.indexOf("pub mod c"), merged);
});

test("a changed byte, a new file or a removed one changes the snapshot; target/ does not", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "snap-"));
  try {
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "Rattle.json"), "{}");
    fs.writeFileSync(path.join(dir, "src", "main.rt"), "fn main() {}\n");
    const a = snapshot(dir);
    fs.mkdirSync(path.join(dir, "target"));
    fs.writeFileSync(path.join(dir, "target", "x.antt"), "1");
    assert.equal(snapshot(dir), a);
    fs.writeFileSync(path.join(dir, "src", "main.rt"), "fn main() {} \n");
    const b = snapshot(dir);
    assert.notEqual(b, a);
    fs.writeFileSync(path.join(dir, "src", "other.rt"), "");
    assert.notEqual(snapshot(dir), b);
    assert.equal(snapshot(dir, 1), undefined, "a package that is not read whole has no snapshot");
    assert.equal(snapshot(path.join(dir, "gone")), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test("Windows: says what this PC has, and looks at files only", () => {
  const env = (files: string[]) => ({ platform: "win32" as const, home: "C:\\Users\\a", pathEntries: ["", "rel", "C:\\d"], isFile: (p: string) => files.includes(p), isDir: () => false });
  const pf = "C:\\Program Files";
  assert.deepEqual(linuxHere(env([]), pf), { wsl: false, docker: false });
  // the program that every Windows has, also without WSL, is no sign of it
  assert.deepEqual(linuxHere(env(["C:\\Windows\\System32\\wsl.exe"]), pf), { wsl: false, docker: false });
  assert.deepEqual(linuxHere(env([pf + "\\WSL\\wsl.exe", "C:\\d\\docker.exe"]), pf), { wsl: true, docker: true });
  assert.deepEqual(linuxHere(env(["rel\\docker.exe", "docker.exe"]), pf), { wsl: false, docker: false });
  assert.match(windowsHelp({ wsl: true, docker: false }), /nothing was started\. WSL is installed on this PC/);
  assert.doesNotMatch(windowsHelp({ wsl: true, docker: false }), /Docker/);
  assert.match(windowsHelp({ wsl: false, docker: false }), /To prove, use Linux/);
});
