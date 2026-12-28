import * as vscode from "vscode";
import { ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CloseAction, LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from "vscode-languageclient/node";
import { interpretFormat, listsFmt } from "./fmt";
import { Command, Env, INSTALL_URL, locateAntt, locateCargoRattle, locateRattleLsp } from "./locate";
import {
  CheckFinished,
  Finished,
  Goal,
  Item,
  Problem,
  UnsupportedVersion,
  goalMessage,
  judgeProve,
  parseHuman,
  parseJsonLine,
  plain,
} from "./messages";
import { Running, capture, filter, run } from "./runner";
import { FunctionInfo, Status, findFunction, lineState, parseStatus } from "./functions";
import { addAnswer, addTactic } from "./proofs";
import { snapshot } from "./snapshot";
import { linuxHere, windowsHelp } from "./windows";

type Phase = "unproved" | "checking" | "proving" | "proved" | "refused";

interface PackageState {
  phase: Phase;
  goals: number;
  errors: number;
  note?: string;
}

export interface Api {
  /** For the tests: the state of a package folder, and a run to wait for */
  state(folder: string): PackageState | undefined;
  prove(folder: string): Promise<void>;
  check(folder: string): Promise<void>;
  statusText(): string;
  anttRunning(): boolean;
  rtLspRunning(): boolean;
  /** The sentence that was shown because no antt was found, if any */
  anttMissingMessage(): string | undefined;
  /** For the tests: is Format Document offered for .rt files, and the last message of the formatter */
  formatterOffered(): boolean;
  formatMessage(): string | undefined;
  refreshFormatter(): Promise<void>;
  /** The sentence that was shown because no compiler was found, if any */
  missingMessage(): string | undefined;
  runs(): number;
  runTaskCount(): number;
  /** For the tests: every message that was shown to the person, in order */
  messages(): string[];
  /** Ask `cargo-rattle status` again, as a save does */
  refreshFunctions(folder: string): Promise<void>;
}

const out = vscode.window.createOutputChannel("Rattle");
const proofDiagnostics = vscode.languages.createDiagnosticCollection("rattle-proof");
const checkDiagnostics = vscode.languages.createDiagnosticCollection("rattle-check");
const states = new Map<string, PackageState>();
const running = new Map<string, Running & { mode: "check" | "prove" }>();
const answers = new Map<string, Goal>(); // by uri + code, for the code action
/** What `status` said of a package, and the last proof of this window with the files it ran on */
const functions = new Map<string, Status>();
const proofs = new Map<string, { files: string | undefined; proved: boolean; goals: Goal[] }>();
const lensesChanged = new vscode.EventEmitter<void>();
let status: vscode.StatusBarItem;
let client: LanguageClient | undefined;
let warnedMissing = false;
let missingShown: string | undefined;
let runCount = 0;
let runTasks = 0;
const shown: string[] = [];
const latest = new Map<string, number>();
let jsonSupport = new Map<string, { json: boolean; offline: boolean }>();
/** Most diagnostics one run puts into the editor, and most lines of one run that are kept. A package must not be able to flood the window. */
const MAX_DIAGNOSTICS = 500;
const MAX_KEPT_LINES = 20000;

function env(): Env {
  return {
    platform: process.platform,
    home: os.homedir(),
    pathEntries: (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter),
    isFile: (p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    },
    isDir: (p) => {
      try {
        return fs.statSync(p).isDirectory();
      } catch {
        return false;
      }
    },
  };
}

function config(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("rattle");
}

function trusted(): boolean {
  return vscode.workspace.isTrusted;
}

let compilerMissing = false;

/** Where cargo-rattle is, and the state of the status item that says it is missing. Never starts anything. */
function refreshCompiler(): void {
  compilerMissing = !("found" in locateCargoRattle(env(), config().get<string>("compilerPath", "")));
  renderStatus();
}

function tellMissing(message: string): void {
  shown.push(message);
  const install = "Open the install page";
  const setting = "Set the path";
  void vscode.window.showWarningMessage(message, install, setting).then((pick) => {
    if (pick === install) {
      void vscode.env.openExternal(vscode.Uri.parse(INSTALL_URL));
    } else if (pick === setting) {
      void vscode.commands.executeCommand("workbench.action.openSettings", "rattle.compilerPath");
    }
  });
}

/** `explicit`: the person asked (a command, the status item). A save that finds no compiler says it once; a command says it every time. */
function cargoRattle(explicit = false): Command | undefined {
  const r = locateCargoRattle(env(), config().get<string>("compilerPath", ""));
  if ("found" in r) {
    if (compilerMissing) {
      compilerMissing = false;
      renderStatus();
    }
    return r.found;
  }
  out.appendLine(r.missing);
  missingShown = r.missing;
  if (!compilerMissing) {
    compilerMissing = true;
    renderStatus();
  }
  if (explicit || !warnedMissing) {
    warnedMissing = true;
    tellMissing(r.missing);
  }
  return undefined;
}

/** The folder of the nearest Rattle.json above a file, inside the workspace */
export function packageFolder(file: string): string | undefined {
  const root = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file));
  if (!root) {
    return undefined;
  }
  let dir = path.dirname(file);
  for (;;) {
    if (fs.existsSync(path.join(dir, "Rattle.json"))) {
      return dir;
    }
    const up = path.dirname(dir);
    if (up === dir || !up.toLowerCase().startsWith(root.uri.fsPath.toLowerCase())) {
      return undefined;
    }
    dir = up;
  }
}

function packageOfActive(): string | undefined {
  const f = vscode.window.activeTextEditor?.document;
  if (f && f.uri.scheme === "file") {
    return packageFolder(f.uri.fsPath);
  }
  const first = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  return first && fs.existsSync(path.join(first, "Rattle.json")) ? first : undefined;
}

const told = new Set<string>();

/** A command that needs a package, asked for in a file that has none: say why, in words about this file */
function explainNoPackage(): void {
  const doc = vscode.window.activeTextEditor?.document;
  const message =
    doc && doc.languageId === "rattle" && doc.uri.scheme === "file"
      ? `${plain(path.basename(doc.fileName), 120)} is not in a Rattle package: there is no Rattle.json in its folder or above it inside the folder you opened. Open the package's folder, or make one with \`cargo rattle new NAME\`.`
      : "Open a file of a Rattle package (a folder with Rattle.json) first.";
  shown.push(message);
  void vscode.window.showInformationMessage(message);
}

/** A sentence that cargo-rattle said about why it did nothing: once for a save, every time for a command */
function tell(message: string, explicit: boolean): void {
  if (explicit || !told.has(message)) {
    told.add(message);
    // a sentence of the compiler goes through `plain`: a notification turns `[text](https://...)` into a link
    const safe = plain(message);
    shown.push(`Rattle: ${safe}`);
    void vscode.window.showWarningMessage(`Rattle: ${safe}`);
  }
}

