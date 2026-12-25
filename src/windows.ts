// What to say on Windows to somebody who asks for a proof. Looks for files only; starts nothing.

import * as path from "node:path";
import type { Env } from "./locate";

export interface Linux {
  wsl: boolean;
  docker: boolean;
}

/**
 * Windows has `System32\\wsl.exe` also where WSL was never installed: it only says how to install it. WSL that was installed
 * (`wsl --install`) has its own program under `Program Files\\WSL`.
 */
export function linuxHere(env: Env, programFiles: string): Linux {
  return {
    wsl: env.isFile(path.win32.join(programFiles, "WSL", "wsl.exe")),
    docker: env.pathEntries.some((d) => d !== "" && path.win32.isAbsolute(d) && env.isFile(path.win32.join(d, "docker.exe"))),
  };
}

export function windowsHelp(l: Linux): string {
  const ways: string[] = [];
  if (l.wsl) {
    ways.push("WSL is installed on this PC: with a Linux distribution in it, open this folder there and install Rattle for Linux inside it.");
  }
  if (l.docker) {
    ways.push("Docker is on this PC: you can also run the Linux package in a Linux container.");
  }
  if (ways.length === 0) {
    ways.push("To prove, use Linux: WSL, a container or another machine, with Rattle for Linux installed in it.");
  }
  return `Rattle proves on Linux only, so nothing was started. ${ways.join(" ")} Checking keeps working here.`;
}
