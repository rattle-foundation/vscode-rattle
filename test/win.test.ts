// Runs only on Windows, with RATTLE_WIN_PKG = the unpacked Windows package (with a `python` folder beside cargo-rattle.exe).
// Real file system, real processes: finding cargo-rattle through the setting, through %USERPROFILE%\.rattle\current and through PATH,
// reading its output in a folder with spaces, and stopping a process tree.
import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { Command, Env, locateAntt, locateCargoRattle } from "../src/locate";
import { capture, run } from "../src/runner";
import { Goal, judgeProve, parseHuman, parseJsonLine } from "../src/messages";
import { Host, provingHere } from "../src/windows";

const pkg = process.env.RATTLE_WIN_PKG;
const skip = process.platform !== "win32" || !pkg ? "needs Windows and RATTLE_WIN_PKG" : false;

const env = (home: string, pathEntries: string[]): Env => ({
  platform: "win32",
  home,
  pathEntries,
  isFile: (p) => fs.existsSync(p) && fs.statSync(p).isFile(),
  isDir: (p) => fs.existsSync(p) && fs.statSync(p).isDirectory(),
});

function found(r: ReturnType<typeof locateCargoRattle>): Command {
  assert.ok("found" in r, JSON.stringify(r));
  return r.found;
}

test("the setting, as a folder and as the program", { skip }, () => {
  const e = env("C:\\nowhere", []);
  const a = found(locateCargoRattle(e, pkg!));
  assert.equal(a.origin, "setting");
  assert.equal(path.basename(a.file).toLowerCase(), "cargo-rattle.exe");
  assert.deepEqual(a.prefix, []);
  const b = found(locateCargoRattle(e, a.file));
  assert.equal(b.file, a.file);
});

test("%USERPROFILE%\\.rattle\\current, a junction to the package", { skip }, () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "home with space "));
  fs.mkdirSync(path.join(home, ".rattle"));
  fs.symlinkSync(pkg!, path.join(home, ".rattle", "current"), "junction");
  const c = found(locateCargoRattle(env(home, []), ""));
  assert.equal(c.origin, "current");
  assert.match(c.file.toLowerCase(), /cargo-rattle\.exe$/);
});

test("PATH, and a relative entry of PATH is not used", { skip }, () => {
  const c = found(locateCargoRattle(env("C:\\nowhere", ["", ".", pkg!]), ""));
  assert.equal(c.origin, "path");
  process.chdir(pkg!); // a relative entry would now find it
  const none = locateCargoRattle(env("C:\\nowhere", [".", ""]), "");
  assert.ok("missing" in none);
});

test("antt is not in the Windows package, and is said so by returning nothing", { skip }, () => {
  const c = found(locateCargoRattle(env("C:\\nowhere", []), pkg!));
  assert.equal(locateAntt(env("C:\\nowhere", []), "", c), undefined);
});

test("cargo-rattle runs, new + check in a folder with spaces, and an error has its address", { skip }, async () => {
  const c = found(locateCargoRattle(env("C:\\nowhere", []), pkg!));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "a folder with spaces "));
  const v = await capture(c, ["--version"], base);
  assert.match(v.text, /cargo[ -]rattle 0\.1\.0/);
  assert.equal((await capture(c, ["new", "max proj", "--name", "maxproj"], base)).exitStatus, 0);
  const proj = path.join(base, "max proj");
  const main = path.join(proj, "src", "main.rt");
  fs.writeFileSync(main, fs.readFileSync(main, "utf8").replace("double(21)", "double(21, 3)"));
  const r = await capture(c, ["check"], proj);
  assert.equal(r.exitStatus, 101);
  const e = parseHuman(r.text).problems.find((p) => p.file !== undefined)!;
  assert.deepEqual([e.file, e.line], ["src/main.rt", 14]);
  assert.ok(fs.existsSync(path.join(proj, e.file!)), "the address leads to the file when joined to the package folder");
});

const withKit = fs.existsSync(path.join(pkg ?? "", "prove", "KIT.json"));

const host = (): Host => ({
  ...env("C:\\nowhere", []),
  variable: () => undefined,
  readText: (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : undefined),
});