function setState(folder: string, s: PackageState): void {
  states.set(folder, s);
  renderStatus();
  lensesChanged.fire();
}

/** A file of the package has text in a window that is not on disk */
function unsaved(folder: string): boolean {
  return vscode.workspace.textDocuments.some((d) => d.isDirty && /\.(rt|antt|json)$/.test(d.fileName) && d.uri.scheme === "file" && packageFolder(d.uri.fsPath) === folder);
}

/** Ask `status` again. It reads the source and the verdicts and starts no compiler. An older package has no such command: then no state is shown. */
async function refreshFunctions(folder: string): Promise<void> {
  if (!trusted()) {
    return;
  }
  const r = locateCargoRattle(env(), config().get<string>("compilerPath", ""));
  if (!("found" in r)) {
    return;
  }
  let text = "";
  const done = await run(r.found, ["status", "--json"], folder, (l) => {
    if (text.length < 8 << 20) {
      text += l + "\n";
    }
  }, () => undefined).done;
  const read = done.exitStatus === 0 ? parseStatus(text) : undefined;
  if (read) {
    functions.set(folder, read);
  } else {
    functions.delete(folder);
  }
  lensesChanged.fire();
}

/** The files on disk are the ones that the last proof of this window read */
function filesProved(folder: string): boolean {
  const files = proofs.get(folder)?.files;
  return files !== undefined && files === snapshot(folder);
}

function sameAsDisk(doc: vscode.TextDocument): boolean {
  try {
    return fs.readFileSync(doc.uri.fsPath, "utf8").replace(/^\uFEFF/, "") === doc.getText();
  } catch {
    return false;
  }
}

/** The files of a package as they are now, read once for all the functions that are shown together */
function filesNow(folder: string): () => string | undefined {
  let read: { files: string | undefined } | undefined;
  return () => (read ??= { files: snapshot(folder) }).files;
}

function stateOf(folder: string, f: FunctionInfo, now = filesNow(folder)) {
  const p = proofs.get(folder);
  const same = p !== undefined && !unsaved(folder) && p.files !== undefined && p.files === now();
  const full = path.resolve(folder, f.file);
  return lineState(f, {
    proving: states.get(folder)?.phase === "proving",
    changed: p !== undefined && !same,
    provedHere: same && p.proved && states.get(folder)?.phase === "proved",
    goals: same ? p.goals.filter((g) => g.declaration === f.short && g.file !== undefined && path.resolve(folder, g.file) === full).length : 0,
  });
}

/** The functions that `status` lists for this document, each at the line where it stands now */
function functionsIn(doc: vscode.TextDocument): { folder: string; f: FunctionInfo; line: number }[] {
  const folder = packageFolder(doc.uri.fsPath);
  const known = folder ? functions.get(folder) : undefined;
  if (!folder || !known) {
    return [];
  }
  const lines = doc.getText().split(/\r?\n/);
  const out: { folder: string; f: FunctionInfo; line: number }[] = [];
  for (const f of known.functions) {
    if (path.resolve(folder, f.file) === path.resolve(doc.uri.fsPath)) {
      const line = findFunction(lines, f);
      if (line !== undefined) {
        out.push({ folder, f, line });
      }
    }
  }
  return out;
}

function functionLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
  const lenses: vscode.CodeLens[] = [];
  const shownHere = functionsIn(doc);
  const now = shownHere.length > 0 ? filesNow(shownHere[0].folder) : undefined;
  for (const { folder, f, line } of shownHere) {
    const s = stateOf(folder, f, now);
    const r = new vscode.Range(line, 0, line, 0);
    if (f.contract.length > 0 && f.state !== "foreign" && f.short !== "main") {
      lenses.push(new vscode.CodeLens(r, process.platform === "win32"
        ? { title: "Prove (needs Linux)", command: "rattle.prove", tooltip: "Say how to prove from this PC" }
        : { title: "Prove", command: "rattle.prove", tooltip: "Proves the whole package, this function with it" }));
    }
    lenses.push(new vscode.CodeLens(r, { title: s.label, command: "rattle.explainFunction", tooltip: s.detail, arguments: [folder, f.name] }));
  }
  return lenses;
}

