import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Env, locateRattleLsp } from "../src/locate";

function fake(platform: NodeJS.Platform, files: string[], dirs: string[], pathEntries: string[], home = "/home/u"): Env {
  return {
    platform,
    home,
    pathEntries,
    isFile: (p) => files.includes(p),
    isDir: (p) => dirs.includes(p),
  };
}

// ---------------------------------------------------------------------------
// locateRattleLsp
// ---------------------------------------------------------------------------

test("rattle-lsp: the setting wins over ~/.rattle/current and PATH", () => {
  const files = ["/opt/r/rattle-lsp", "/home/u/.rattle/current/rattle-lsp", "/usr/bin/rattle-lsp"];
  const env = fake("linux", files, ["/opt/r"], ["/usr/bin"]);
  assert.equal(locateRattleLsp(env, "/opt/r/rattle-lsp"), "/opt/r/rattle-lsp");
});

test("rattle-lsp: found in ~/.rattle/current when no setting", () => {
  const files = ["/home/u/.rattle/current/rattle-lsp", "/usr/bin/rattle-lsp"];
  const env = fake("linux", files, [], ["/usr/bin"]);
  assert.equal(locateRattleLsp(env, ""), "/home/u/.rattle/current/rattle-lsp");
});

test("rattle-lsp: found on PATH when nothing else", () => {
  const env = fake("linux", ["/usr/local/bin/rattle-lsp"], [], ["/usr/local/bin"]);
  assert.equal(locateRattleLsp(env, ""), "/usr/local/bin/rattle-lsp");
});

test("rattle-lsp: undefined when not found anywhere", () => {
  const env = fake("linux", [], [], ["/usr/bin"]);
  assert.equal(locateRattleLsp(env, ""), undefined);
});

test("rattle-lsp: a setting that names nothing returns undefined, does not fall through", () => {
  const env = fake("linux", ["/usr/bin/rattle-lsp"], [], ["/usr/bin"]);
  assert.equal(locateRattleLsp(env, "/nowhere/rattle-lsp"), undefined);
});

test("rattle-lsp: setting can be a directory", () => {
  const env = fake("linux", ["/opt/r/rattle-lsp"], ["/opt/r"], []);
  assert.equal(locateRattleLsp(env, "/opt/r"), "/opt/r/rattle-lsp");
});

test("rattle-lsp: relative PATH entries are skipped", () => {
  const env = fake("linux", ["bin/rattle-lsp", "rattle-lsp"], [], ["", "bin", "."]);
  assert.equal(locateRattleLsp(env, ""), undefined);
});

test("rattle-lsp: on Windows, .exe is tried first", () => {
  const env = fake("win32", ["C:\\r\\rattle-lsp.exe"], ["C:\\r"], [], "C:\\Users\\u");
  assert.equal(locateRattleLsp(env, "C:\\r"), "C:\\r\\rattle-lsp.exe");
});

test("rattle-lsp: whitespace-only setting is treated as empty", () => {
  const env = fake("linux", ["/home/u/.rattle/current/rattle-lsp"], [], []);
  assert.equal(locateRattleLsp(env, "   "), "/home/u/.rattle/current/rattle-lsp");
});
