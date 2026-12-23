import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { FilterResult, interpretFormat, listsFmt, sentence } from "../src/fmt";

const real = (n: string) => fs.readFileSync(path.join(__dirname, "..", "..", "test", "fixtures", "real", n), "utf8");

const done = (over: Partial<FilterResult>): FilterResult => ({ exitStatus: 0, stdout: Buffer.alloc(0), stderr: "", stopped: false, timedOut: false, ...over });

test("the help of preview 2 has no fmt, the help of the second round has", () => {
  assert.equal(listsFmt(real("help-preview2.txt")), false);
  assert.equal(listsFmt(real("help-round2.txt")), true);
});

test("a command that only contains the letters is not fmt", () => {
  assert.equal(listsFmt("usage: cargo rattle [-h] {build,rustfmt,run} ..."), false);
  assert.equal(listsFmt("usage: cargo rattle [-h] {build,fmt,run} ..."), true);
  assert.equal(listsFmt(""), false);
});

test("exit 0: the new text, or nothing to do when it is the same", () => {
  assert.deepEqual(interpretFormat(done({ stdout: Buffer.from("fn a() {}\n") }), "fn  a(){}\n"), { kind: "text", text: "fn a() {}\n" });
  assert.deepEqual(interpretFormat(done({ stdout: Buffer.from("fn a() {}\n") }), "fn a() {}\n"), { kind: "same" });
});

test("the line ends that come back are the ones that were sent: CRLF stays CRLF", () => {
  const f = interpretFormat(done({ stdout: Buffer.from("fn a() {}\r\n") }), "fn  a(){}\r\n");
  assert.deepEqual(f, { kind: "text", text: "fn a() {}\r\n" });
});

test("multi-byte characters survive the round trip", () => {
  const f = interpretFormat(done({ stdout: Buffer.from("// ∀ x ≤ y, 𝔸\nfn a() {}\n", "utf8") }), "// ∀ x ≤ y, 𝔸\nfn  a(){}\n");
  assert.deepEqual(f, { kind: "text", text: "// ∀ x ≤ y, 𝔸\nfn a() {}\n" });
});

test("a syntax error is a message, and the text is not touched", () => {
  const f = interpretFormat(done({ exitStatus: 1, stderr: "error: <stdin>: line 3: syntax error (expected `;`)\n" }), "fn a( {");
  assert.deepEqual(f, { kind: "error", message: "line 3: syntax error (expected `;`)" });
});

test("a package without rattle_format says so in its own words", () => {
  const f = interpretFormat(done({ exitStatus: 1, stderr: "cargo rattle: the compiler package in /x has no `rattle_format`: it comes with the packages after preview 2\n" }), "x");
  assert.equal(f.kind, "error");
  assert.match((f as { message: string }).message, /^the compiler package in \/x has no `rattle_format`/);
});

test("an error without words, no output for a text that has some, and a start that failed", () => {
  assert.match((interpretFormat(done({ exitStatus: 7 }), "x") as { message: string }).message, /status 7/);
  assert.match((interpretFormat(done({ stdout: Buffer.alloc(0) }), "fn a() {}") as { message: string }).message, /returned no text/);
  assert.deepEqual(interpretFormat(done({ stdout: Buffer.alloc(0) }), "  \n"), { kind: "same" });
  assert.match((interpretFormat(done({ exitStatus: null, failure: "spawn ENOENT" }), "x") as { message: string }).message, /could not be started/);
  assert.match((interpretFormat(done({ exitStatus: null, timedOut: true }), "x") as { message: string }).message, /too long/);
  assert.deepEqual(interpretFormat(done({ exitStatus: null, stopped: true }), "x"), { kind: "stopped" });
});

test("bytes that are not UTF-8 are not put into a file", () => {
  const f = interpretFormat(done({ stdout: Buffer.from([0x66, 0x6e, 0xff, 0xfe]) }), "fn");
  assert.equal(f.kind, "error");
});

test("sentence takes the first line and cuts a very long one", () => {
  assert.equal(sentence("\n\nerror: <stdin>: boom\nmore\n"), "boom");
  assert.ok(sentence("x".repeat(1000)).length <= 400);
  assert.equal(sentence(""), "");
});