/** Go to definition and hover, from the names and places that `status` lists. No types: that needs a language server. */
function namedAt(doc: vscode.TextDocument, pos: vscode.Position): { folder: string; found: FunctionInfo[]; range: vscode.Range } | undefined {
  const folder = packageFolder(doc.uri.fsPath);
  const range = doc.getWordRangeAtPosition(pos, /[\p{L}_][\p{L}\p{N}_]*/u);
  if (!folder || !range) {
    return undefined;
  }
  const line = doc.lineAt(range.start.line).text;
  const word = doc.getText(range);
  // a call, `name(` or `name::<`, or the name in `fn name`: not a variable, a field or a method that happens to be called so
  const before = line.slice(0, range.start.character);
  if (!/\bfn\s+$/.test(before) && (!/^\s*(\(|::<)/.test(line.slice(range.end.character)) || /(^|[^.])\.\s*$/.test(before))) {
    return undefined;
  }
  const found = (functions.get(folder)?.functions ?? []).filter((f) => f.short === word);
  return found.length > 0 ? { folder, found, range } : undefined;
}

function placesOf(doc: vscode.TextDocument, pos: vscode.Position): vscode.Location[] {
  const at = namedAt(doc, pos);
  return (at?.found ?? []).flatMap((f) => {
    const full = path.resolve(at!.folder, f.file);
    const uri = vscode.Uri.file(full);
    return vscode.workspace.getWorkspaceFolder(uri) ? [new vscode.Location(uri, new vscode.Position(Math.max(0, f.line - 1), 0))] : [];
  });
}

const definitions: vscode.DefinitionProvider = { provideDefinition: placesOf };

const hovers: vscode.HoverProvider = {
  provideHover(doc, pos) {
    const at = namedAt(doc, pos);
    if (!at || at.found.length !== 1) {
      return undefined; // two functions of this name: we cannot tell which one is meant
    }
    const f = at.found[0];
    const s = stateOf(at.folder, f);
    const md = new vscode.MarkdownString(undefined, true);
    md.appendCodeblock(f.name, "rattle");
    md.appendMarkdown(`${s.label}\n\n`);
    md.appendText(`${f.contract.length > 0 ? `Contract: ${f.contract.join(", ")}. ` : ""}${s.detail}`);
    return new vscode.Hover(md, at.range);
  },
};

const WINDOWS_NOTE = process.platform === "win32" ? "Proofs need Linux: nothing models Windows, so cargo-rattle prove is for Linux only. Saving still checks the code and its types." : undefined;

function statusLabel(s: PackageState | undefined): { text: string; tip: string } {
  if (process.platform === "win32" && (!s || s.phase === "unproved")) {
    // nothing can be proved here: do not say "not proved", as if a proof were one click away
    return { text: "$(info) Rattle: proofs need Linux", tip: `${WINDOWS_NOTE ?? ""} Click to check the code and its types.${s?.note && !/^`?prove`? is for Linux only/.test(s.note) ? " " + s.note : ""}` };
  }
  if (!s) {
    return { text: "$(circle-outline) Rattle: not proved", tip: WINDOWS_NOTE ?? "Nothing has been proved in this package. Click to prove it." };
  }
  switch (s.phase) {
    case "checking":
      return { text: "$(sync~spin) Rattle: checking", tip: "Reading the code and checking its types." };
    case "proving":
      return { text: "$(sync~spin) Rattle: proving", tip: "Checking the contracts and proofs. Click to stop." };
    case "proved":
      return { text: "$(check) Rattle: proved", tip: s.note ?? "Every contract of the package was proved by the last run." };
    case "refused":
      return {
        text: `$(error) Rattle: refused${s.goals + s.errors > 0 ? ` (${s.goals + s.errors})` : ""}`,
        tip: s.note ?? `${s.goals} open goal(s), ${s.errors} error(s). Click to prove again.`,
      };
    default:
      return { text: "$(circle-outline) Rattle: not proved", tip: s.note ?? WINDOWS_NOTE ?? "The code was read and its types checked. No contract has been proved. Click to prove the package." };
  }
}

function showStatus(text: string, tip: string, command: string, warn = false): void {
  status.text = text;
  status.tooltip = tip;
  status.command = command;
  status.backgroundColor = warn ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
  status.accessibilityInformation = { label: `${text.replace(/\$\([^)]*\)\s*/g, "")}. ${tip}`, role: "button" };
  status.show();
}

function renderStatus(): void {
  const ed = vscode.window.activeTextEditor;
  const lang = ed?.document.languageId;
  const ours = lang === "rattle" || lang === "antt" || ed?.document.fileName.endsWith("Rattle.json") === true;
  if (lang !== undefined && !ours) {
    status.hide();
    return;
  }
  const folder = packageOfActive();
  if (compilerMissing && (ours || folder)) {
    showStatus("$(warning) Rattle: not installed", "cargo-rattle was not found, so nothing is checked or proved. Click for the install page.", "rattle.showInstall", true);
    return;
  }
  if (!folder) {
    if (ours && lang === "rattle") {
      showStatus("$(info) Rattle: no package", "This file has no Rattle.json in its folder or above it, so it is colored but not checked. Click to see what to do.", "rattle.explainNoPackage");
    } else {
      status.hide();
    }
    return;
  }
  if (!trusted()) {
    showStatus("$(shield) Rattle: restricted", "This folder is not trusted, so Rattle runs no program here. Click to manage trust.", "workbench.trust.manage");
    return;
  }
  const s = states.get(folder);
  const { text, tip } = statusLabel(s);
  showStatus(text, tip, s?.phase === "proving" || s?.phase === "checking" ? "rattle.cancel" : process.platform === "win32" ? "rattle.check" : "rattle.prove");
}

// ---------------------------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------------------------

function severity(p: Problem): vscode.DiagnosticSeverity {
  return p.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
}

/** A file that the compiler names is opened only to find the end of its line: not a device, not a pipe, not a huge file */
function readable(file: string): boolean {
  try {
    const st = fs.statSync(file);
    return st.isFile() && st.size <= 8 << 20;
  } catch {
    return false;
  }
}

async function rangeAt(file: string, line: number | undefined, column: number | undefined): Promise<vscode.Range> {
  const l = Math.max(0, (line ?? 1) - 1);
  try {
    if (!readable(file)) {
      throw new Error("not a file to open");
    }
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
    if (l < doc.lineCount) {
      const text = doc.lineAt(l);
      const start = Math.min(Math.max(0, (column ?? text.firstNonWhitespaceCharacterIndex + 1) - 1), text.range.end.character);
      return new vscode.Range(l, start, l, text.range.end.character);
    }
  } catch {
    // a file that is not there: fall through
  }
  return new vscode.Range(l, Math.max(0, (column ?? 1) - 1), l, Math.max(0, (column ?? 1) - 1) + 1);
}

/**
 * Where a message of the compiler goes. The compiler names files, and a package can make it name any: a file outside every
 * folder that is open does not get a diagnostic of its own (that would open and mark a file of the person that they never
 * opened). Its message goes to the package's Rattle.json instead, with the place in its words.
 */
function placeOf(folder: string, file: string, message: string, line?: number): { full: string; line?: number; message: string; moved: boolean } {
  const full = path.resolve(folder, file);
  if (vscode.workspace.getWorkspaceFolder(vscode.Uri.file(full)) !== undefined) {
    return { full, line, message, moved: false };
  }
  return { full: path.join(folder, "Rattle.json"), line: 1, message: `In ${plain(file, 200)}${line ? `:${line}` : ""}: ${message}`, moved: true };
}

async function publish(
  folder: string,
  into: vscode.DiagnosticCollection,
  goals: Goal[],
  problems: Problem[],
): Promise<void> {
  const byFile = new Map<string, vscode.Diagnostic[]>();
  const add = (full: string, d: vscode.Diagnostic) => {
    (byFile.get(full) ?? byFile.set(full, []).get(full)!).push(d);
  };
  let budget = MAX_DIAGNOSTICS;
  let dropped = 0;
  for (const g of goals) {
    if (budget-- <= 0) {
      dropped++;
      continue;
    }
    const where = placeOf(folder, g.file ?? "src/lib.rt", goalMessage(g), g.line ?? g.declarationAt?.line);
    const col = where.moved ? undefined : g.line === undefined ? g.declarationAt?.column : g.column;
    const d = new vscode.Diagnostic(await rangeAt(where.full, where.line, col), where.message, vscode.DiagnosticSeverity.Error);
    d.source = "rattle";
    d.code = `${g.declaration}::${g.name}`;
    add(where.full, d);
    answers.set(`${vscode.Uri.file(where.full).toString()}|${d.code}`, g);
  }
  for (const p of problems) {
    if (p.file === undefined) {
      continue; // "the theorem of `x` failed, so nothing is proved": the output has it, and the goals say why
    }
    if (budget-- <= 0) {
      dropped++;
      continue;
    }
    const where = placeOf(folder, p.file, p.message, p.line);
    const d = new vscode.Diagnostic(await rangeAt(where.full, where.line, where.moved ? undefined : p.column), where.message, severity(p));
    d.source = "rattle";
    if (p.code) {
      d.code = p.code;
    }
    add(where.full, d);
  }
  if (dropped > 0) {
    const manifest = path.join(folder, "Rattle.json");
    const d = new vscode.Diagnostic(new vscode.Range(0, 0, 0, 1), `${dropped} more messages are not shown here: run cargo-rattle in a terminal to see them.`, vscode.DiagnosticSeverity.Warning);
    d.source = "rattle";
    add(manifest, d);
  }
  // replace what this collection held for this package, and nothing of other packages
  const keep: [vscode.Uri, vscode.Diagnostic[]][] = [];
  into.forEach((uri, ds) => {
    const mine = uri.fsPath.toLowerCase();
    const base = folder.toLowerCase();
    if (mine !== base && !mine.startsWith(base.endsWith(path.sep) ? base : base + path.sep)) {
      keep.push([uri, [...ds]]);
    }
  });
  into.clear();
  into.set(keep);
  for (const [file, ds] of byFile) {
    into.set(vscode.Uri.file(file), ds);
  }
}

class AnswerActions implements vscode.CodeActionProvider {
  provideCodeActions(doc: vscode.TextDocument, _r: vscode.Range, ctx: vscode.CodeActionContext): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    for (const d of ctx.diagnostics) {
      if (d.source !== "rattle" || typeof d.code !== "string") {
        continue;
      }
      const g = answers.get(`${doc.uri.toString()}|${d.code}`);
      const answer = g?.paste.find((p) => p.purpose === "answer");
      const tactic = g?.paste.find((p) => p.purpose === "default_tactic");
      const folder = packageFolder(doc.uri.fsPath);
      // one crate only: with two, the text does not say whose proofs/Lib.antt it means
      if (folder && (functions.get(folder)?.crates ?? 1) <= 1) {
        for (const [title, p] of [
          ["Add the answer to proofs/Lib.antt", answer],
          ["Turn on the default tactic in proofs/Lib.antt", tactic],
        ] as const) {
          if (p) {
            const a = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
            a.diagnostics = [d];
            a.command = { command: "rattle.addToProofs", title, arguments: [folder, p.purpose, p.text] };
            actions.push(a);
          }
        }
      }
      for (const [title, p] of [
        ["Copy the text that answers this goal (paste it into proofs/)", answer],
        ["Copy the default tactic line (paste it into proofs/Lib.antt)", tactic],
      ] as const) {
        if (p) {
          const a = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
          a.diagnostics = [d];
          a.command = { command: "rattle.copyGoalAnswer", title, arguments: [p.text] };
          actions.push(a);
        }
      }
    }
    return actions;
  }
}

