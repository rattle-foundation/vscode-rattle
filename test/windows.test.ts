// What can be proved on Windows with the proof kit, on Windows without it, with a preview and on macOS. On a made file system.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { FunctionInfo, lineState, parseStatus } from "../src/functions";
import { provedStatus } from "../src/messages";
import { Host, MAC_HELP, cannotStatus, compilerInUse, kitHelp, proveLens, provingHere, releasePage } from "../src/windows";

const w = path.win32;
const PKG = "C:\\rattle\\rattle-x86_64-windows";
const SCRIPT = `${PKG}\\cargo-rattle.exe`;
const HOME = "C:\\Users\\u";
const PROJECT = "C:\\work\\p";

function host(files: Record<string, string>, variables: Record<string, string> = {}, pathEntries: string[] = []): Host {
  return {
    platform: "win32",
    home: HOME,
    pathEntries,
    isFile: (p) => w.normalize(p) in files,
    isDir: () => false,
    variable: (n) => variables[n],
    readText: (p) => files[w.normalize(p)],
  };
}

/** A compiler package in `dir` */
function pkg(dir: string, version = "0.1.0", kit = false): Record<string, string> {
  return {
    [`${dir}\\rattle.exe`]: "",
    [`${dir}\\std\\std.rti`]: "",
    [`${dir}\\VERSION`]: `version ${version}\ncommit df87be9e853f\n`,
    ...(kit ? { [`${dir}\\prove\\KIT.json`]: "{}" } : {}),
  };
}

const proving = (h: Host) => provingHere("win32", h, SCRIPT, PROJECT);

test("Windows with the proof kit: Prove runs", () => {
  assert.deepEqual(proving(host(pkg(PKG, "0.1.0", true))), { how: "kit" });
});

test("Windows without the kit: the folder to unpack it in, and the version to take it from", () => {
  assert.deepEqual(proving(host(pkg(PKG))), { how: "no-kit", folder: PKG, version: "0.1.0" });
});

test("a preview package has no kit: the old answer", () => {
  assert.deepEqual(proving(host(pkg(PKG, "0.1.0-preview.4"))), { how: "windows-old" });
  // its cargo-rattle refuses `prove` whatever compiler is chosen
  const newer = "C:\\other";
  const files = { ...pkg(PKG, "0.1.0-preview.2"), ...pkg(newer, "0.1.0", true) };
  assert.deepEqual(proving(host(files, { RATTLE_COMPILER: newer })), { how: "windows-old" });
});

test("where no compiler can be told, Prove is offered and cargo-rattle says what is missing", () => {
  assert.deepEqual(proving(host({})), { how: "kit" });
  assert.deepEqual(provingHere("win32", host({}), undefined, PROJECT), { how: "kit" });
});

test("the kit is looked for beside the compiler in use, in the order of cargo-rattle", () => {
  const other = "C:\\other";
  const chosen = `${HOME}\\.rattle\\toolchains\\0.1.0`;
  const own = pkg(PKG);
  const in_ = (files: Record<string, string>, variables: Record<string, string> = {}, entries: string[] = []) =>
    compilerInUse(host(files, variables, entries), SCRIPT, PROJECT);
  assert.equal(in_(own), PKG);
  assert.equal(in_({ ...own, ...pkg(other) }, { RATTLE_COMPILER: other }), other);
  assert.equal(in_({ ...own, ...pkg(other) }, { RATTLE_COMPILER: `${other}\\rattle.exe` }), other);
  assert.equal(in_(own, { RATTLE_COMPILER: "C:\\nowhere" }), undefined, "cargo-rattle refuses, and takes no other");
  const byDefault = { ...own, ...pkg(chosen), [`${HOME}\\.rattle\\settings.toml`]: 'default_toolchain = "0.1.0"\n' };
  assert.equal(in_(byDefault), chosen);
  const pinned = `${HOME}\\.rattle\\toolchains\\mine`;
  assert.equal(in_({ ...byDefault, ...pkg(pinned), "C:\\work\\rattle-toolchain.toml": '[toolchain]\nchannel = "mine"\n' }), pinned, "the nearest file beats the default");
  assert.equal(in_({ ...byDefault, "C:\\work\\rattle-toolchain.toml": '[toolchain]\nchannel = "..\\\\.."\n' }), undefined);
  // the package of the script beats PATH, and PATH beats an unpacked package
  assert.equal(in_({ ...own, ...pkg(other) }, {}, [other]), PKG);
  const lib = `${HOME}\\Downloads\\rattle-x86_64-windows`;
  assert.equal(in_({ ...pkg(other), ...pkg(lib) }, {}, [other]), other);
  assert.equal(in_(pkg(lib)), lib);
  assert.equal(in_({ [`${PKG}\\rattle.exe`]: "" }), undefined, "a compiler without std is none");
});

