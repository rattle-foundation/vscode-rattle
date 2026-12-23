import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Env, locateAntt, locateCargoRattle } from "../src/locate";

function fake(platform: NodeJS.Platform, files: string[], dirs: string[], pathEntries: string[], home = "/home/u"): Env {
  return {
    platform,
    home,
    pathEntries,
    isFile: (p) => files.includes(p),
    isDir: (p) => dirs.includes(p),
  };
}

test("the setting wins, then ~/.rattle/current, then PATH", () => {
  const files = ["/opt/r/cargo-rattle", "/home/u/.rattle/current/cargo-rattle", "/usr/bin/cargo-rattle"];
  const dirs = ["/opt/r"];
  const both = locateCargoRattle(fake("linux", files, dirs, ["/usr/bin"]), "/opt/r");
  assert.ok("found" in both && both.found.file === "/opt/r/cargo-rattle" && both.found.origin === "setting");
  const cur = locateCargoRattle(fake("linux", files, dirs, ["/usr/bin"]), "");
  assert.ok("found" in cur && cur.found.origin === "current");
  const onPath = locateCargoRattle(fake("linux", ["/usr/bin/cargo-rattle"], [], ["/usr/bin"]), "");
  assert.ok("found" in onPath && onPath.found.origin === "path");
});

test("a relative or empty PATH entry is never searched", () => {
  const env = fake("linux", ["bin/cargo-rattle", "cargo-rattle"], [], ["", "bin", "."]);
  const r = locateCargoRattle(env, "");
  assert.ok("missing" in r);
  assert.match(r.missing, /https:\/\/rattle-foundation\.github\.io\/install\//);
});

test("a setting that names nothing is an error, not a reason to look elsewhere", () => {
  const env = fake("linux", ["/usr/bin/cargo-rattle"], [], ["/usr/bin"]);
  const r = locateCargoRattle(env, "/nowhere");
  assert.ok("missing" in r && /rattle\.compilerPath/.test(r.missing));
});

test("on Windows the script is started by a Python, never through a shell", () => {
  const files = ["C:\\r\\cargo-rattle", "C:\\Windows\\py.exe"];
  const env = fake("win32", files, ["C:\\r"], ["C:\\Windows"], "C:\\Users\\u");
  const r = locateCargoRattle(env, "C:\\r");
  assert.ok("found" in r);
  assert.equal(r.found.exe, "C:\\Windows\\py.exe");
  assert.deepEqual(r.found.prefix, ["-3", "C:\\r\\cargo-rattle"]);
});

test("on Windows a .exe is started as it is, and the python beside the package comes first", () => {
  const exe = locateCargoRattle(fake("win32", ["C:\\r\\cargo-rattle.exe"], ["C:\\r"], [], "C:\\Users\\u"), "C:\\r");
  assert.ok("found" in exe && exe.found.exe === "C:\\r\\cargo-rattle.exe" && exe.found.prefix.length === 0);
  const own = locateCargoRattle(
    fake("win32", ["C:\\r\\cargo-rattle", "C:\\r\\python\\python.exe"], ["C:\\r"], [], "C:\\Users\\u"),
    "C:\\r",
  );
  assert.ok("found" in own && own.found.exe === "C:\\r\\python\\python.exe");
});

test("antt is found beside cargo-rattle first", () => {
  const files = ["/opt/r/cargo-rattle", "/opt/r/antt", "/usr/bin/antt"];
  const env = fake("linux", files, ["/opt/r"], ["/usr/bin"]);
  const r = locateCargoRattle(env, "/opt/r");
  assert.ok("found" in r);
  assert.equal(locateAntt(env, "", r.found), "/opt/r/antt");
  assert.equal(locateAntt(env, ""), "/usr/bin/antt");
});