// ---------------------------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------------------------

/** What this cargo-rattle offers for `check` or `prove`: JSON (`prove` of preview 2 and later, `check` of preview 3) and `--offline`. Asked once per program and command. */
async function offers(cmd: Command, sub: "check" | "prove", cwd: string): Promise<{ json: boolean; offline: boolean }> {
  const key = `${cmd.file}|${sub}`;
  const known = jsonSupport.get(key);
  if (known !== undefined) {
    return known;
  }
  const r = await capture(cmd, [sub, "--help"], cwd);
  const yes = { json: r.exitStatus === 0 && r.text.includes("--message-format"), offline: r.exitStatus === 0 && r.text.includes("--offline") };
  jsonSupport.set(key, yes);
  return yes;
}

async function runPackage(folder: string, mode: "check" | "prove", explicit = false): Promise<void> {
  if (!trusted()) {
    // a save says nothing; a command that the person asked for says why it did nothing
    if (explicit) {
      shown.push("trust");
      void vscode.window.showWarningMessage("Rattle runs programs only in a trusted workspace. Trust this folder to check or prove.");
    }
    return;
  }
  const cmd = cargoRattle(explicit);
  if (!cmd) {
    return;
  }
  const active = running.get(folder);
  if (active && active.mode === "prove" && mode === "check") {
    return; // a save during a proof must not end the proof
  }
  active?.stop();
  const mine = (latest.get(folder) ?? 0) + 1; // a run that a newer one has taken over from must not write its result
  latest.set(folder, mine);
  const previous = states.get(folder);
  setState(folder, { phase: mode === "prove" ? "proving" : "checking", goals: 0, errors: 0 });
  const { json, offline } = await offers(cmd, mode, folder);
  if (latest.get(folder) !== mine) {
    return;
  }
  // A save must not make cargo-rattle open a connection: a folder that names a dependency by https would send a request to an
  // address of its choice each time you save. A command that you ask for may download (it says so in the message that follows).
  const args = [mode, ...(json ? ["--message-format", "json"] : []), ...(!explicit && offline ? ["--offline"] : [])];
  out.appendLine(`$ ${[path.basename(cmd.file), ...args].join(" ")}   (in ${folder})`);

  const items: Item[] = [];
  const text: string[] = [];
  let kept = 0;
  let cutOff: string | undefined;
  const keep = (l: string) => {
    if (kept++ < MAX_KEPT_LINES) {
      text.push(l);
      out.appendLine(l);
    } else if (kept === MAX_KEPT_LINES + 1) {
      out.appendLine("[more output is not kept here]");
    }
  };
  // the files that this proof reads: "proved" is said for these and no others
  const files = mode === "prove" ? snapshot(folder) : undefined;
  if (mode === "prove") {
    proofs.delete(folder);
    lensesChanged.fire();
  }
  const handle = run(
    cmd,
    args,
    folder,
    (l) => {
      if (json) {
        try {
          const it = parseJsonLine(l);
          if (it) {
            if (items.length < MAX_KEPT_LINES) {
              items.push(it);
            } else {
              cutOff = cutOff ?? "The output is too long to read whole; nothing counts as proved.";
            }
            return;
          }
        } catch (e) {
          if (e instanceof UnsupportedVersion) {
            cutOff = e.message;
          }
        }
      }
      keep(l);
    },
    keep,
  );
  const entry = Object.assign(handle, { mode });
  running.set(folder, entry);
  runCount++;
  const result = await handle.done;
  if (running.get(folder) === entry) {
    running.delete(folder);
  }
  if (latest.get(folder) !== mine) {
    return; // a newer run took this place over: its result is the one that counts
  }
  if (result.stopped) {
    setState(folder, { phase: "unproved", goals: 0, errors: 0, note: "The run was stopped." });
    return;
  }
  if (result.failure) {
    const why = `cargo-rattle could not be started: ${result.failure}`;
    setState(folder, { phase: "unproved", goals: 0, errors: 0, note: why });
    tell(why, explicit);
    return;
  }

  let goals: Goal[];
  let problems: Problem[];
  let verdict: "proved" | "refused" | "failed" | "timed_out" | undefined;
  let cannot: string | undefined;
  if (json) {
    goals = items.filter((i): i is Goal => i.kind === "goal");
    problems = items.filter((i): i is Problem => i.kind === "error");
    if (mode === "prove") {
      // only a run in which everything agrees is "proved": see judgeProve
      const j = judgeProve(items, result.exitStatus);
      verdict = j.verdict === "unclear" ? undefined : j.verdict;
      if (j.why) {
        cutOff = cutOff ?? j.why;
      }
      const fin = items.find((i): i is Finished => i.kind === "finished");
      if (verdict === "failed") {
        cannot = fin?.message?.replace(/^cargo[ -]rattle: /, "");
      }
    } else {
      // `check` (preview 3): the last line says "checks", "refused" or "failed"; it never says proved
      const fins = items.filter((i): i is CheckFinished => i.kind === "check-finished");
      if (fins.length === 1 && fins[0].verdict === "failed") {
        cannot = fins[0].message?.replace(/^cargo[ -]rattle: /, "") ?? undefined;
      }
    }
  } else {
    const doc = (file: string, line: number) => {
      try {
        const full = path.resolve(folder, file);
        if (vscode.workspace.getWorkspaceFolder(vscode.Uri.file(full)) === undefined || !readable(full)) {
          return undefined;
        }
        const t = fs.readFileSync(full, "utf8").split("\n")[line - 1];
        return t === undefined ? undefined : t.length - t.trimStart().length + 1;
      } catch {
        return undefined;
      }
    };
    const rep = parseHuman(text.join("\n"), doc);
    goals = rep.goals;
    problems = rep.problems;
    verdict = result.exitStatus === 0 ? (mode === "prove" ? "proved" : undefined) : "refused";
  }
  // cargo-rattle itself refused to run, in a sentence of its own ("`prove` is for Linux only ...", "this needs Python 3.11 ..."):
  // say it in those words, and do not call the code refused
  if (!cannot && result.exitStatus !== 0 && goals.length === 0 && problems.every((p) => p.file === undefined)) {
    cannot = text.find((l) => /^cargo[ -]rattle: /.test(l))?.replace(/^cargo[ -]rattle: /, "");
  }
  if (cannot) {
    if (/--offline allows no download/.test(cannot)) {
      cannot = cannot.replace(/[.\s]*$/, ".") + " A save never downloads. Run \"Rattle: Check the package\" from the command palette (it may download the dependency), or `cargo rattle vendor` in a terminal.";
    }
    setState(folder, { phase: "unproved", goals: 0, errors: 0, note: plain(cannot) });
    tell(cannot, explicit);
    return;
  }
  const errorCount = problems.filter((p) => p.severity === "error" && p.file !== undefined).length;
  const collection = mode === "prove" ? proofDiagnostics : checkDiagnostics;
  await publish(folder, collection, goals, problems);
  if (mode === "prove") {
    // a finished proof replaces what the check said about the same files
    await publish(folder, checkDiagnostics, [], []);
  }

  const moved = mode === "prove" && (files === undefined || files !== snapshot(folder) || unsaved(folder));
  if (mode === "prove") {
    proofs.set(folder, { files, proved: !cutOff && verdict === "proved", goals });
  }
  if (cutOff) {
    setState(folder, { phase: "refused", goals: goals.length, errors: errorCount, note: cutOff });
  } else if (mode === "prove") {
    if (verdict === "proved" && moved) {
      setState(folder, { phase: "unproved", goals: 0, errors: 0, note: "Files changed while the proof ran. Prove again." });
    } else if (verdict === "proved") {
      setState(folder, { phase: "proved", goals: 0, errors: 0 });
    } else {
      setState(folder, { phase: "refused", goals: goals.length, errors: errorCount, note: verdict === "timed_out" ? "A step ran for more than an hour." : undefined });
    }
  } else if (result.exitStatus === 0) {
    // the types check, and nothing is proved: keep a proof that stands for the file as it was
    setState(folder, previous?.phase === "proved" ? { phase: "unproved", goals: 0, errors: 0, note: "Edited since the last proof." } : { phase: "unproved", goals: 0, errors: 0 });
  } else {
    setState(folder, { phase: "refused", goals: 0, errors: Math.max(errorCount, 1) });
  }
  await refreshFunctions(folder);
}