test("what stands in the editor: with the kit, without it, with a preview, on a Mac", () => {
  assert.equal(proveLens({ how: "kit" }).title, "Prove");
  assert.match(proveLens({ how: "kit" }).tooltip, /x86-64 Linux, not about the \.exe/);
  assert.equal(proveLens({ how: "no-kit", folder: PKG }).title, "Prove (needs the proof kit)");
  assert.equal(proveLens({ how: "windows-old" }).title, "Prove (needs Linux)");
  assert.equal(proveLens({ how: "mac" }).title, "Prove (needs Linux)");
  assert.equal(cannotStatus({ how: "kit" }), undefined);
  assert.equal(cannotStatus({ how: "linux" }), undefined);
  assert.equal(cannotStatus({ how: "no-kit", folder: PKG })?.text, "$(info) Rattle: proof kit needed");
  assert.equal(cannotStatus({ how: "windows-old" })?.text, "$(info) Rattle: proofs need Linux");
  assert.match(cannotStatus({ how: "mac" })?.tip ?? "", /nothing on macOS/);
  assert.match(MAC_HELP, /nothing was started/);
  assert.deepEqual(provingHere("darwin", host({}), SCRIPT, PROJECT), { how: "mac" });
  assert.deepEqual(provingHere("linux", host({}), SCRIPT, PROJECT), { how: "linux" });
});

test("without the kit: which file, from which release, into which folder", () => {
  const text = kitHelp({ folder: PKG, version: "0.1.0" }, { wsl: false, docker: false });
  assert.match(text, /nothing was started/);
  assert.match(text, /rattle-x86_64-windows-prove\.zip/);
  assert.match(text, /the Rattle 0\.1\.0 release/);
  assert.ok(text.includes(`unpack it in ${PKG}, so that ${PKG}\\prove\\KIT.json exists`), text);
  assert.match(text, /not about the \.exe/);
  assert.doesNotMatch(text, /WSL|Docker|Without the kit/);
  assert.match(kitHelp({ folder: PKG }, { wsl: true, docker: true }), /WSL is installed.*Docker is on this PC/);
  assert.equal(releasePage("0.1.0"), "https://github.com/rattle-foundation/rattle/releases/tag/v0.1.0");
  assert.equal(releasePage(undefined), "https://github.com/rattle-foundation/rattle/releases");
});

test("a proof made on Windows is said to be about Linux", () => {
  assert.equal(provedStatus(undefined, true).text, "$(check) Rattle: proved for Linux");
  assert.match(provedStatus(undefined, true).tip, /not about the \.exe/);
  assert.equal(provedStatus({ upTo: ["x"] }, true).text, "$(check) Rattle: proved for Linux up to assumptions");
  assert.equal(provedStatus(undefined).text, "$(check) Rattle: proved");
  assert.doesNotMatch(provedStatus(undefined).tip, /\.exe/);
  const root = path.resolve(__dirname, "..", "..");
  const f = parseStatus(fs.readFileSync(path.join(root, "test", "fixtures", "json", "preview2-status-proved.json"), "utf8"))!.functions[0] as FunctionInfo;
  const here = { provedHere: true, changed: false, proving: false, goals: 0, here: "for-linux" as const };
  assert.equal(lineState(f, here).label, "$(pass) Proved for Linux");
  assert.match(lineState(f, here).detail, /not about the \.exe/);
  assert.equal(lineState({ ...f, state: "proved-up-to" }, here).label, "$(pass) Proved for Linux up to assumptions");
  assert.equal(lineState({ ...f, state: "proved-alone" }, here).label, "$(pass) Proved for Linux (this library alone)");
});

test("on a Mac a function with a contract is not shown as one proof away", () => {
  const f = { name: "p::f", short: "f", file: "src/main.rt", line: 1, state: "unproved", contract: ["ensures"], upTo: [] };
  const s = lineState(f, { provedHere: false, changed: false, proving: false, goals: 0, here: "never" });
  assert.equal(s.label, "$(info) Proofs need Linux");
  assert.equal(lineState({ ...f, state: "no-contract" }, { provedHere: false, changed: false, proving: false, goals: 0, here: "never" }).mark, "no-contract");
});
