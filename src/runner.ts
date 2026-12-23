// Starts cargo-rattle. Always an argument list and never a shell string; the working folder is the package's.

import { spawn, ChildProcess } from "node:child_process";
import * as path from "node:path";
import { Command } from "./locate";
import type { FilterResult } from "./fmt";

export interface RunResult {
  exitStatus: number | null;
  /** The program could not be started, or it was stopped */
  failure?: string;
  stopped: boolean;
}

export interface Running {
  done: Promise<RunResult>;
  stop(): void;
}

/** The longest line that is kept whole. A package that makes the compiler print a line of megabytes must not fill the memory of the editor. */
export const MAX_LINE = 1 << 20;

export function lines(onLine: (l: string) => void): { push(chunk: string): void; flush(): void } {
  let pending = "";
  let skipping = false; // inside a line that was cut at MAX_LINE: ignore the rest of it
  return {
    push(chunk) {
      pending += chunk;
      let i: number;
      while ((i = pending.indexOf("\n")) >= 0) {
        if (skipping) {
          skipping = false;
        } else {
          onLine(pending.slice(0, i).replace(/\r$/, ""));
        }
        pending = pending.slice(i + 1);
      }
      if (pending.length > MAX_LINE) {
        if (!skipping) {
          onLine(pending.slice(0, MAX_LINE) + " [line cut]");
        }
        skipping = true;
        pending = "";
      }
    },
    flush() {
      if (pending !== "" && !skipping) {
        onLine(pending.replace(/\r$/, ""));
      }
      pending = "";
    },
  };
}

export function run(
  cmd: Command,
  args: string[],
  cwd: string,
  onStdout: (line: string) => void,
  onStderr: (line: string) => void,
): Running {
  let child: ChildProcess | undefined;
  let stopped = false;
  const done = new Promise<RunResult>((resolve) => {
    const out = lines(onStdout);
    const err = lines(onStderr);
    try {
      child = spawn(cmd.exe, [...cmd.prefix, ...args], {
        cwd,
        shell: false,
        windowsHide: true,
        // its own process group on Linux and macOS, so that stop() ends the compiler and the checker under cargo-rattle too
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NO_COLOR: "1", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      });
    } catch (e) {
      resolve({ exitStatus: null, failure: String(e), stopped: false });
      return;
    }
    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (d: string) => out.push(d));
    child.stderr!.on("data", (d: string) => err.push(d));
    child.on("error", (e) => resolve({ exitStatus: null, failure: e.message, stopped }));
    child.on("close", (code) => {
      out.flush();
      err.flush();
      resolve({ exitStatus: code, stopped });
    });
  });
  return {
    done,
    stop() {
      stopped = true;
      killTree(child);
    },
  };
}

function killTree(child: ChildProcess | undefined): void {
  if (!child || child.pid === undefined || child.exitCode !== null) {
    return;
  }
  if (process.platform === "win32") {
    // taskkill /T ends the children too; an argument list, no shell
    // by its full path: a bare name is looked for in the current folder first, and that can be a folder somebody else made
    const taskkill = path.win32.join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32", "taskkill.exe");
    spawn(taskkill, ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", shell: false });
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill();
  }
}

/** The whole output of a short command */
export async function capture(cmd: Command, args: string[], cwd: string): Promise<{ text: string; exitStatus: number | null }> {
  let text = "";
  const r = await run(
    cmd,
    args,
    cwd,
    (l) => (text += l + "\n"),
    (l) => (text += l + "\n"),
  ).done;
  return { text, exitStatus: r.exitStatus };
}

/**
 * A program that reads standard input and answers on standard output, as a filter: the text goes in as bytes and the answer comes
 * back as bytes, so that no line end is turned and no character is cut at a chunk border. Stops after `timeoutMs`, or when `cancel`
 * fires; the whole process tree ends then.
 */
export function filter(
  cmd: Command,
  args: string[],
  cwd: string,
  input: Buffer,
  timeoutMs: number,
  onCancel?: (stop: () => void) => void,
): Promise<FilterResult> {
  return new Promise<FilterResult>((resolve) => {
    let child: ChildProcess;
    let stopped = false;
    let timedOut = false;
    const chunks: Buffer[] = [];
    let stderr = "";
    try {
      child = spawn(cmd.exe, [...cmd.prefix, ...args], {
        cwd,
        shell: false,
        windowsHide: true,
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, NO_COLOR: "1", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      });
    } catch (e) {
      resolve({ exitStatus: null, stdout: Buffer.alloc(0), stderr: "", failure: String(e), stopped: false, timedOut: false });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    onCancel?.(() => {
      stopped = true;
      killTree(child);
    });
    child.stdout!.on("data", (d: Buffer) => chunks.push(d));
    child.stderr!.setEncoding("utf8");
    child.stderr!.on("data", (d: string) => {
      if (stderr.length < 1 << 20) {
        stderr += d;
      }
    });
    child.stdin!.on("error", () => undefined); // the program ended before it read everything: its exit status says why
    child.stdin!.end(input);
    child.on("error", (e) =>
      resolve({ exitStatus: null, stdout: Buffer.alloc(0), stderr, failure: e.message, stopped, timedOut }),
    );
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitStatus: code, stdout: Buffer.concat(chunks), stderr, stopped, timedOut });
    });
  });
}
