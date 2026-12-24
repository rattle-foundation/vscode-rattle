// Finding `cargo-rattle` and `antt`. No dependency on VS Code, so that the tests can give it a fake file system.
//
// Order: the setting, then ~/.rattle/current (where the installer puts the compiler), then PATH.
// An entry of PATH that is empty or relative is skipped, as cargo-rattle skips it: a project that you open
// must not be able to put a program of its own in front.

import * as path from "node:path";

export interface Env {
  platform: NodeJS.Platform;
  home: string;
  /** The entries of PATH, as written */
  pathEntries: string[];
  isFile(p: string): boolean;
  isDir(p: string): boolean;
}

export type Origin = "setting" | "current" | "path";

export interface Command {
  /** The program to start */
  exe: string;
  /** What goes before the arguments (the script, when a Python starts it) */
  prefix: string[];
  /** The file that was found: the program, or the script */
  file: string;
  origin: Origin;
}

export type Located = { found: Command } | { missing: string };

const MIN_HELP = "https://rattle-foundation.github.io/install/";
export const INSTALL_URL = MIN_HELP;

function isAbsolute(env: Env, p: string): boolean {
  return env.platform === "win32" ? path.win32.isAbsolute(p) : path.posix.isAbsolute(p);
}

function join(env: Env, ...parts: string[]): string {
  return env.platform === "win32" ? path.win32.join(...parts) : path.posix.join(...parts);
}

function dirname(env: Env, p: string): string {
  return env.platform === "win32" ? path.win32.dirname(p) : path.posix.dirname(p);
}

/** Finds a Python for a script that Windows cannot start by itself. Never one in a relative place. */
function findPython(env: Env, scriptDir: string): { exe: string; args: string[] } | undefined {
  const own = join(env, scriptDir, "python", "python.exe");
  if (env.isFile(own)) {
    return { exe: own, args: [] };
  }
  for (const [name, args] of [
    ["py.exe", ["-3"]],
    ["python.exe", []],
  ] as const) {
    for (const dir of env.pathEntries) {
      if (dir === "" || !isAbsolute(env, dir)) {
        continue;
      }
      const f = join(env, dir, name);
      if (env.isFile(f)) {
        return { exe: f, args: [...args] };
      }
    }
  }
  return undefined;
}

function commandFor(env: Env, file: string, origin: Origin): Command | { noPython: string } {
  if (env.platform !== "win32" || /\.exe$/i.test(file)) {
    return { exe: file, prefix: [], file, origin };
  }
  if (/\.(cmd|bat)$/i.test(file)) {
    return { noPython: file }; // a shell string would be needed; the script beside it is what to start
  }
  const py = findPython(env, dirname(env, file));
  if (!py) {
    return { noPython: file };
  }
  return { exe: py.exe, prefix: [...py.args, file], file, origin };
}

function namesIn(env: Env, dir: string, base: string): string | undefined {
  const names = env.platform === "win32" ? [`${base}.exe`, base] : [base];
  for (const n of names) {
    const f = join(env, dir, n);
    if (env.isFile(f)) {
      return f;
    }
  }
  return undefined;
}

function search(env: Env, base: string, setting: string): { file: string; origin: Origin } | undefined {
  const s = setting.trim();
  if (s !== "") {
    if (env.isFile(s)) {
      return { file: s, origin: "setting" };
    }
    if (env.isDir(s)) {
      const f = namesIn(env, s, base);
      if (f) {
        return { file: f, origin: "setting" };
      }
    }
    return undefined; // a setting that names nothing is an error to show, not a reason to look elsewhere
  }
  if (env.home !== "") {
    const f = namesIn(env, join(env, env.home, ".rattle", "current"), base);
    if (f) {
      return { file: f, origin: "current" };
    }
  }
  for (const dir of env.pathEntries) {
    if (dir === "" || !isAbsolute(env, dir)) {
      continue;
    }
    const f = namesIn(env, dir, base);
    if (f) {
      return { file: f, origin: "path" };
    }
  }
  return undefined;
}

export function locateCargoRattle(env: Env, setting: string): Located {
  const hit = search(env, "cargo-rattle", setting);
  if (!hit) {
    return {
      missing:
        setting.trim() !== ""
          ? `The setting rattle.compilerPath (${setting.trim()}) has no cargo-rattle in it. Rattle 0.1.0-preview.2 or later has one: ${INSTALL_URL}`
          : `Rattle is not installed here: install it from ${INSTALL_URL}.`,
    };
  }
  const c = commandFor(env, hit.file, hit.origin);
  if ("noPython" in c) {
    return { missing: `cargo-rattle at ${hit.file} needs Python 3.11 or later, which was not found on PATH.` };
  }
  return { found: c };
}

/** `rattle-lsp` for .rt files: the setting, ~/.rattle/current, PATH. */
export function locateRattleLsp(env: Env, setting: string): string | undefined {
  return search(env, "rattle-lsp", setting)?.file;
}

/** `antt` lies beside `cargo-rattle` in a Rattle package for Linux; otherwise the setting, ~/.rattle/current, PATH. */
export function locateAntt(env: Env, setting: string, beside?: Command): string | undefined {
  if (setting.trim() !== "") {
    return search(env, "antt", setting)?.file;
  }
  if (beside) {
    const f = namesIn(env, dirname(env, beside.file), "antt");
    if (f) {
      return f;
    }
  }
  return search(env, "antt", "")?.file;
}
