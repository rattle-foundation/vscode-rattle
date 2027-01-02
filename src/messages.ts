// Reads what `cargo-rattle` prints. No dependency on VS Code: the tests run this on recorded output.
//
// Two readers give the same shapes:
//   parseJsonLine  one line of `cargo-rattle prove --message-format json` (stack/cargo-rattle/PROVE-JSON.md)
//   parseHuman     the text of `check` and `prove` for a person, for a cargo-rattle that has no JSON flag
// A reader never invents a place: what the compiler gave no line for has none.

import { LINUX_ONLY_NOTE } from "./windows";

export interface Fact {
  name: string;
  text: string;
  given: boolean;
}

export interface PasteText {
  purpose: string;
  file: string;
  text: string;
}

export type GoalStatus = "open" | "refused" | "timed_out";

export interface Goal {
  kind: "goal";
  status: GoalStatus;
  crate?: string;
  declaration: string;
  declarationAt?: { line: number; column: number };
  name: string;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  facts: Fact[];
  notes: string[];
  paste: PasteText[];
  /** `broken_by.text` of cargo-rattle from preview 3: the numbers that break the goal, in the user's names, as one sentence */
  brokenBy?: { how: "ran" | "fits"; text: string };
}

export interface Problem {
  kind: "error";
  severity: "error" | "warning";
  code: string | null;
  message: string;
  file?: string;
  line?: number;
  column?: number;
  rendered: string;
}

export type Verdict = "proved" | "refused" | "timed_out" | "failed";

export interface Finished {
  kind: "finished";
  verdict: Verdict;
  exitStatus: number;
  goals: number;
  errors: number;
  message: string | null;
  /** What the word `proved` is up to; absent for a proof that takes nothing on trust */
  upTo?: string[];
  /** What else the compiler says about what a yes covers */
  also?: string[];
  /** The run left a target of the package out */
  partial?: boolean;
}

/** The last line of `check` and `watch` (preview 3). `proved` is false there, whatever else is true. */
export interface CheckFinished {
  kind: "check-finished";
  verdict: "checks" | "refused" | "failed";
  exitStatus: number;
  errors: number;
  warnings: number;
  message: string | null;
}

/** The files of specs/, lemmas/ or proofs/ that no step of `prove` read (at most 50 are named) */
export interface LeftOut {
  kind: "left-out";
  files: { file: string; hint?: string }[];
}

export type Item = Goal | Problem | Finished | CheckFinished | LeftOut;

/** A file that was not read says so at the file: nobody should take it for one that was checked */
export function leftOutProblems(items: Item[]): Problem[] {
  return items
    .filter((i): i is LeftOut => i.kind === "left-out")
    .flatMap((i) => i.files)
    .map((f) => {
      const message = `\`cargo rattle prove\` did not read this, so nothing in it is checked${f.hint ? ` (${f.hint})` : ""}.`;
      return { kind: "error", severity: "warning", code: null, message: plain(message), file: f.file, line: 1, column: 1, rendered: "" };
    });
}

export class UnsupportedVersion extends Error {}

