import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { Goal, Problem, goalMessage, counterexample, formatCounterexample, parseHuman, parseJsonLine, UnsupportedVersion, Finished, provedStatus, leftOutProblems, judgeProve, Item, columnIndex } from "../src/messages";

const root = path.resolve(__dirname, "..", "..");
const real = (n: string) => fs.readFileSync(path.join(root, "test", "fixtures", "real", n), "utf8");
const json = (n: string) => fs.readFileSync(path.join(root, "test", "fixtures", "json", n), "utf8");

test("JSON: a goal line keeps its place, notes and the text that answers it", () => {
  const items = json("midpoint.jsonl")
    .split("\n")
    .map((l) => parseJsonLine(l))
    .filter((x) => x !== undefined);
  assert.equal(items.length, 2);
  const g = items[0] as Goal;
  assert.equal(g.kind, "goal");
  assert.equal(g.status, "refused");
  assert.equal(g.declaration, "midpoint");
  assert.equal(g.name, "overflow_add-result");
  assert.deepEqual([g.file, g.line, g.column], ["src/main.rt", 8, 5]);
  assert.equal(g.paste[0].purpose, "answer");
  assert.match(g.paste[0].text, /^from RattleGenerated\.Prelude use ThisTarget\n/);
  assert.equal(formatCounterexample(counterexample(g.notes)), "args.a = 2147483648, args.b = 2147483648");
  const fin = items[1]!;
  assert.deepEqual(fin, { kind: "finished", verdict: "refused", exitStatus: 101, goals: 1, errors: 0, message: null });
});

test("JSON: unknown reasons and other text are skipped, an unknown version is refused", () => {
  assert.equal(parseJsonLine("Proving m3 v0.1.0 (.)"), undefined);
  assert.equal(parseJsonLine('{"reason":"something-new","version":1}'), undefined);
  assert.equal(parseJsonLine('{"reason":"something-new","version":7}'), undefined);
  assert.throws(() => parseJsonLine('{"reason":"goal","version":2}'), UnsupportedVersion);
});

test("real output: a refused contract has a goal at its line and a counterexample", () => {
  const rep = parseHuman(real("prove-refused-counterexample.txt"), () => 5);
  assert.equal(rep.goals.length, 1);
  const g = rep.goals[0];
  assert.equal(g.declaration, "double");
  assert.equal(g.name, "returns");
  assert.equal(g.status, "refused");
  assert.equal(g.file, "src/main.rt");
  assert.equal(g.line, 8);
  assert.equal(g.column, 5);
  assert.deepEqual(g.declarationAt, { line: 4, column: 1 });
  assert.match(g.message, /^⟦result ≡ x \+ x \+ 1⟧/);
  assert.equal(formatCounterexample(counterexample(g.notes)), "args.x = 0");
  assert.ok(g.paste.some((p) => p.purpose === "answer" && /double-returns known = grind_qf/.test(p.text)));
  // the closing line has no place, so it stays a problem without one
  assert.ok(rep.problems.every((p) => p.file === undefined));
  assert.ok(rep.rest.includes("found 1 error"));
});

test("real output: goals that proofs/ does not answer are open, and each has its own text", () => {
  const rep = parseHuman(real("prove-open-goals.txt"));
  assert.deepEqual(
    rep.goals.map((g) => [g.declaration, g.name, g.status, g.line]),
    [
      ["double", "overflow_add-result", "open", 8],
      ["double", "returns", "open", 8],
      ["main", "println!double-requires", "open", 14],
    ],
  );
  const first = rep.goals[0];
  assert.ok(first.paste.some((p) => p.purpose === "default_tactic" && /default_tactic/.test(p.text)));
  assert.ok(first.paste.some((p) => p.purpose === "answer" && /double-overflow_add-result/.test(p.text)));
  // the answer for the first goal is not offered for the second
  assert.ok(!rep.goals[1].paste.some((p) => p.purpose === "answer" && /overflow_add-result known/.test(p.text)));
  assert.equal(counterexample(first.notes).length, 0);
});

