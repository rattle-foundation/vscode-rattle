// What can be proved on this computer, and what to say where it is not as on Linux. Looks at files only; starts nothing.

import * as path from "node:path";
import type { Env } from "./locate";

export interface Host extends Env {
  /** An environment variable */
  variable(name: string): string | undefined;
  /** The text of a small file, or undefined */
  readText(p: string): string | undefined;
}

/**
 * `kit`: Windows with the proof kit, so `prove` runs, and its proof is about the program for x86-64 Linux.
 * `no-kit`: a Windows package that takes a kit, without it. `windows-old`: a preview, for which there is no kit.
 */
export type Proving =
  | { how: "linux" }
  | { how: "kit" }
  | { how: "no-kit"; folder: string; version?: string }
  | { how: "windows-old" }
  | { how: "mac" };

const w = path.win32;
const PACKAGE = "rattle-x86_64-windows";
const KIT_FILE = "rattle-x86_64-windows-prove.zip";
const RELEASES = "https://github.com/rattle-foundation/rattle/releases";
const TOOLCHAIN_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9_-])?$/;

function holdsCompiler(host: Host, dir: string): boolean {
  return host.isFile(w.join(dir, "rattle.exe")) && host.isFile(w.join(host.variable("RATTLE_STD") || w.join(dir, "std"), "std.rti"));
}

/**
 * The folder of the compiler that `cargo-rattle` will take for a package, in the order of its `locate_compiler`:
 * $RATTLE_COMPILER, the nearest rattle-toolchain.toml, the default toolchain, the folder of the script, PATH, then
 * unpacked packages. Undefined where that cannot be told: `cargo-rattle` then says what is wrong itself.
 */
export function compilerInUse(host: Host, script: string, folder: string): string | undefined {
  const named = (p: string) => {
    const dir = host.isFile(p) ? w.dirname(p) : p;
    return holdsCompiler(host, dir) ? dir : undefined;
  };
  const set = host.variable("RATTLE_COMPILER");
  if (set) {
    return named(w.resolve(folder, set));
  }
  const rattleHome = w.join(host.home, ".rattle");
  let pin: string | undefined;
  for (let d = folder; ; d = w.dirname(d)) {
    const file = w.join(d, "rattle-toolchain.toml");
    if (host.isFile(file)) {
      pin = file;
      break;
    }
    if (w.dirname(d) === d) {
      break;
    }
  }
  const key = pin ? "channel" : "default_toolchain";
  const name = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"'\\r\\n]*)["']`, "m").exec(host.readText(pin ?? w.join(rattleHome, "settings.toml")) ?? "")?.[1];
  if (pin || name !== undefined) {
    return name !== undefined && TOOLCHAIN_NAME.test(name) ? named(w.join(rattleHome, "toolchains", name)) : undefined;
  }
  const own = w.dirname(script);
  if (holdsCompiler(host, own)) {
    return own;
  }
  const onPath = host.pathEntries.find((d) => d !== "" && w.isAbsolute(d) && host.isFile(w.join(d, "rattle.exe")));
  if (onPath !== undefined && holdsCompiler(host, onPath)) {
    return onPath;
  }
  return [own, rattleHome, w.join(host.home, "Downloads"), host.home]
    .flatMap((base) => [base, w.join(base, PACKAGE), w.join(base, PACKAGE, PACKAGE)])
    .find((dir) => holdsCompiler(host, dir));
}

/** The version that the VERSION file of a package says */
function versionIn(host: Host, dir: string): string | undefined {
  return /^version ([0-9A-Za-z.-]{1,64})\s*$/m.exec(host.readText(w.join(dir, "VERSION")) ?? "")?.[1];
}

const isPreview = (version: string | undefined) => version?.startsWith("0.1.0-preview") === true;

/** `script` is the `cargo-rattle` that was found, `folder` the package. Either may be missing. */
export function provingHere(platform: NodeJS.Platform, host: Host, script: string | undefined, folder: string | undefined): Proving {
  if (platform === "darwin") {
    return { how: "mac" };
  }
  if (platform !== "win32") {
    return { how: "linux" };
  }
  if (script !== undefined && isPreview(versionIn(host, w.dirname(script)))) {
    return { how: "windows-old" };
  }
  const compiler = script !== undefined && folder !== undefined ? compilerInUse(host, script, folder) : undefined;
  // not known which compiler: `prove` is offered, and `cargo-rattle` says in a moment what is missing
  if (compiler === undefined || host.isFile(w.join(compiler, "prove", "KIT.json"))) {
    return { how: "kit" };
  }
  const version = versionIn(host, compiler);
  return isPreview(version) ? { how: "windows-old" } : { how: "no-kit", folder: compiler, version };
}

