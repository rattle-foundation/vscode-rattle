import * as vscode from "vscode";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from "vscode-languageclient/node";
import { interpretFormat, listsFmt } from "./fmt";
import { Command, Env, INSTALL_URL, locateAntt, locateCargoRattle } from "./locate";
import {
  Goal,
  Item,
  Problem,
  UnsupportedVersion,
  goalMessage,
  parseHuman,
  parseJsonLine,
} from "./messages";
import { Running, capture, filter, run } from "./runner";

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
}

const out = vscode.window.createOutputChannel("Rattle");
const proofDiagnostics = vscode.languages.createDiagnosticCollection("rattle-proof");
const checkDiagnostics = vscode.languages.createDiagnosticCollection("rattle-check");
const states = new Map<string, PackageState>();
const running = new Map<string, Running & { mode: "check" | "prove" }>();
const answers = new Map<string, Goal>(); // by uri + code, for the code action
let status: vscode.StatusBarItem;
let client: LanguageClient | undefined;
let warnedMissing = false;
let missingShown: string | undefined;
let runCount = 0;
let runTasks = 0;
const shown: string[] = [];
const latest = new Map<string, number>();
let jsonSupport = new Map<string, boolean>();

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
      ? `${path.basename(doc.fileName)} is not in a Rattle package: there is no Rattle.json in its folder or above it inside the folder you opened. Open the package's folder, or make one with \`cargo rattle new NAME\`.`
      : "Open a file of a Rattle package (a folder with Rattle.json) first.";
  shown.push(message);
  void vscode.window.showInformationMessage(message);
}

/** A sentence that cargo-rattle said about why it did nothing: once for a save, every time for a command */
function tell(message: string, explicit: boolean): void {
  if (explicit || !told.has(message)) {
    told.add(message);
    shown.push(`Rattle: ${message}`);
    void vscode.window.showWarningMessage(`Rattle: ${message}`);
  }
}

function setState(folder: string, s: PackageState): void {
  states.set(folder, s);
  renderStatus();
}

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

