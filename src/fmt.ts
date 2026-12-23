// Format Document through `cargo-rattle fmt --stdin`. Pure functions, no vscode import, so that node:test can run them.

export interface FilterResult {
  exitStatus: number | null;
  stdout: Buffer;
  stderr: string;
  /** The program could not be started */
  failure?: string;
  stopped: boolean;
  timedOut: boolean;
}

export type Formatted = { kind: "same" } | { kind: "text"; text: string } | { kind: "error"; message: string } | { kind: "stopped" };

/** Does the usage text of `cargo-rattle --help` list the command `fmt` among `{pack,add,...}`? Packages of preview 1 and 2 do not. */
export function listsFmt(help: string): boolean {
  const braces = /\{([a-z][a-z-]*(?:,[a-z][a-z-]*)+)\}/.exec(help.replace(/\s+/g, ""));
  return braces !== null && braces[1].split(",").includes("fmt");
}

/**
 * What the formatter said. Exit 0 and the text on standard output: that is the new text. Anything else is an error that
 * leaves the text alone: `error: <stdin>: line 3: syntax error (...)` on standard error with status 1, or a sentence from
 * `cargo rattle:` (no `rattle_format` in the package, no compiler).
 */
export function interpretFormat(r: FilterResult, input: string): Formatted {
  if (r.stopped) {
    return { kind: "stopped" };
  }
  if (r.failure) {
    return { kind: "error", message: `cargo-rattle could not be started: ${r.failure}` };
  }
  if (r.timedOut) {
    return { kind: "error", message: "The formatter took too long and was stopped. The text is unchanged." };
  }
  if (r.exitStatus !== 0) {
    return { kind: "error", message: sentence(r.stderr) || `cargo-rattle fmt ended with status ${r.exitStatus}. The text is unchanged.` };
  }
  const text = r.stdout.toString("utf8");
  if (text === "") {
    return input.trim() !== "" ? { kind: "error", message: "The formatter returned no text. The text is unchanged." } : { kind: "same" };
  }
  if (text.includes("\uFFFD") && !input.includes("\uFFFD")) {
    return { kind: "error", message: "The formatter returned text that is not UTF-8. The text is unchanged." };
  }
  return text === input ? { kind: "same" } : { kind: "text", text };
}

/** The formatter's own words, without its prefixes, on one line */
export function sentence(stderr: string): string {
  const first = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l !== "");
  if (!first) {
    return "";
  }
  const s = first.replace(/^error:\s*/, "").replace(/^cargo[ -]rattle:\s*/, "").replace(/^<stdin>:\s*/, "");
  return s.length > 400 ? s.slice(0, 397) + "..." : s;
}