const GOAL_STATUS: GoalStatus[] = ["open", "refused", "timed_out"];

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** One line of JSON output. Returns undefined for a line that is not JSON or whose `reason` is unknown. */
export function parseJsonLine(line: string): Item | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) {
    return undefined;
  }
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const reason = str(o.reason);
  if (reason === undefined) {
    return undefined;
  }
  if (o.version !== 1) {
    // A reader refuses a version that it does not know.
    if (reason === "goal" || reason === "error" || reason === "prove-finished" || reason === "check-finished") {
      throw new UnsupportedVersion(`cargo-rattle prints JSON version ${String(o.version)}, which this extension does not read`);
    }
    return undefined;
  }
  if (reason === "goal") {
    const status = GOAL_STATUS.find((s) => s === o.status) ?? "refused";
    const at = o.declaration_at as { line?: unknown; column?: unknown } | undefined;
    return {
      kind: "goal",
      status,
      crate: str(o.crate),
      declaration: str(o.declaration) ?? "?",
      declarationAt: at && num(at.line) !== undefined ? { line: num(at.line)!, column: num(at.column) ?? 1 } : undefined,
      name: str(o.name) ?? "?",
      message: str(o.message) ?? "",
      file: str(o.file),
      line: num(o.line),
      column: num(o.column),
      facts: Array.isArray(o.facts)
        ? (o.facts as Record<string, unknown>[]).map((f) => ({
            name: str(f.name) ?? "",
            text: str(f.text) ?? "",
            given: f.given === true,
          }))
        : [],
      notes: Array.isArray(o.notes) ? (o.notes as unknown[]).filter((n): n is string => typeof n === "string") : [],
      brokenBy: brokenBy(o.broken_by),
      paste: Array.isArray(o.paste)
        ? (o.paste as Record<string, unknown>[]).map((p) => ({
            purpose: str(p.purpose) ?? "other",
            file: str(p.file) ?? "proofs/",
            text: str(p.text) ?? "",
          }))
        : [],
    };
  }
  if (reason === "left-out") {
    const files = (Array.isArray(o.files) ? o.files : []) as ({ file?: unknown; hint?: unknown } | null)[];
    return {
      kind: "left-out",
      files: files.flatMap((f) => (str(f?.file) === undefined ? [] : [{ file: str(f?.file)!, hint: str(f?.hint) }])),
    };
  }
  if (reason === "error") {
    return {
      kind: "error",
      severity: o.severity === "warning" ? "warning" : "error",
      code: str(o.code) ?? null,
      message: str(o.message) ?? "",
      file: str(o.file),
      line: num(o.line),
      column: num(o.column),
      rendered: str(o.rendered) ?? "",
    };
  }
  if (reason === "check-finished") {
    const verdict = (["checks", "refused", "failed"] as const).find((v) => v === o.verdict) ?? "failed";
    return {
      kind: "check-finished",
      verdict,
      exitStatus: num(o.exit_status) ?? 1,
      errors: num(o.errors) ?? 0,
      warnings: num(o.warnings) ?? 0,
      message: str(o.message) ?? null,
    };
  }
  if (reason === "prove-finished") {
    const verdict = (["proved", "refused", "timed_out", "failed"] as const).find((v) => v === o.verdict) ?? "failed";
    return {
      kind: "finished",
      verdict,
      exitStatus: num(o.exit_status) ?? 1,
      goals: num(o.goals) ?? 0,
      errors: num(o.errors) ?? 0,
      message: str(o.message) ?? null,
      ...caveats(o),
    };
  }
  return undefined;
}