test("real output: a type error is an error at its line and column, not a goal", () => {
  const rep = parseHuman(real("prove-bodies-failed.txt"));
  assert.equal(rep.goals.length, 0);
  const [first, last] = rep.problems as Problem[];
  assert.equal(first.message, "expected `u8`, found `&str`");
  assert.deepEqual([first.file, first.line, first.column], ["src/main.rt", 14, 55]);
  assert.equal(first.severity, "error");
  assert.equal(last.file, undefined);
  assert.match(last.message, /the bodies of `m2` failed, so nothing is proved/);
});

test("real output: a syntax error", () => {
  const rep = parseHuman(real("run-syntax-error.txt"));
  assert.equal(rep.problems[0].message, "expected `;`");
  assert.equal(rep.problems[0].line, 15);
});

test("real output: a proof that went through has no goal and no error", () => {
  const rep = parseHuman(real("prove-proved.txt"));
  assert.equal(rep.goals.length, 0);
  assert.equal(rep.problems.length, 0);
});

test("a counterexample with several values, wrapped by the compiler", () => {
  const ce = counterexample(["x", "where it asks for `f a b`, at `known.args.a`", "= `1`, `known.args.b` = `2`, `known.n` = `-3`"]);
  assert.deepEqual(ce, [
    { name: "args.a", value: "1" },
    { name: "args.b", value: "2" },
    { name: "n", value: "-3" },
  ]);
  assert.deepEqual(counterexample(["the goal does not follow"]), []);
});

// Recorded from the rehearsal package of preview 2 (commit 12d8024f17b5), `cargo-rattle prove --message-format json`.
const lines = (n: string) =>
  json(n)
    .split("\n")
    .map((l) => parseJsonLine(l))
    .filter((x) => x !== undefined);

test("recorded JSON: a max with swapped branches is refused, with a counterexample at the line of the if", () => {
  const items = lines("real-refused.jsonl");
  const goals = items.filter((i): i is Goal => i.kind === "goal");
  assert.deepEqual(goals.map((g) => [g.declaration, g.name, g.status, g.file, g.line, g.column]), [
    ["max", "returns-clause-at_least_x", "refused", "src/main.rt", 7, 5],
    ["max", "returns-clause-at_least_y", "refused", "src/main.rt", 7, 5],
  ]);
  assert.equal(formatCounterexample(counterexample(goals[0].notes)), "args.x = 1, args.y = 0, if-x-y.value = 0");
  assert.equal(formatCounterexample(counterexample(goals[1].notes)), "args.y = 1, args.x = 0, if-x-y.value = 0");
  const fin = items[items.length - 1];
  assert.deepEqual(fin, { kind: "finished", verdict: "refused", exitStatus: 101, goals: 2, errors: 0, message: null });
});

test("recorded JSON: the proved function ends with the verdict proved and nothing else", () => {
  assert.deepEqual(lines("real-proved.jsonl"), [{ kind: "finished", verdict: "proved", exitStatus: 0, goals: 0, errors: 0, message: null }]);
});

test("recorded JSON: with no proofs/ the goals are open and the default tactic is offered", () => {
  const goals = lines("real-open.jsonl").filter((i): i is Goal => i.kind === "goal");
  assert.ok(goals.length >= 1);
  assert.ok(goals.every((g) => g.status === "open"));
  assert.ok(goals[0].paste.some((p) => p.purpose === "default_tactic"));
});

test("recorded JSON: an error that is not about goals has its place", () => {
  const e = lines("real-macro-error.jsonl")[0] as Problem;
  assert.deepEqual([e.kind, e.message, e.file, e.line, e.column], ["error", "a macro can't handle these tokens yet", "src/main.rt", 12, 5]);
});

