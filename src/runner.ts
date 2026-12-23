// Starts cargo-rattle. Always an argument list and never a shell string; the working folder is the package's.

import { spawn, ChildProcess } from "node:child_process";
import { Command } from "./locate";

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

function lines(onLine: (l: string) => void): { push(chunk: string): void; flush(): void } {
  let pending = "";
  return {
    push(chunk) {
      pending += chunk;
      let i: number;
      while ((i = pending.indexOf("\n")) >= 0) {
        onLine(pending.slice(0, i).replace(/\r$/, ""));
        pending = pending.slice(i + 1);
      }
    },
    flush() {
      if (pending !== "") {
        onLine(pending.replace(/\r$/, ""));
        pending = "";
      }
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
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore", shell: false });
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