function names(v: unknown): string {
  const all = (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string");
  return all.slice(0, 5).join(", ") + (all.length > 5 ? ` and ${all.length - 5} more` : "");
}

/**
 * The keys of `prove-finished` that a reader of the verdict has to see (PROVE-JSON.md of cargo-rattle): a `proved` that rests
 * on assumed contracts or axioms, or that leaves contracts out, must not be shown as a plain "proved".
 */
function caveats(o: Record<string, unknown>): { upTo?: string[]; also?: string[]; partial?: boolean } {
  const upTo: string[] = [];
  const also: string[] = [];
  const partial = Array.isArray(o.targets_not_proved) && o.targets_not_proved.length > 0;
  if (names(o.assumed)) {
    upTo.push(`The contracts of these foreign functions are taken on trust: ${names(o.assumed)}.`);
  }
  if (o.assumed_may_lack === true) {
    upTo.push("There may be more foreign functions than the compiler could name.");
  }
  if (names(o.axioms)) {
    upTo.push(`The proof uses these logic axioms: ${names(o.axioms)}.`);
  }
  if (Array.isArray(o.contracts_not_checked) && o.contracts_not_checked.length > 0) {
    const packages = o.contracts_not_checked.map((p) => str((p as { package?: unknown } | null)?.package) ?? "?");
    upTo.push(`The contracts of these packages were NOT checked: ${names(packages)}.`);
  }
  if (names(o.rust_dialect)) {
    upTo.push(`Of these packages in the Rust dialect only the absence of undefined behavior is proved: ${names(o.rust_dialect)}.`);
  }
  if (names(o.taken)) {
    upTo.push(`These crates were not proved by this run, their results were taken from a folder: ${names(o.taken)}.`);
  }
  if (Array.isArray(o.targets_not_proved) && o.targets_not_proved.length > 0) {
    const targets = o.targets_not_proved.map((t) => {
      const { kind, name } = (t ?? {}) as { kind?: unknown; name?: unknown };
      return `${str(kind) ?? "target"} ${str(name) ?? "?"}`;
    });
    also.push(`This run did not prove: ${names(targets)}.`);
  }
  if (names(o.alone)) {
    also.push(`No proved program uses these libraries, so some checks did not run: ${names(o.alone)}.`);
  }
  return { ...(upTo.length > 0 ? { upTo } : {}), ...(also.length > 0 ? { also } : {}), ...(partial ? { partial } : {}) };
}

/** The status item of a proof that went through: its words, and the sentences under them */
export function provedStatus(fin: Pick<Finished, "upTo" | "also" | "partial"> | undefined, onWindows = false): { text: string; tip: string } {
  const upTo = fin?.upTo ?? [];
  const also = fin?.also ?? [];
  const whole = fin?.partial ? "The last run proved what it read." : "Every contract of the package was proved by the last run.";
  const head = upTo.length > 0 ? "Proved up to assumptions." : whole;
  const proved = onWindows ? "$(check) Rattle: proved for Linux" : "$(check) Rattle: proved";
  return {
    text: upTo.length > 0 ? `${proved} up to assumptions` : proved,
    tip: plain([head, ...(onWindows ? [LINUX_ONLY_NOTE] : []), ...upTo, ...also].join(" "), 1000),
  };
}

function brokenBy(v: unknown): Goal["brokenBy"] {
  if (typeof v !== "object" || v === null) {
    return undefined; // null, absent (cargo-rattle before preview 3) or something we do not know
  }
  const b = v as Record<string, unknown>;
  const text = str(b.text);
  return text === undefined || text.trim() === "" ? undefined : { how: b.how === "ran" ? "ran" : "fits", text };
}

/**
 * Where a column of the compiler is in a line of the editor. The compiler counts characters from 1, VS Code counts UTF-16
 * units from 0: they differ after a character outside the basic plane, such as an emoji in a comment or a string.
 */
export function columnIndex(line: string, column: number): number {
  return Array.from(line).slice(0, Math.max(0, column - 1)).join("").length;
}

/**
 * Text that came out of a compiler, for a place that renders links (a notification turns `[x](https://...)` into a link) or
 * that a person reads as a sentence of the extension. Control characters and the marks that reorder text are removed, the
 * link form is broken, and the length is capped. A diagnostic's own message needs no markdown guard (it is plain text); the
 * control characters and the length apply to it as well.
 */
export function plain(s: string, max = 600): string {
  const t = s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\]\s*\(/g, "] (")
    .replace(/\r?\n/g, " ");
  return t.length > max ? t.slice(0, max - 3) + "..." : t;
}

export interface Judgment {
  /** "proved" only when everything agrees; "refused" when the compiler said so; "unclear" when what came is not a whole answer */
  verdict: "proved" | "refused" | "timed_out" | "failed" | "unclear";
  why?: string;
}

/**
 * What a `prove --message-format json` run proved. A word of the last line is not enough: the line must be the only one of its
 * kind and the last one of the stream, the process must have ended with status 0 as the line says, and no goal or error may
 * stand beside it. Text that a package makes the tools print cannot make a run look proved: it can only make it unclear.
 */
