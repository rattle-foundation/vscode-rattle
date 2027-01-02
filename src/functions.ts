// What `cargo-rattle status --json` says of each function, and what the editor may say of it. No dependency on VS Code.

import { LINUX_ONLY_NOTE } from "./windows";

export interface FunctionInfo {
  /** As `status` writes it: the crate, the modules and the name */
  name: string;
  short: string;
  /** Relative to the package folder */
  file: string;
  /** The line of `fn`, from 1 */
  line: number;
  state: string;
  contract: string[];
  upTo: string[];
}

export interface Status {
  functions: FunctionInfo[];
  crates: number;
}

/** `status --json`, format 1. Undefined for anything else: the editor then shows no state at all. */
export function parseStatus(text: string): Status | undefined {
  let o: { format?: unknown; crates?: unknown };
  try {
    o = JSON.parse(text) as typeof o;
  } catch {
    return undefined;
  }
  if (o === null || typeof o !== "object" || o.format !== 1 || !Array.isArray(o.crates)) {
    return undefined;
  }
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const functions: FunctionInfo[] = [];
  for (const c of o.crates as { functions?: unknown }[]) {
    for (const f of Array.isArray(c?.functions) ? (c.functions as Record<string, unknown>[]) : []) {
      if (typeof f.name === "string" && typeof f.file === "string" && typeof f.line === "number" && typeof f.state === "string") {
        functions.push({
          name: f.name,
          short: f.name.slice(f.name.lastIndexOf(":") + 1),
          file: f.file,
          line: f.line,
          state: f.state,
          contract: strings(f.contract),
          upTo: strings(f.up_to),
        });
      }
    }
  }
  return { functions, crates: o.crates.length };
}

/** The line (from 0) where the function stands now: the `fn NAME` nearest to where `status` saw it */
export function findFunction(lines: string[], f: FunctionInfo): number | undefined {
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(f.short)) {
    return undefined;
  }
  const re = new RegExp(`\\bfn\\s+${f.short}(?![\\p{L}\\p{N}_])`, "u");
  let best: number | undefined;
  lines.forEach((l, i) => {
    if (re.test(l.replace(/\/\/.*$/, "")) && (best === undefined || Math.abs(i - (f.line - 1)) < Math.abs(best - (f.line - 1)))) {
      best = i;
    }
  });
  return best;
}

export interface Context {
  /** A `prove` of this window ended `proved` with exit status 0, and every file of the package is as it was then */
  provedHere: boolean;
  /** A `prove` of this window ran, and a file changed since it began */
  changed: boolean;
  proving: boolean;
  /** Open goals of this function in the last run of this window, if its text did not change since */
  goals: number;
  /** Set on Windows with the proof kit ("for-linux") and on macOS ("never") */
  here?: "for-linux" | "never";
}

export type Mark = "proved" | "open" | "unproved" | "changed" | "proving" | "no-contract" | "foreign" | "not-compiled";

export interface LineState {
  mark: Mark;
  label: string;
  detail: string;
}

/**
 * What stands above a function. The word "Proved" needs both: `status` says so for the files as they are, and a proof of this
 * window ended with it for exactly these files. Either one alone is not enough.
 */
export function lineState(f: FunctionInfo, c: Context): LineState {
  if (f.state === "no-contract") {
    return { mark: "no-contract", label: "$(circle-slash) No contract", detail: "This function promises nothing, so there is nothing to prove about its results." };
  }
  if (f.state === "foreign") {
    return { mark: "foreign", label: "$(info) Contract assumed", detail: "A foreign function: its contract is assumed, not proved." };
  }
  if (f.state === "not-compiled") {
    return { mark: "not-compiled", label: "$(info) Not compiled", detail: "The last proof did not include this function." };
  }
  if (c.here === "never") {
    return { mark: "unproved", label: "$(info) Proofs need Linux", detail: "Nothing is proved on macOS. Prove on x86-64 Linux." };
  }
  if (c.proving) {
    return { mark: "proving", label: "$(sync~spin) Proving", detail: "cargo-rattle prove is running." };
  }
  if (c.changed) {
    return { mark: "changed", label: "$(history) Changed since the last proof", detail: "A file of the package changed. Prove again." };
  }
  if (c.goals > 0) {
    return { mark: "open", label: `$(error) ${c.goals} open goal${c.goals === 1 ? "" : "s"}`, detail: "Each one is in Problems, at its line." };
  }
  const linux = c.here === "for-linux";
  const proved = linux ? "$(pass) Proved for Linux" : "$(pass) Proved";
  const notExe = linux ? ` ${LINUX_ONLY_NOTE}` : "";
  if (c.provedHere && f.state === "proved") {
    return { mark: "proved", label: proved, detail: `The last proof went through for the files as they are now.${notExe}` };
  }
  if (c.provedHere && f.state === "proved-up-to") {
    return { mark: "proved", label: `${proved} up to assumptions`, detail: `Proved, taking these on trust (foreign functions' contracts and logic axioms): ${f.upTo.join(", ")}.${notExe}` };
  }
  if (c.provedHere && f.state === "proved-alone") {
    const trust = f.upTo.length > 0 ? ` Taken on trust: ${f.upTo.join(", ")}.` : "";
    return { mark: "proved", label: `${proved} ${linux ? "(this library alone)" : "for this library alone"}`, detail: `No proved program uses this library, so some checks did not run.${trust}${notExe}` };
  }
  if (f.state === "proved" || f.state === "proved-up-to" || f.state === "proved-alone") {
    return { mark: "unproved", label: "$(circle-outline) Not proved in this window", detail: "cargo-rattle status finds an earlier verdict for these files. Prove to see it here." };
  }
  return { mark: "unproved", label: "$(circle-outline) Not proved", detail: "No proof covers this contract yet." };
}
