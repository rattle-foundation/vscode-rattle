import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Goal, Item, goalMessage, judgeProve, parseJsonLine, plain } from "../src/messages";
import { MAX_LINE, lines } from "../src/runner";

const read = (...ls: string[]): Item[] => ls.map((l) => parseJsonLine(l)).filter((x): x is Item => x !== undefined);
const proved = '{"reason":"prove-finished","version":1,"verdict":"proved","exit_status":0,"goals":0,"errors":0,"message":null}';
const refused = '{"reason":"prove-finished","version":1,"verdict":"refused","exit_status":101,"goals":1,"errors":0,"message":null}';
const goal = '{"reason":"goal","version":1,"id":0,"status":"refused","declaration":"f","name":"g","message":"x","file":"src/main.rt","line":3,"column":1,"facts":[],"notes":[],"paste":[]}';

test("a proved run is proved only when the whole answer agrees", () => {
  assert.deepEqual(judgeProve(read(proved), 0), { verdict: "proved" });
  // the verdict word alone, with the process failing or a goal beside it, is not a proof
  assert.equal(judgeProve(read(proved), 1).verdict, "unclear");
  assert.equal(judgeProve(read(proved), null).verdict, "unclear");
  assert.equal(judgeProve(read(goal, proved), 0).verdict, "unclear");
  assert.equal(judgeProve(read(proved.replace('"exit_status":0', '"exit_status":101')), 0).verdict, "unclear");
  assert.equal(judgeProve(read(proved.replace('"goals":0', '"goals":2')), 0).verdict, "unclear");
});

test("a forged verdict line cannot make a run proved", () => {
  // a package that gets a line of its own onto standard output ahead of the real last line
  assert.equal(judgeProve(read(proved, refused), 101).verdict, "unclear");
  assert.equal(judgeProve(read(proved, proved), 0).verdict, "unclear");
  // text after the last line
  assert.equal(judgeProve(read(proved, goal), 0).verdict, "unclear");
  // no verdict at all
  assert.equal(judgeProve(read(goal), 101).verdict, "unclear");
  assert.equal(judgeProve([], 0).verdict, "unclear");
});

test("the compiler's own refusal is passed on", () => {
  assert.equal(judgeProve(read(goal, refused), 101).verdict, "refused");
});

test("plain: control characters and reordering marks go, a link form is broken, the length is capped", () => {
  assert.equal(plain("a\u001b[31mb\u0007"), "a[31mb");
  assert.equal(plain("see [here](https://example.org/x)"), "see [here] (https://example.org/x)");
  assert.equal(plain("x\u202Eevil\u202C y"), "xevil y");
  assert.equal(plain("one\ntwo\r\nthree"), "one two three");
  assert.equal(plain("a".repeat(2000)).length, 600);
  assert.ok(plain("a".repeat(2000)).endsWith("..."));
});

test("preview 3: the last line of check is read, and a new reason or field changes nothing", () => {
  const fin = parseJsonLine('{"reason":"check-finished","version":1,"verdict":"refused","proved":false,"exit_status":101,"errors":2,"warnings":1,"seconds":0.08,"message":null,"cycle":4}');
  assert.deepEqual(fin, { kind: "check-finished", verdict: "refused", exitStatus: 101, errors: 2, warnings: 1, message: null });
  assert.equal(parseJsonLine('{"reason":"proof-state","version":1,"state":"stale","changed":["hello::double"],"cycle":4}'), undefined);
  assert.equal(parseJsonLine('{"reason":"watch-stopped","version":1}'), undefined);
  assert.equal(parseJsonLine('{"reason":"run-finished","version":1,"exit_status":0,"output":"x"}'), undefined);
  // a check line of a version that is not known is refused, as a goal is
  assert.throws(() => parseJsonLine('{"reason":"check-finished","version":2}'));
});

test("preview 3: broken_by becomes one sentence under the goal, null or absent adds nothing", () => {
  const withBB = (bb: string) => parseJsonLine(goal.replace('"paste":[]', `"paste":[],"broken_by":${bb}`)) as Goal;
  const ran = withBB('{"how":"ran","function":"distance","place":"src/lib.rt:4","what":"w","values":[],"caveat":null,"ran":null,"text":"broken by: `distance` (src/lib.rt:4), w: I ran distance(0, 1): it returns 4294967295."}');
  assert.equal(ran.brokenBy?.how, "ran");
  assert.match(goalMessage(ran), /^Broken by: `distance`/);
  const fits = withBB('{"how":"fits","text":"values at this goal: a = 1."}');
  assert.match(goalMessage(fits), /^Values at this goal: a = 1\./);
  for (const none of ["null", '"a string"', "7", '{"how":"ran"}', '{"text":""}']) {
    assert.equal(withBB(none).brokenBy, undefined);
    assert.doesNotMatch(goalMessage(withBB(none)), /roken by|alues at this goal/);
  }
  assert.equal((parseJsonLine(goal) as Goal).brokenBy, undefined);
});

test("a line of megabytes is cut, and the next line is whole again", () => {
  const got: string[] = [];
  const l = lines((x) => got.push(x));
  l.push("short\n");
  l.push("x".repeat(MAX_LINE + 10));
  l.push("y".repeat(500) + "\nnext\n");
  l.flush();
  assert.equal(got.length, 3);
  assert.equal(got[0], "short");
  assert.ok(got[1].endsWith(" [line cut]") && got[1].length < MAX_LINE + 20);
  assert.equal(got[2], "next");
});