// ---------------------------------------------------------------------------------------------
// The AnTT language server
// ---------------------------------------------------------------------------------------------

let anttQueue: Promise<void> = Promise.resolve();

/** One start or restart at a time: two at once would start two servers, and every diagnostic would show twice. */
function startAntt(context: vscode.ExtensionContext): Promise<void> {
  anttQueue = anttQueue.then(() => startAnttNow(context));
  return anttQueue;
}

// ---------------------------------------------------------------------------------------------
// The Rattle language server (rattle-lsp, for .rt files)
// ---------------------------------------------------------------------------------------------

/**
 * What the server may not register: the extension owns diagnostics (cargo-rattle check/prove) and formatting (cargo-rattle fmt).
 * Emptying the answers in the middleware is not enough: a second formatter for .rt stays registered, and with two of them
 * VS Code does not run ours for Format Document or on save.
 */
const NOT_FROM_SERVER = new Set(["textDocument/diagnostic", "textDocument/formatting", "textDocument/rangeFormatting", "textDocument/onTypeFormatting"]);

class RattleLspClient extends LanguageClient {
  /** We ended it: what the library then reports as errors is what we asked for */
  ended = false;

  override error(message: string, data?: unknown, showNotification: boolean | "force" = true): void {
    if (showNotification && !this.ended) {
      shown.push(message);
    }
    super.error(message, data, this.ended ? false : showNotification);
  }

  /** The library also calls this while it starts, where it can only fail, and drops the promise */
  override stop(timeout?: number): Promise<void> {
    return super.stop(timeout).catch(() => {});
  }

  override registerFeature(feature: Parameters<LanguageClient["registerFeature"]>[0]): void {
    if (!("registrationType" in feature) || !NOT_FROM_SERVER.has(feature.registrationType.method)) {
      super.registerFeature(feature);
    }
  }
}

/** One client and every process it started: the library forgets a process that has not finished `initialize`, so we keep them. */
interface RtServer {
  client: RattleLspClient;
  processes: Set<ChildProcess>;
  /** Ends the wait for a server that never answers `initialize` */
  giveUp(): void;
}

let rtServer: RtServer | undefined;
let rtQueue: Promise<void> = Promise.resolve();
let rtAsked = 0;

/** One start or restart at a time, same as AnTT; only the last one that was asked for starts a server. */
function startRattleLsp(): Promise<void> {
  const turn = ++rtAsked;
  rtServer?.giveUp();
  rtQueue = rtQueue.then(() => startRattleLspNow(turn)).catch((e) => out.appendLine(`rattle-lsp: ${String(e)}`));
  return rtQueue;
}