export function judgeProve(items: Item[], exitStatus: number | null): Judgment {
  const fins = items.filter((i): i is Finished => i.kind === "finished");
  if (fins.length === 0) {
    return { verdict: "unclear", why: "The output ended without a verdict; nothing counts as proved." };
  }
  if (fins.length > 1 || items[items.length - 1] !== fins[0]) {
    return { verdict: "unclear", why: "The output has more than one verdict, or text after it; nothing counts as proved." };
  }
  const fin = fins[0];
  if (fin.verdict !== "proved") {
    return { verdict: fin.verdict };
  }
  const goals = items.filter((i) => i.kind === "goal").length;
  const errors = items.filter((i) => i.kind === "error" && i.severity === "error").length;
  if (exitStatus !== 0 || fin.exitStatus !== 0 || goals > 0 || errors > 0 || fin.goals !== 0 || fin.errors !== 0) {
    return { verdict: "unclear", why: "The verdict says proved, but the rest of the output does not agree; nothing counts as proved." };
  }
  return { verdict: "proved" };
}

export interface Value {
  name: string;
  value: string;
}

/**
 * The values that the compiler says break a goal: "... at `known.args.x` = `0`, `known.y` = `3`".
 * The compiler wraps its lines, so the notes are joined first. `known.` is dropped from the names.
 */