async function rangeAt(file: string, line: number | undefined, column: number | undefined): Promise<vscode.Range> {
  const l = Math.max(0, (line ?? 1) - 1);
  try {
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

async function publish(
  folder: string,
  into: vscode.DiagnosticCollection,
  goals: Goal[],
  problems: Problem[],
): Promise<void> {
  const byFile = new Map<string, vscode.Diagnostic[]>();
  const add = (file: string, d: vscode.Diagnostic) => {
    const full = path.isAbsolute(file) ? file : path.join(folder, file);
    (byFile.get(full) ?? byFile.set(full, []).get(full)!).push(d);
  };
  for (const g of goals) {
    const file = g.file ?? "src/lib.rt";
    const line = g.line ?? g.declarationAt?.line;
    const col = g.line === undefined ? g.declarationAt?.column : g.column;
    const d = new vscode.Diagnostic(await rangeAt(path.isAbsolute(file) ? file : path.join(folder, file), line, col), goalMessage(g), vscode.DiagnosticSeverity.Error);
    d.source = "rattle";
    d.code = `${g.declaration}::${g.name}`;
    add(file, d);
    answers.set(`${vscode.Uri.file(path.isAbsolute(file) ? file : path.join(folder, file)).toString()}|${d.code}`, g);
  }
  for (const p of problems) {
    if (p.file === undefined) {
      continue; // "the theorem of `x` failed, so nothing is proved": the output has it, and the goals say why
    }
    const full = path.isAbsolute(p.file) ? p.file : path.join(folder, p.file);
    const d = new vscode.Diagnostic(await rangeAt(full, p.line, p.column), p.message, severity(p));
    d.source = "rattle";
    if (p.code) {
      d.code = p.code;
    }
    add(p.file, d);
  }
  // replace what this collection held for this package, and nothing of other packages
  const keep: [vscode.Uri, vscode.Diagnostic[]][] = [];
  into.forEach((uri, ds) => {
    if (!uri.fsPath.toLowerCase().startsWith(folder.toLowerCase())) {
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

async function supportsJson(cmd: Command, cwd: string): Promise<boolean> {
  const key = cmd.file;
  const known = jsonSupport.get(key);
  if (known !== undefined) {
    return known;
  }
  const r = await capture(cmd, ["prove", "--help"], cwd);
  const yes = r.exitStatus === 0 && r.text.includes("--message-format");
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
  const json = mode === "prove" && (await supportsJson(cmd, folder));
  if (latest.get(folder) !== mine) {
    return;
  }
  const args = mode === "prove" ? (json ? ["prove", "--message-format", "json"] : ["prove"]) : ["check"];
  out.appendLine(`$ ${[path.basename(cmd.file), ...args].join(" ")}   (in ${folder})`);

  const items: Item[] = [];
  const text: string[] = [];
  let cutOff: string | undefined;
  const handle = run(
    cmd,
    args,
    folder,
    (l) => {
      if (json) {
        try {
          const it = parseJsonLine(l);
          if (it) {
            items.push(it);
            return;
          }
        } catch (e) {
          if (e instanceof UnsupportedVersion) {
            cutOff = e.message;
          }
        }
      }
      text.push(l);
      out.appendLine(l);
    },
    (l) => {
      text.push(l);
      out.appendLine(l);
    },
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
  if (json) {
    goals = items.filter((i): i is Goal => i.kind === "goal");
    problems = items.filter((i): i is Problem => i.kind === "error");
    const fin = items.find((i) => i.kind === "finished");
    verdict = fin && fin.kind === "finished" ? fin.verdict : undefined;
    if (!fin) {
      cutOff = cutOff ?? "The output ended without a verdict; nothing counts as proved.";
    }
  } else {
    const doc = (file: string, line: number) => {
      try {
        const full = path.isAbsolute(file) ? file : path.join(folder, file);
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
  let cannot: string | undefined;
  const fin = items.find((i) => i.kind === "finished");
  if (json && fin && fin.kind === "finished" && fin.verdict === "failed") {
    cannot = fin.message?.replace(/^cargo[ -]rattle: /, "");
  }
  if (!cannot && result.exitStatus !== 0 && goals.length === 0 && problems.every((p) => p.file === undefined)) {
    cannot = text.find((l) => /^cargo[ -]rattle: /.test(l))?.replace(/^cargo[ -]rattle: /, "");
  }
  if (cannot) {
    setState(folder, { phase: "unproved", goals: 0, errors: 0, note: cannot });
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

  if (cutOff) {
    setState(folder, { phase: "refused", goals: goals.length, errors: errorCount, note: cutOff });
  } else if (mode === "prove") {
    if (verdict === "proved") {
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
    shown.push(`Rattle: ${f.message}`);
    void vscode.window.showWarningMessage(`Rattle: ${f.message}`);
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
    vscode.commands.registerCommand("rattle.prove", () => prove()),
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
    vscode.languages.registerCodeLensProvider({ language: "rattle", scheme: "file" }, {
      provideCodeLenses(doc) {
        if (!trusted() || !packageFolder(doc.uri.fsPath)) {
          return [];
        }
        const lenses: vscode.CodeLens[] = [];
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
    vscode.languages.registerCodeActionsProvider({ language: "rattle" }, new AnswerActions(), {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      refreshCompiler();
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
      }
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      const f = folderOf(e.document);
      const s = f ? states.get(f) : undefined;
      if (f && s?.phase === "proved" && e.contentChanges.length > 0 && /\.(rt|antt)$/.test(e.document.fileName)) {
        setState(f, { phase: "unproved", goals: 0, errors: 0, note: "Edited since the last proof." });
      }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("rattle")) {
        jsonSupport = new Map();
        warnedMissing = false;
        refreshCompiler();
        void startAntt(context);
        void refreshFormatter();
      }
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      renderStatus();
      void startAntt(context);
      void refreshFormatter();
    }),
    { dispose: () => formatter?.dispose() },
  );

  refreshCompiler();
  void startAntt(context);
  void refreshFormatter();

  return {
    state: (f) => states.get(f),
    prove: (f) => runPackage(f, "prove"),
    check: (f) => runPackage(f, "check"),
    statusText: () => status.text,
    anttRunning: () => client !== undefined,
    anttMissingMessage: () => anttMissingShown,
    formatterOffered: () => formatter !== undefined,
    formatMessage: () => formatMessageShown,
    refreshFormatter,
    missingMessage: () => missingShown,
    runs: () => runCount,
    runTaskCount: () => runTasks,
    messages: () => [...shown],
  };
}

export async function deactivate(): Promise<void> {
  for (const r of running.values()) {
    r.stop();
  }
  await stopAntt();
}