test("recorded text and JSON agree on the same refused function", () => {
  const human = parseHuman(real("prove-refused-max.txt"), () => 5).goals;
  const viaJson = lines("real-refused.jsonl").filter((i): i is Goal => i.kind === "goal");
  const key = (g: Goal) => [g.declaration, g.name, g.line, formatCounterexample(counterexample(g.notes))];
  assert.deepEqual(human.map(key), viaJson.map(key));
  assert.deepEqual(human.map((g) => g.facts), viaJson.map((g) => g.facts));
});

// Recorded on the Windows test machine with the Windows package of preview 2, in the folder `C:\rattle\work dir\max proj`.
test("Windows: a check error has a relative address with forward slashes, whatever the folder is called", () => {
  const rep = parseHuman(real("win-check-error.txt"));
  const e = rep.problems[0];
  assert.deepEqual([e.message, e.file, e.line, e.column], ["this call takes 1 argument, but has 2", "src/main.rt", 14, 48]);
});

test("Windows: a drive letter and spaces in an address are kept whole", () => {
  const rep = parseHuman("error: boom\n --> C:\\rattle\\work dir\\max proj\\src\\main.rt:3:9\n  |\n");
  assert.deepEqual([rep.problems[0].file, rep.problems[0].line, rep.problems[0].column], ["C:\\rattle\\work dir\\max proj\\src\\main.rt", 3, 9]);
});

test("Windows: prove says that it is for Linux only, as a verdict of failed with a sentence", () => {
  const fin = parseJsonLine(json("real-win-prove.jsonl").trim());
  assert.ok(fin && fin.kind === "finished");
  assert.equal(fin.verdict, "failed");
  assert.match(fin.message ?? "", /`prove` is for Linux only/);
});

test("goalMessage: the counterexample first, then the goal, then what may be used", () => {
  const g = parseJsonLine(json("midpoint.jsonl").split("\n")[0]) as Goal;
  const lines = goalMessage(g).split("\n");
  assert.match(lines[0], /^Counterexample: args\.a = 2147483648, args\.b = 2147483648$/);
  assert.match(lines[1], /^Refused goal `overflow_add-result` of `midpoint`: /);
  const at = lines.indexOf("Known facts:");
  assert.ok(at > 1, "the known facts are in the message");
  assert.ok(lines.some((l) => /^ {2}requires: .*a ≤ b/.test(l)), lines.join("\n"));
  assert.ok(lines.some((l) => /^ {2}args: /.test(l)));
});

test("goalMessage: an open goal says where the answer goes, and a fact the compiler gave as given is marked", () => {
  const g: Goal = {
    kind: "goal", status: "open", declaration: "f", name: "g", message: "x < 3", facts: [{ name: "h", text: "x < 2", given: true }, { name: "long", text: "y".repeat(300), given: false }],
    notes: [], paste: [],
  };
  const m = goalMessage(g);
  assert.match(m, /^Open goal `g` of `f`: x < 3\nKnown facts:\n {2}h \(given\): x < 2\n {2}long: y{157}\.\.\.\nproofs\/ has no answer/);
  assert.equal(goalMessage({ ...g, facts: [] }).includes("Known facts"), false);
});