/** Said wherever a proof that was made on Windows is shown */
export const LINUX_ONLY_NOTE = "The proof is about the program for x86-64 Linux, not about the .exe.";

export function releasePage(version: string | undefined): string {
  return version === undefined ? RELEASES : `${RELEASES}/tag/v${version}`;
}

/** Above a function with a contract */
export function proveLens(p: Proving): { title: string; tooltip: string } {
  const whole = "Proves the whole package, this function with it";
  switch (p.how) {
    case "linux":
      return { title: "Prove", tooltip: whole };
    case "kit":
      return { title: "Prove", tooltip: `${whole}. ${LINUX_ONLY_NOTE}` };
    case "no-kit":
      return { title: "Prove (needs the proof kit)", tooltip: "Say what to download to prove on this PC" };
    case "windows-old":
      return { title: "Prove (needs Linux)", tooltip: "Say how to prove from this PC" };
    case "mac":
      return { title: "Prove (needs Linux)", tooltip: "Say how to prove from this Mac" };
  }
}

/** The status item of a package where nothing can be proved as things are: it does not say "not proved" */
export function cannotStatus(p: Proving): { text: string; tip: string } | undefined {
  const check = "Saving still checks the code and its types.";
  switch (p.how) {
    case "no-kit":
      return { text: "$(info) Rattle: proof kit needed", tip: `To prove on Windows, Rattle needs its proof kit, a separate download. ${check} Click to see which file and where.` };
    case "windows-old":
      return { text: "$(info) Rattle: proofs need Linux", tip: `This preview of Rattle proves on Linux only. ${check} Click to check the code and its types.` };
    case "mac":
      return { text: "$(info) Rattle: proofs need Linux", tip: `Rattle proves nothing on macOS. ${check} Click to check the code and its types.` };
    default:
      return undefined;
  }
}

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
    wsl: env.isFile(w.join(programFiles, "WSL", "wsl.exe")),
    docker: env.pathEntries.some((d) => d !== "" && w.isAbsolute(d) && env.isFile(w.join(d, "docker.exe"))),
  };
}

function waysOnLinux(l: Linux): string[] {
  const ways: string[] = [];
  if (l.wsl) {
    ways.push("WSL is installed on this PC: with a Linux distribution in it, open this folder there and install Rattle for Linux inside it.");
  }
  if (l.docker) {
    ways.push("Docker is on this PC: you can also run the Linux package in a Linux container.");
  }
  return ways;
}

/** For a preview package, which has no proof kit */
export function windowsHelp(l: Linux): string {
  const ways = waysOnLinux(l);
  if (ways.length === 0) {
    ways.push("To prove, use Linux: WSL, a container or another machine, with Rattle for Linux installed in it.");
  }
  return `This preview of Rattle proves on Linux only, so nothing was started. ${ways.join(" ")} Checking keeps working here. Rattle 0.1.0 proves on Windows too, with its proof kit.`;
}

export function kitHelp(p: { folder: string; version?: string }, l: Linux): string {
  const release = p.version === undefined ? "the release of your compiler" : `the Rattle ${p.version} release`;
  const ways = waysOnLinux(l);
  return [
    `To prove on Windows, Rattle needs its proof kit, so nothing was started.`,
    `Download ${KIT_FILE} (0.6 GB, 3.3 GB unpacked) from ${release} and unpack it in ${p.folder}, so that ${w.join(p.folder, "prove", "KIT.json")} exists.`,
    LINUX_ONLY_NOTE,
    ...(ways.length > 0 ? ["Without the kit:", ...ways] : []),
  ].join(" ");
}

export const MAC_HELP =
  "Rattle proves nothing on macOS, so nothing was started. To prove, use x86-64 Linux with Rattle for Linux installed there; that proof is about the program built for Linux. Checking keeps working here.";