export function counterexample(notes: string[]): Value[] {
  const joined = notes.join(" ").replace(/\s+/g, " ");
  // preview 2 says "... the goal fails, where it asks for `...`, at `known.args.x` = `0`"; the compiler of preview 3 says
  // "Take `known.args.x` = `0`: the hypotheses hold, and the goal fails, since ..."
  const take = /(?:^|\. )Take (?=`)/.exec(joined);
  const at = joined.lastIndexOf(" at `");
  let tail: string;
  if (at >= 0) {
    tail = joined.slice(at + 4);
  } else if (take) {
    tail = joined.slice(take.index + take[0].length);
  } else {
    return [];
  }
  const out: Value[] = [];
  const pair = /`([^`]+)`\s*=\s*`([^`]*)`/y;
  let pos = 0;
  for (;;) {
    pair.lastIndex = pos;
    const m = pair.exec(tail);
    if (!m) {
      break;
    }
    out.push({ name: m[1].replace(/^known\./, ""), value: m[2] });
    pos = pair.lastIndex;
    const sep = /\s*,\s*/y;
    sep.lastIndex = pos;
    const s = sep.exec(tail);
    if (!s) {
      break;
    }
    pos = sep.lastIndex;
  }
  // the function's own arguments first, then what the compiler made up on the way
  return [...out.filter((v) => v.name.startsWith("args.")), ...out.filter((v) => !v.name.startsWith("args."))];
}

export function formatCounterexample(values: Value[]): string {
  return values.map((v) => `${v.name} = ${v.value}`).join(", ");
}

/** The first line of a note that says what the tactic did, without the wrapped rest. */
export function tacticReason(notes: string[]): string | undefined {
  const first = notes.find((n) => n.length > 0);
  return first === undefined ? undefined : first.replace(/\s+/g, " ");
}

// ---------------------------------------------------------------------------------------------
// The text for a person
// ---------------------------------------------------------------------------------------------

const BLOCK_START = /^(error|warning)(?:\[([^\]]+)\])?: (.*)$/;
const PLACE = /^\s*-->\s+(.+?):(\d+):(\d+)\s*$/;
const GOALS_HEAD = /^`([^`]+)` has goals that /;
const GOAL_LINE = /^\s*goal (\S+?)(?:, line (\d+))? : (.*)$/;
const NOTE_LINE = /^\s*-- (.*)$/;
const GIVEN_LINE = /^\s*given (\S+) : (.*)$/;
const FACT_LINE = /^\s{3,}([A-Za-z_][\w'-]*) : (.*)$/;
const PASTE_INTRO = /(?:put this line in|answer each goal in|answer .* in|put .* in) .*proofs\/.*:\s*$/;
const PASTE_NAME = /^pub (\S+) /m;

export interface HumanReport {
  goals: Goal[];
  problems: Problem[];
  /** "found 1 error" and the like, which no block holds */
  rest: string[];
}

function cutBlocks(text: string): { blocks: string[][]; rest: string[] } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: string[][] = [];
  const rest: string[] = [];
  let cur: string[] | undefined;
  for (const ln of lines) {
    if (BLOCK_START.test(ln)) {
      cur = [ln];
      blocks.push(cur);
    } else if (cur !== undefined && (ln.trim() === "" || /^\s/.test(ln) || /^\d+\s*\|/.test(ln))) {
      cur.push(ln);
    } else {
      cur = undefined;
      if (ln.trim() !== "") {
        rest.push(ln);
      }
    }
  }
  for (const b of blocks) {
    while (b.length > 1 && b[b.length - 1].trim() === "") {
      b.pop();
    }
  }
  return { blocks, rest };
}

/**
 * Reads the text that `check` and `prove` print. `firstColumn(file, line)` gives the column of the first
 * character that is not blank on a goal's line, as the JSON reader's `column` does; without it, 1.
 */
export function parseHuman(text: string, firstColumn?: (file: string, line: number) => number | undefined): HumanReport {
  const { blocks, rest } = cutBlocks(text);
  const goals: Goal[] = [];
  const problems: Problem[] = [];
  for (const lines of blocks) {
    const head = BLOCK_START.exec(lines[0])!;
    const severity = head[1] as "error" | "warning";
    const code = head[2] ?? null;
    const message = head[3];
    let file: string | undefined;
    let line: number | undefined;
    let column: number | undefined;
    let at = 1;
    const place = lines[1] === undefined ? null : PLACE.exec(lines[1]);
    if (place) {
      file = place[1];
      line = Number(place[2]);
      column = Number(place[3]);
      at = 2;
      // the gutter that follows: "  |", "4 | fn f()", "  | ^"
      while (at < lines.length && /^\s*(?:\d+\s)?\|/.test(lines[at])) {
        at++;
      }
    }
    const body = lines.slice(at);
    const goalHead = GOALS_HEAD.exec(message);
    const found = goalHead ? parseGoals(body, goalHead[1]) : [];
    if (found.length > 0) {
      for (const g of found) {
        g.file = file;
        g.status = /doesn't answer/.test(message) ? "open" : "refused";
        g.declarationAt = line !== undefined ? { line, column: column ?? 1 } : undefined;
        if (g.line === undefined) {
          g.line = line;
          g.column = column;
        } else if (file !== undefined) {
          g.column = firstColumn?.(file, g.line) ?? 1;
        }
        goals.push(g);
      }
    } else {
      problems.push({ kind: "error", severity, code, message, file, line, column, rendered: lines.join("\n") + "\n" });
    }
  }
  return { goals, problems, rest };
}

function dedent(lines: string[]): string {
  const indents = lines.filter((l) => l.trim() !== "").map((l) => /^ */.exec(l)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join("\n") + "\n";
}

function parseGoals(body: string[], declaration: string): Goal[] {
  const facts = new Map<string, Fact>();
  let parent: { fact: Fact; indent: number } | undefined;
  const goals: Goal[] = [];
  let current: Goal | undefined;
  const early: string[] = [];
  const pastes: { purpose: string; file: string; indent: number; lines: string[] }[] = [];
  let pasting: (typeof pastes)[number] | undefined;
  for (const text of body) {
    const indent = /^ */.exec(text)![0].length;
    if (pasting !== undefined && (text.trim() === "" || indent > pasting.indent)) {
      pasting.lines.push(text);
      continue;
    }
    pasting = undefined;
    // Fields under each | alternative belong to the enclosing fact, even if they repeat its name.
    if (parent && indent > parent.indent && FACT_LINE.test(text)) {
      parent.fact.text += "\n" + text.slice(parent.indent);
      continue;
    }
    if (!/^\s*\|/.test(text)) {
      parent = undefined;
    }
    let m: RegExpExecArray | null;
    if ((m = GOAL_LINE.exec(text))) {
      current = {
        kind: "goal",
        status: "refused",
        declaration,
        name: m[1],
        message: m[3],
        line: m[2] === undefined ? undefined : Number(m[2]),
        facts: [...facts.values()].map((f) => ({ ...f })),
        notes: early.splice(0),
        paste: [],
      };
      goals.push(current);
    } else if ((m = NOTE_LINE.exec(text))) {
      const note = m[1];
      const gone = /^no longer known: (.*)$/.exec(note);
      if (gone) {
        for (const n of gone[1].split(", ")) {
          facts.delete(n.trim());
        }
      } else {
        (current ? current.notes : early).push(note);
      }
    } else if ((m = GIVEN_LINE.exec(text))) {
      facts.set("given " + m[1], { name: m[1], text: m[2], given: true });
    } else if ((m = FACT_LINE.exec(text))) {
      const fact = { name: m[1], text: m[2], given: false };
      facts.set(m[1], fact);
      parent = { fact, indent };
    } else if (text.trim() !== "" && PASTE_INTRO.test(text)) {
      pasting = {
        purpose: /default tactic/.test(text) ? "default_tactic" : /Invariants\.antt/.test(text) ? "invariants" : /answer/.test(text) ? "answer" : "other",
        file: /(\S*proofs\/\S*?)(?::|\s)/.exec(text)?.[1] ?? "proofs/",
        indent,
        lines: [],
      };
      pastes.push(pasting);
    }
  }
  for (const g of goals) {
    // The goal's status is "open" when proofs/ has no answer at all; the heading says which.
    for (const p of pastes) {
      const text = dedent(trimBlank(p.lines));
      const name = PASTE_NAME.exec(text)?.[1];
      if (p.purpose === "answer" && name !== `${declaration}-${g.name}`) {
        continue;
      }
      g.paste.push({ purpose: p.purpose, file: p.file, text });
    }
  }
  return goals;
}

function trimBlank(lines: string[]): string[] {
  const out = [...lines];
  while (out.length && out[out.length - 1].trim() === "") {
    out.pop();
  }
  return out;
}

/** The text under a goal's line in the editor: the counterexample first, then the goal, then what may be used to prove it. */
export function goalMessage(g: Goal): string {
  // with `broken_by` (preview 3) the same numbers come in the user's own names and, where it could, from a run: that sentence
  // takes the place of the line that read them out of the tactic's note
  const ce = g.brokenBy ? [] : counterexample(g.notes);
  const parts: string[] = [];
  if (g.brokenBy) {
    // the sentence has its own beginning ("broken by: ..." or "values at this goal: ...")
    const t = plain(g.brokenBy.text, 500);
    parts.push(t.charAt(0).toUpperCase() + t.slice(1));
  }
  if (ce.length > 0) {
    parts.push(`Counterexample: ${formatCounterexample(ce)}`);
  }
  const verb = g.status === "open" ? "Open goal" : g.status === "timed_out" ? "Goal not proved in time" : "Refused goal";
  parts.push(`${verb} \`${g.name}\` of \`${g.declaration}\`: ${g.message}`);
  const reason = tacticReason(g.notes.filter((n) => !/^The hypotheses hold, and the goal fails/.test(n)));
  if (reason && g.status !== "open") {
    parts.push(reason);
  }
  if (g.facts.length > 0) {
    // a fact can run over several lines: the lines after the first sit under its name
    const lines = g.facts.map((f) => {
      const text = f.text.length > 160 ? f.text.slice(0, 157) + "..." : f.text;
      return `  ${f.name}${f.given ? " (given)" : ""}: ${text.split("\n").map((l) => l.trim()).join("\n    ")}`;
    });
    parts.push(`Known facts:\n${lines.join("\n")}`);
  }
  if (g.status === "open") {
    parts.push("proofs/ has no answer for it. Use the quick fix to copy the text that answers it.");
  }
  return parts.join("\n");
}