test("goalMessage: a fact over several lines keeps its lines under its name", () => {
  const g: Goal = {
    kind: "goal", status: "refused", declaration: "max", name: "g", message: "m",
    facts: [{ name: "if-x-y", text: "{ value : ℕ; branch :\n  if-x-y : { is : args.x < args.y; }\n  value-is : if-x-y.value ≡ args.x", given: false }],
    notes: [], paste: [],
  };
  assert.match(goalMessage(g), /Known facts:\n {2}if-x-y: \{ value : ℕ; branch :\n {4}if-x-y : \{ is : args\.x < args\.y; \}\n {4}value-is : if-x-y\.value ≡ args\.x$/);
});

test("preview 3: the tactic's new wording ('Take `x` = `0`: the hypotheses hold') gives the same values", () => {
  const notes = [
    "change the statement, or bring in a hypothesis that rules out the values shown \u2014 `grind_qf`: the goal does not follow.",
    "Take `known.args.x` = `0`, `known.y` = `3`: the hypotheses hold, and the goal fails, since `Rattle.hello.crate.contracts.double-ensures-as-written {\ud835\udcc1} record {} known.this-call`",
    "does not hold",
  ];
  assert.equal(formatCounterexample(counterexample(notes)), "args.x = 0, y = 3");
  assert.deepEqual(counterexample(["nothing to see"]), []);
});

const finished = (n: string) => json(n).split("\n").map((l) => parseJsonLine(l)).find((x): x is Finished => x?.kind === "finished")!;

test("JSON 0.1.0: a proof with assumed contracts or axioms is not shown as a plain proved", () => {
  const assumed = provedStatus(finished("rattle010-prove-assumed.jsonl"));
  assert.equal(assumed.text, "$(check) Rattle: proved up to assumptions");
  assert.match(assumed.tip, /foreign functions are taken on trust: ext::getpid\./);
  const axioms = provedStatus(finished("rattle010-prove-axioms.jsonl"));
  assert.equal(axioms.text, "$(check) Rattle: proved up to assumptions");
  assert.match(axioms.tip, /logic axioms: Prim\.Axiom\.lem\./);
});

test("a proof that left a target out does not say that every contract was proved", () => {
  const fin = parseJsonLine(JSON.stringify({ reason: "prove-finished", version: 1, verdict: "proved", exit_status: 0, goals: 0, errors: 0, message: null, targets_not_proved: [{ kind: "example", name: "demo" }] })) as Finished;
  const { tip } = provedStatus(fin);
  assert.doesNotMatch(tip, /Every contract/);
  assert.match(tip, /did not prove: example demo\./);
});

test("JSON: each other key that narrows a proved is said, and a plain proof stays plain", () => {
  const line = (extra: object) =>
    provedStatus(parseJsonLine(JSON.stringify({ reason: "prove-finished", version: 1, verdict: "proved", exit_status: 0, ...extra })) as Finished);
  assert.deepEqual(line({}), { text: "$(check) Rattle: proved", tip: "Every contract of the package was proved by the last run." });
  for (const [extra, said] of [
    [{ assumed_may_lack: true }, /may be more foreign functions/],
    [{ contracts_not_checked: [{ package: "dep", about: ["x"] }] }, /NOT checked: dep\./],
    [{ rust_dialect: ["r"] }, /Rust dialect.*: r\./],
    [{ taken: ["t"] }, /taken from a folder: t\./],
  ] as const) {
    const s = line(extra);
    assert.equal(s.text, "$(check) Rattle: proved up to assumptions");
    assert.match(s.tip, said);
  }
  const alone = line({ alone: ["a", "b", "c", "d", "e", "f", "g"] });
  assert.equal(alone.text, "$(check) Rattle: proved");
  assert.match(alone.tip, /libraries, so some checks did not run: a, b, c, d, e and 2 more\./);
});

test("JSON 0.1.0: a file that prove did not read gets a warning, and the verdict stays what it was", () => {
  const items = json("rattle010-prove-left-out.jsonl").split("\n").map((l) => parseJsonLine(l)).filter((x): x is Item => x !== undefined);
  const problems = leftOutProblems(items);
  assert.deepEqual(problems.map((p) => [p.file, p.severity, p.line]), [["proofs/NOTE.md", "warning", 1]]);
  assert.match(problems[0].message, /did not read this, so nothing in it is checked\.$/);
  assert.equal(judgeProve(items, 101).verdict, "refused");
});

test("JSON 0.1.0: a column counts characters, the editor counts UTF-16 units", () => {
  const e = parseJsonLine(json("rattle010-check-wide-column.jsonl").split("\n")[0]) as Problem;
  const line = "    /* ö 🦀🦀 */ let x: bool = a;";
  assert.equal(e.column, 30);
  assert.equal(columnIndex(line, e.column!), line.indexOf("= a") + 2);
  assert.equal(columnIndex("abc", 1), 0);
  assert.equal(columnIndex("abc", 9), 3);
});