async function startRattleLspNow(turn: number): Promise<void> {
  await stopRattleLsp();
  if (turn !== rtAsked || !trusted() || !config().get<boolean>("lsp.enable", false)) {
    return;
  }
  const named = config().get<string>("lsp.path", "").trim();
  const lsp = locateRattleLsp(env(), named);
  if (!lsp) {
    out.appendLine(named ? `rattle-lsp was not found: rattle.lsp.path is ${named}` : "rattle-lsp was not found (the Rattle language server for .rt files). It is optional: pipx install rattle-lsp (https://github.com/saadfikri/rattle-lsp)");
    return;
  }
  const processes = new Set<ChildProcess>();
  const start = async (): Promise<ChildProcess> => {
    if (c.ended) {
      throw new Error("stopped");
    }
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    const p = spawn(lsp, [], {
      cwd: root?.scheme === "file" && fs.existsSync(root.fsPath) ? root.fsPath : undefined,
      // for a server that can leave out what the extension does itself; 0.2.0 does not read it
      env: { ...process.env, VSCODE_RATTLE_EXTENSION: "1" },
    });
    processes.add(p);
    p.once("exit", () => processes.delete(p));
    await new Promise<void>((resolve, reject) => {
      p.once("spawn", resolve);
      p.once("error", (e) => {
        processes.delete(p);
        reject(e);
      });
    });
    return p;
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: "file", language: "rattle" }],
    outputChannel: out,
    errorHandler: {
      error: (e, message, count) => usual.error(e, message, count),
      closed: () => (c.ended ? { action: CloseAction.DoNotRestart, handled: true } : usual.closed()),
    },
    // the first start, or one after a crash
    initializationFailedHandler: (e) => {
      if (!c.ended) {
        const message = `Rattle: rattle-lsp could not start: ${plain(e instanceof Error ? e.message : String(e))}. See the Rattle output.`;
        shown.push(message);
        void vscode.window.showErrorMessage(message);
        void stopRattleLsp();
      }
      return false;
    },
    middleware: {
      handleDiagnostics: () => {},
      // The server reads one file, `cargo-rattle status` the whole package: what the extension can answer it answers alone,
      // or the same place would be offered twice.
      provideDefinition: (doc, pos, token, next) => (placesOf(doc, pos).length > 0 ? undefined : next(doc, pos, token)),
    },
  };
  const c = new RattleLspClient("rattle-lsp", "Rattle", start, clientOptions);
  const usual = c.createDefaultErrorHandler();
  let giveUp = (): void => {};
  const givenUp = new Promise<void>((resolve) => (giveUp = resolve));
  const server: RtServer = { client: c, processes, giveUp };
  rtServer = server;
  try {
    const started = c.start().then(() => {
      if (c.isRunning() && !c.ended) { // the library also resolves this for a start that was cut short
        out.appendLine(`rattle-lsp started: ${lsp}`);
      }
    });
    await Promise.race([started, givenUp]);
    started.catch(() => {}); // given up before it failed
  } catch (e) {
    out.appendLine(`rattle-lsp could not start: ${String(e)}`);
    await stopRattleLsp();
  }
}

/** Asks the server to end, and ends what is left of it: a client that is still starting cannot be stopped by the library. */
async function stopRattleLsp(): Promise<void> {
  const s = rtServer;
  rtServer = undefined;
  if (!s) {
    return;
  }
  s.client.ended = true;
  s.giveUp();
  if (s.client.isRunning()) {
    await s.client.stop();
    const left = [...s.processes].map((p) => new Promise((resolve) => p.once("exit", resolve)));
    await Promise.race([Promise.all(left), new Promise((resolve) => setTimeout(resolve, 1000))]);
  }
  for (const p of s.processes) {
    p.kill("SIGKILL");
  }
}

// ---------------------------------------------------------------------------------------------
// Format Document: `cargo-rattle fmt --stdin`
// ---------------------------------------------------------------------------------------------

let formatter: vscode.Disposable | undefined;
let formatMessageShown: string | undefined;
let formatTried = 0;

/** Offer the formatter for .rt files when cargo-rattle has the command, and say nothing when it has not */
async function refreshFormatter(): Promise<void> {
  const myTurn = ++formatTried;
  formatter?.dispose();
  formatter = undefined;
  if (!trusted() || !config().get<boolean>("format.enable", true)) {
    return;
  }
  const r = locateCargoRattle(env(), config().get<string>("compilerPath", ""));
  if (!("found" in r)) {
    return;
  }
  const help = await capture(r.found, ["--help"], os.tmpdir());
  if (myTurn !== formatTried || help.exitStatus !== 0 || !listsFmt(help.text)) {
    return;
  }
  formatter = vscode.languages.registerDocumentFormattingEditProvider({ language: "rattle", scheme: "file" }, {
    async provideDocumentFormattingEdits(doc, _options, token) {
      return formatDocument(doc, token);
    },
  });
}

async function formatDocument(doc: vscode.TextDocument, token: vscode.CancellationToken): Promise<vscode.TextEdit[]> {
  if (!trusted()) {
    return [];
  }
  const r = locateCargoRattle(env(), config().get<string>("compilerPath", ""));
  if (!("found" in r)) {
    return [];
  }
  const cwd = packageFolder(doc.uri.fsPath) ?? path.dirname(doc.uri.fsPath);
  const input = doc.getText(); // with the line ends of the document: cargo-rattle keeps all-LF and all-CRLF
  const result = await filter(r.found, ["fmt", "--stdin"], cwd, Buffer.from(input, "utf8"), 30000, (stop) => token.onCancellationRequested(stop));
  const f = interpretFormat(result, input);
  if (f.kind === "stopped" || f.kind === "same") {
    return [];
  }
  if (f.kind === "error") {
    out.appendLine(`Format: ${f.message}`);
    formatMessageShown = f.message;
    shown.push(`Rattle: ${plain(f.message)}`);
    void vscode.window.showWarningMessage(`Rattle: ${plain(f.message)}`);
    return [];
  }
  formatMessageShown = undefined;
  const all = new vscode.Range(doc.positionAt(0), doc.positionAt(input.length));
  return [vscode.TextEdit.replace(all, f.text)];
}

const ANTT_MISSING =
  process.platform === "win32"
    ? `antt was not found, so .antt files get colors only. The Windows package of Rattle has none: take antt-x86_64-windows.zip from the same release (${INSTALL_URL}), unpack it, and put the path of antt.exe in the setting rattle.anttPath.`
    : `antt was not found, so .antt files get colors only. Put the path of antt in the setting rattle.anttPath, or install a Rattle package that has it (${INSTALL_URL}).`;
let anttMissing = false;
let anttMissingShown: string | undefined;

/** Once, and only when somebody has an .antt file open: a Rattle user who never opens one is not told */
function tellAnttMissing(): void {
  if (anttMissing && anttMissingShown === undefined && vscode.workspace.textDocuments.some((d) => d.languageId === "antt")) {
    anttMissingShown = ANTT_MISSING;
    shown.push(ANTT_MISSING);
    void vscode.window.showInformationMessage(ANTT_MISSING);
  }
}