test("without the proof kit: the extension sees it, and cargo-rattle says which file and folder", { skip: skip || (withKit ? "this package has its kit" : false) }, async () => {
  const c = found(locateCargoRattle(env("C:\\nowhere", []), pkg!));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "p "));
  await capture(c, ["new", "p1"], base);
  const project = path.join(base, "p1");
  assert.deepEqual(provingHere("win32", host(), c.file, project), { how: "no-kit", folder: path.dirname(c.file), version: "0.1.0" });
  const r = await capture(c, ["prove", "--message-format", "json"], project);
  assert.equal(r.exitStatus, 1);
  assert.match(r.text, /has no proof kit.*rattle-x86_64-windows-prove\.zip/);
});

const wrong = "#[total]\nfn double(x: u8) -> u32\n    requires { x < 128 }\n    ensures { result ≡ x + x + 1 }\n{\n    let y = x as u32;\n    y + y\n}\n\nfn main() {}\n";

test("with the proof kit: a real proof, and a wrong contract is refused with its goal", { skip: skip || (withKit ? false : "this package has no proof kit"), timeout: 900000 }, async () => {
  const c = found(locateCargoRattle(env("C:\\nowhere", []), pkg!));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kit proof "));
  await capture(c, ["new", "p1"], base);
  const project = path.join(base, "p1");
  assert.deepEqual(provingHere("win32", host(), c.file, project), { how: "kit" });
  const prove = async () => {
    const r = await capture(c, ["prove", "--message-format", "json"], project);
    const items = r.text.split("\n").map((l) => parseJsonLine(l.trim())).filter((i) => i !== undefined);
    return { items, verdict: judgeProve(items, r.exitStatus).verdict, text: r.text };
  };
  const good = await prove();
  assert.equal(good.verdict, "proved", good.text);
  fs.writeFileSync(path.join(project, "src", "main.rt"), wrong);
  const bad = await prove();
  assert.equal(bad.verdict, "refused", bad.text);
  const goal = bad.items.find((i) => i.kind === "goal") as Goal;
  assert.ok(goal, bad.text);
  assert.ok(fs.existsSync(path.resolve(project, goal.file!)), goal.file);
});

test("stop ends the whole tree of a run, not only its first process", { skip }, async () => {
  const cmd: Command = { exe: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"), prefix: ["/c", "ping", "-n", "60", "127.0.0.1"], file: "cmd", origin: "path" };
  const pings = () => {
    try {
      return execFileSync("tasklist", ["/FI", "IMAGENAME eq PING.EXE", "/NH"], { encoding: "utf8" }).split("\n").filter((l) => /PING\.EXE/i.test(l)).length;
    } catch {
      return -1;
    }
  };
  const before = pings();
  const r = run(cmd, [], os.tmpdir(), () => undefined, () => undefined);
  await new Promise((res) => setTimeout(res, 3000));
  assert.equal(pings(), before + 1, "the child of cmd.exe is running");
  r.stop();
  const result = await r.done;
  assert.equal(result.stopped, true);
  await new Promise((res) => setTimeout(res, 2000));
  assert.equal(pings(), before, "no process of the tree is left");
});

test("fmt --stdin through the filter: CRLF stays CRLF, a syntax error is a sentence (a package that has rattle_format)", { skip: skip || (fs.existsSync(path.join(pkg ?? "", "rattle_format.exe")) ? false : "this package has no rattle_format.exe") }, async () => {
  const { filter } = await import("../src/runner");
  const { interpretFormat, listsFmt } = await import("../src/fmt");
  const c = found(locateCargoRattle(env("C:\\nowhere", []), pkg!));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fmt dir "));
  const help = await capture(c, ["--help"], base);
  assert.equal(listsFmt(help.text), true);
  const input = "fn  main( ){\r\nlet x:u8=1;\r\n}\r\n";
  const r = interpretFormat(await filter(c, ["fmt", "--stdin"], base, Buffer.from(input, "utf8"), 60000), input);
  assert.equal(r.kind, "text");
  const text = (r as { text: string }).text;
  assert.equal(/(^|[^\r])\n/.test(text), false, "every line end is CRLF");
  assert.match(text, /fn main\(\)/);
  const bad = "fn (\r\n";
  const e = interpretFormat(await filter(c, ["fmt", "--stdin"], base, Buffer.from(bad, "utf8"), 60000), bad);
  assert.equal(e.kind, "error");
  console.log("windows fmt error: " + (e as { message: string }).message);
});