async function startAnttNow(context: vscode.ExtensionContext): Promise<void> {
  await stopAntt();
  if (!trusted() || !config().get<boolean>("antt.enable", true)) {
    return;
  }
  const beside = locateCargoRattle(env(), config().get<string>("compilerPath", ""));
  const antt = locateAntt(env(), config().get<string>("anttPath", ""), "found" in beside ? beside.found : undefined);
  if (!antt) {
    out.appendLine(ANTT_MISSING);
    anttMissing = true;
    tellAnttMissing();
    return;
  }
  anttMissing = false;
  const serverOptions: ServerOptions = { command: antt, args: ["lsp"], transport: TransportKind.stdio };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: "file", language: "antt" }],
    outputChannel: out,
    middleware: {
      // The proofs of a Rattle package have no antt project: `antt lsp` cannot read them and says so as an error on line 1.
      // `cargo-rattle prove` is what checks them. Every other message of antt stays.
      handleDiagnostics(uri, diagnostics, next) {
        const folder = uri.scheme === "file" ? packageFolder(uri.fsPath) : undefined;
        const mine = folder !== undefined && /^(proofs|specs|lemmas)[\\/]/.test(path.relative(folder, uri.fsPath));
        next(uri, mine ? diagnostics.filter((d) => !/ has no project file, and antt checks a file only as a module of a library/.test(d.message)) : diagnostics);
      },
    },
  };
  client = new LanguageClient("antt", "AnTT", serverOptions, clientOptions);
  context.subscriptions.push({ dispose: () => void stopAntt() });
  try {
    await client.start();
    out.appendLine(`antt lsp started: ${antt}`);
  } catch (e) {
    out.appendLine(`antt lsp could not start: ${String(e)}`);
    client = undefined;
  }
}

async function stopAntt(): Promise<void> {
  const c = client;
  client = undefined;
  if (c) {
    try {
      await c.stop();
    } catch {
      // already gone
    }
  }
}

// ---------------------------------------------------------------------------------------------

export async function activate(context: vscode.ExtensionContext): Promise<Api> {
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.name = "Rattle proof status";
  context.subscriptions.push(out, proofDiagnostics, checkDiagnostics, status);

  // A proof stands for the files as they were. A file that changes on disk (another editor, git, a formatter, a build) ends
  // "proved" as well as an edit in an open window does; the old code saw only the second.
  const staleOnDisk = (uri: vscode.Uri) => {
    if (uri.scheme !== "file" || /[\\/](target|\.git|node_modules)[\\/]/.test(uri.fsPath)) {
      return;
    }
    const f = packageFolder(uri.fsPath);
    lensesChanged.fire();
    // An event can come late, after the proof that already read this write, or for a write that changed nothing: what
    // ends "proved" is that the files are not the ones that were proved.
    if (f && states.get(f)?.phase === "proved" && !filesProved(f)) {
      setState(f, { phase: "unproved", goals: 0, errors: 0, note: "Files changed since the last proof." });
    }
  };
  const diskWatcher = vscode.workspace.createFileSystemWatcher("**/{*.rt,*.antt,Rattle.json,Rattle.lock.json}");
  context.subscriptions.push(diskWatcher, diskWatcher.onDidChange(staleOnDisk), diskWatcher.onDidCreate(staleOnDisk), diskWatcher.onDidDelete(staleOnDisk));

  const folderOf = (doc: vscode.TextDocument): string | undefined =>
    doc.uri.scheme === "file" ? packageFolder(doc.uri.fsPath) : undefined;

  const prove = async (folder?: string) => {
    const f = folder ?? packageOfActive();
    if (!f) {
      explainNoPackage();
      return;
    }
    if (running.has(f) && states.get(f)?.phase === "proving") {
      running.get(f)?.stop();
      return;
    }
    await vscode.workspace.saveAll(false);
    await runPackage(f, "prove", true);
  };

  const refreshActive = () => {
    const d = vscode.window.activeTextEditor?.document;
    const f = d && folderOf(d);
    if (f) {
      void refreshFunctions(f);
    }
  };

  /** Proofs are for Linux. Say what this PC has; a program starts only when the person picks a button that says so. */
  const proveOnWindows = async () => {
    if (!packageOfActive()) {
      explainNoPackage();
      return;
    }
    const message = windowsHelp(linuxHere(env(), process.env.ProgramFiles ?? "C:\\Program Files"));
    shown.push(message);
    const reopen = "Reopen in WSL";
    const install = "Open the install page";
    // the WSL extension registers its command only once it has started, so ask for the extension, not only for the command
    const canReopen = vscode.extensions.getExtension("ms-vscode-remote.remote-wsl") !== undefined
      || (await vscode.commands.getCommands(true)).includes("remote-wsl.reopenInWSL");
    // not awaited: the command ends now, and a button is followed when the person picks one
    void vscode.window.showInformationMessage(message, ...(canReopen ? [reopen, install] : [install])).then((pick) => {
      if (pick === reopen) {
        void vscode.commands.executeCommand("remote-wsl.reopenInWSL");
      } else if (pick === install) {
        void vscode.env.openExternal(vscode.Uri.parse(INSTALL_URL));
      }
    });
  };

  const addToProofs = async (folder: string, purpose: string, text: string) => {
    if (!trusted()) {
      return;
    }
    const uri = vscode.Uri.file(path.join(folder, "proofs", "Lib.antt"));
    let doc: vscode.TextDocument | undefined;
    try {
      await vscode.workspace.fs.stat(uri);
      doc = await vscode.workspace.openTextDocument(uri);
    } catch {
      doc = undefined;
    }
    const old = doc?.getText() ?? "";
    const next = purpose === "default_tactic" ? addTactic(old, text) : addAnswer(old, text);
    if (next === undefined) {
      shown.push("proofs: already there");
      void vscode.window.showInformationMessage("proofs/Lib.antt already has this. Prove again.");
      return;
    }
    const edit = new vscode.WorkspaceEdit();
    if (doc) {
      edit.replace(uri, new vscode.Range(doc.positionAt(0), doc.positionAt(old.length)), next);
    } else {
      edit.createFile(uri, { contents: Buffer.from(next, "utf8"), ignoreIfExists: true });
    }
    await vscode.workspace.applyEdit(edit);
    // shown beside the code, so that the person sees what was written; the edit can be undone there
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false });
  };

  const runProgram = async () => {
    const f = packageOfActive();
    if (!f) {
      explainNoPackage();
      return;
    }
    if (!trusted()) {
      shown.push("trust");
      void vscode.window.showWarningMessage("Rattle runs programs only in a trusted workspace. Trust this folder to run the package.");
      return;
    }
    const cmd = cargoRattle(true);
    if (!cmd) {
      return;
    }
    await vscode.workspace.saveAll(false);
    const folderObj = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(f));
    const task = new vscode.Task(
      { type: "rattle", command: "run" },
      folderObj ?? vscode.TaskScope.Workspace,
      "Run",
      "Rattle",
      // a program and its arguments, never a shell string: a folder name with spaces or an umlaut needs no quoting
      new vscode.ProcessExecution(cmd.exe, [...cmd.prefix, "run"], { cwd: f, env: { NO_COLOR: "1", PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" } }),
    );
    task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true, focus: false };
    runTasks++;
    await vscode.tasks.executeTask(task);
  };

  context.subscriptions.push(
    vscode.commands.registerCommand("rattle.prove", () => (process.platform === "win32" ? proveOnWindows() : prove())),
    vscode.commands.registerCommand("rattle.explainFunction", (folder: string, name: string) => {
      const f = functions.get(folder)?.functions.find((x) => x.name === name);
      if (f) {
        const s = stateOf(folder, f);
        const message = `${f.name}: ${s.label.replace(/^\$\([^)]*\)\s*/, "")}. ${s.detail}`;
        shown.push(plain(message));
        void vscode.window.showInformationMessage(plain(message));
        if (s.mark === "open") {
          void vscode.commands.executeCommand("workbench.actions.view.problems");
        }
      }
    }),
    vscode.commands.registerCommand("rattle.addToProofs", addToProofs),
    vscode.languages.registerDefinitionProvider({ language: "rattle", scheme: "file" }, definitions),
    vscode.languages.registerHoverProvider({ language: "rattle", scheme: "file" }, hovers),
    vscode.commands.registerCommand("rattle.check", async () => {
      const f = packageOfActive();
      if (!f) {
        explainNoPackage();
        return;
      }
      await vscode.workspace.saveAll(false);
      await runPackage(f, "check", true);
    }),
    vscode.commands.registerCommand("rattle.run", runProgram),
    vscode.commands.registerCommand("rattle.showInstall", () => {
      const m = missingShown ?? "Rattle was not found.";
      tellMissing(m);
    }),
    vscode.commands.registerCommand("rattle.explainNoPackage", explainNoPackage),
    lensesChanged,
    vscode.languages.registerCodeLensProvider({ language: "rattle", scheme: "file" }, {
      onDidChangeCodeLenses: lensesChanged.event,
      provideCodeLenses(doc) {
        if (!trusted() || !packageFolder(doc.uri.fsPath)) {
          return [];
        }
        const lenses: vscode.CodeLens[] = functionLenses(doc);
        for (let i = 0; i < doc.lineCount; i++) {
          if (/^\s*(pub\s+)?fn\s+main\s*\(/.test(doc.lineAt(i).text)) {
            const r = new vscode.Range(i, 0, i, 0);
            lenses.push(new vscode.CodeLens(r, { title: "Run", command: "rattle.run", tooltip: "Build the package and run it" }));
            if (process.platform !== "win32") {
              // the Windows package proves nothing: no button that can only say so
              lenses.push(new vscode.CodeLens(r, { title: "Prove", command: "rattle.prove", tooltip: "Prove the contracts of the package" }));
            }
          }
        }
        return lenses;
      },
    }),
    vscode.commands.registerCommand("rattle.cancel", () => {
      const f = packageOfActive();
      if (f) {
        running.get(f)?.stop();
      }
    }),
    vscode.commands.registerCommand("rattle.showOutput", () => out.show(true)),
    vscode.commands.registerCommand("rattle.copyGoalAnswer", async (text: string) => {
      await vscode.env.clipboard.writeText(text);
      void vscode.window.setStatusBarMessage("Copied. Paste it into proofs/.", 4000);
    }),
    vscode.workspace.onDidOpenTextDocument((d) => {
      if (d.languageId === "antt") {
        tellAnttMissing();
      }
    }),
    vscode.commands.registerCommand("rattle.restartAntt", () => startAntt(context)),
    vscode.commands.registerCommand("rattle.restartRattleLsp", () => startRattleLsp()),
    vscode.languages.registerCodeActionsProvider({ language: "rattle" }, new AnswerActions(), {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    vscode.window.onDidChangeActiveTextEditor((e) => {
      refreshCompiler();
      const f = e && folderOf(e.document);
      if (f && !functions.has(f)) {
        void refreshFunctions(f);
      }
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      const f = folderOf(doc);
      if (!f || !/\.(rt|antt)$/.test(doc.fileName)) {
        return;
      }
      if (config().get<boolean>("proveOnSave", false)) {
        void runPackage(f, "prove");
      } else if (doc.languageId === "rattle" && config().get<boolean>("checkOnSave", true)) {
        void runPackage(f, "check");
      } else {
        void refreshFunctions(f);
      }
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      const f = folderOf(e.document);
      const s = f ? states.get(f) : undefined;
      if (f && e.contentChanges.length > 0) {
        lensesChanged.fire();
      }
      // a window that reads a file again from disk also reports a change: then its text is the file's, and the file is as proved
      if (f && s?.phase === "proved" && e.contentChanges.length > 0 && /\.(rt|antt)$/.test(e.document.fileName)
        && !(sameAsDisk(e.document) && filesProved(f))) {
        setState(f, { phase: "unproved", goals: 0, errors: 0, note: "Edited since the last proof." });
      }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("rattle")) {
        jsonSupport = new Map();
        warnedMissing = false;
        refreshCompiler();
        void startAntt(context);
        void startRattleLsp();
        void refreshFormatter();
      }
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      renderStatus();
      refreshActive();
      void startAntt(context);
      void startRattleLsp();
      void refreshFormatter();
    }),
    { dispose: () => formatter?.dispose() },
  );

  refreshCompiler();
  refreshActive();
  void startAntt(context);
  void startRattleLsp();
  void refreshFormatter();

  return {
    state: (f) => states.get(f),
    prove: (f) => runPackage(f, "prove"),
    check: (f) => runPackage(f, "check"),
    statusText: () => status.text,
    anttRunning: () => client !== undefined,
    rtLspRunning: () => rtServer !== undefined,
    anttMissingMessage: () => anttMissingShown,
    formatterOffered: () => formatter !== undefined,
    formatMessage: () => formatMessageShown,
    refreshFormatter,
    missingMessage: () => missingShown,
    runs: () => runCount,
    runTaskCount: () => runTasks,
    messages: () => [...shown],
    refreshFunctions,
  };
}

export async function deactivate(): Promise<void> {
  for (const r of running.values()) {
    r.stop();
  }
  rtAsked++; // a start that waits in the queue must not run any more
  await Promise.all([stopAntt(), stopRattleLsp()]);
}
