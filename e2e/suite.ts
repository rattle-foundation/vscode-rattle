// Runs inside VS Code. Each suite does what a person would do, and checks what the person would see.
import * as vscode from "vscode";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { execFile } from "node:child_process";

interface Api {
  state(folder: string): { phase: string; goals: number; errors: number; note?: string } | undefined;
  prove(folder: string): Promise<void>;
  check(folder: string): Promise<void>;
  statusText(): string;
  anttRunning(): boolean;
  rtLspRunning(): boolean;
  anttMissingMessage(): string | undefined;
  formatterOffered(): boolean;
  formatMessage(): string | undefined;
  refreshFormatter(): Promise<void>;
  missingMessage(): string | undefined;
  runs(): number;
  runTaskCount(): number;
  messages(): string[];
  refreshFunctions(folder: string): Promise<void>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const theme = process.env.THEME ?? "dark";

async function shot(name: string, keepNotifications = false): Promise<void> {
  const dir = process.env.SHOTS;
  if (!dir) {
    return;
  }
  await vscode.commands.executeCommand("workbench.action.closeAuxiliaryBar");
  if (!keepNotifications) {
    // the banner "All installed extensions are temporarily disabled" belongs to the test setup, not to the picture
    await vscode.commands.executeCommand("notifications.clearAll");
  }
  await sleep(500);
  // `import` of ImageMagick on the virtual screen of xvfb. An argument list, no shell.
  await new Promise<void>((resolve) => {
    execFile("import", ["-window", "root", path.join(dir, `${name}-${theme}.png`)], () => resolve());
  });
}

function count(pattern: string): Promise<number> {
  return new Promise((resolve) => {
    execFile("pgrep", ["-fc", pattern], (_e, out) => resolve(Number(String(out).trim()) || 0));
  });
}

async function waitFor(what: string, f: () => boolean | Promise<boolean>, ms = 60000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await f())) {
    if (Date.now() > end) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(200);
  }
}

const folder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "";
const setCompiler = (v: string | undefined) => vscode.workspace.getConfiguration("rattle").update("compilerPath", v, vscode.ConfigurationTarget.Global);

async function open(rel: string): Promise<vscode.TextEditor> {
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(process.env.WALK_FILE ?? path.join(folder(), rel)));
  return vscode.window.showTextDocument(doc);
}

async function api(): Promise<Api> {
  return vscode.extensions.getExtension<Api>("RattleFoundation.rattle")!.activate();
}

// ---------------------------------------------------------------------------------------------

async function pictures(expect: "refused" | "proved"): Promise<void> {
  const ed = await open("src/main.rt");
  assert.equal(ed.document.languageId, "rattle");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  await a.check(f);
  assert.equal(a.state(f)?.phase, "unproved");
  assert.match(a.statusText(), /not proved/);
  await shot(`${expect}-0-checked`);
  await a.prove(f);
  const diags = vscode.languages.getDiagnostics(ed.document.uri).filter((d) => d.source === "rattle");
  if (expect === "refused") {
    assert.equal(a.state(f)?.phase, "refused");
    assert.match(a.statusText(), /refused \(2\)/);
    assert.equal(diags.length, 2, JSON.stringify(diags.map((d) => d.message)));
    assert.match(diags[0].message, /^(Counterexample: args\.x = \d+, args\.y = \d+|(Broken by|Values at this goal): [^\n]*\bx = \d+)/);
    assert.equal(diags[0].range.start.line, 6, "line 7, as the compiler counts it");
    await vscode.window.showTextDocument(ed.document, { selection: new vscode.Range(6, 8, 6, 8) });
    await vscode.commands.executeCommand("workbench.actions.view.problems");
    await sleep(800);
    await vscode.commands.executeCommand("editor.action.showHover");
  } else {
    assert.equal(a.state(f)?.phase, "proved");
    assert.match(a.statusText(), /proved/);
    assert.equal(diags.length, 0);
    await vscode.commands.executeCommand("workbench.actions.view.problems");
  }
  await sleep(2000);
  await shot(`${expect}-1-result`);
  if (expect === "proved") {
    await vscode.window.activeTextEditor!.edit((b) => b.insert(new vscode.Position(0, 0), "// edited\n"));
    await waitFor("not proved after an edit", () => a.state(f)?.phase === "unproved", 5000);
    assert.match(a.statusText(), /not proved/);
  }
}

async function checkError(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  const text = ed.document.getText();
  const at = text.indexOf("max(3, 7));");
  assert.ok(at >= 0);
  // a call with one argument too many, on line 12
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(at), ed.document.positionAt(at + 10)), "max(3, 7, 9));"));
  await ed.document.save(); // the check on save runs by itself
  await waitFor("the check", () => a.state(f)?.phase === "refused", 60000);
  const d = vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle");
  console.log("check diagnostics: " + JSON.stringify(d.map((x) => [x.range.start.line + 1, x.range.start.character + 1, x.message])));
  assert.equal(d.length >= 1, true);
  assert.equal(d[0].range.start.line, 11, "line 12");
  assert.equal(d[0].severity, vscode.DiagnosticSeverity.Error);
  assert.match(a.statusText(), /refused/);
  await vscode.commands.executeCommand("workbench.actions.view.problems");
  await sleep(1500);
  await shot("check-error");
  // the fix, saved: the error goes
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(at), ed.document.positionAt(at + 14)), "max(3, 7));"));
  await ed.document.save();
  await waitFor("the error gone", () => vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle").length === 0, 60000);
}

// On Windows, with the Windows package: a package of `cargo-rattle new`, in a folder with spaces.
async function windows(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  const text = ed.document.getText();
  const at = text.indexOf("double(21)");
  assert.ok(at >= 0);
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(at), ed.document.positionAt(at + 10)), "double(21, 3)"));
  await ed.document.save();
  await waitFor("the check", () => a.state(f)?.phase === "refused", 60000);
  const d = vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle");
  console.log("diagnostics: " + JSON.stringify(d.map((x) => [x.range.start.line + 1, x.range.start.character + 1, x.message])) + " in " + f);
  assert.equal(d.length >= 1, true);
  assert.equal(d[0].range.start.line, 13);
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(at), ed.document.positionAt(at + 13)), "double(21)"));
  await ed.document.save();
  await waitFor("the check without error", () => a.state(f)?.phase === "unproved", 60000);
  await a.prove(f);
  const s = a.state(f);
  console.log("after prove: " + JSON.stringify(s));
  assert.equal(s?.phase, "unproved");
  assert.match(s?.note ?? "", /^`prove` is for Linux only/);
  assert.equal(vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle").length, 0);
  // a stop: a proof cannot run here, so stop what a check does not even start; the process tree is tested in test/win.test.ts
  assert.equal(a.anttRunning(), false, "no antt in the Windows package");
}

// Windows: the Windows package has no antt. Without the setting, one sentence; with antt.exe from the AnTT zip, the server starts and the goal shows.
async function windowsAntt(): Promise<void> {
  const ed = await open("src/Lib.antt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await vscode.workspace.getConfiguration("rattle").update("anttPath", undefined, vscode.ConfigurationTarget.Global);
  await vscode.commands.executeCommand("rattle.restartAntt");
  await sleep(1500);
  assert.equal(a.anttRunning(), false);
  const said = a.anttMissingMessage();
  console.log("said: " + said);
  assert.match(said ?? "", /antt-x86_64-windows\.zip.*rattle\.anttPath/);
  await vscode.commands.executeCommand("rattle.restartAntt");
  await sleep(500);
  assert.equal(a.anttMissingMessage(), said, "told once");
  await vscode.workspace.getConfiguration("rattle").update("anttPath", process.env.RATTLE_ANTT, vscode.ConfigurationTarget.Global);
  await vscode.commands.executeCommand("rattle.restartAntt");
  await waitFor("antt lsp", () => a.anttRunning(), 30000);
  await waitFor("a diagnostic from antt", () => vscode.languages.getDiagnostics(ed.document.uri).length > 0, 60000);
  const d = vscode.languages.getDiagnostics(ed.document.uri);
  console.log("antt diagnostics: " + JSON.stringify(d.map((x) => [x.severity, x.range.start.line + 1, x.message])));
  assert.ok(d.some((x) => x.range.start.line === 16), "a diagnostic at the line of the ?");
}

// Windows: a new .antt file made in the editor has LF ends (the preset of the package), and antt takes it.
async function windowsNewAntt(): Promise<void> {
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await vscode.workspace.getConfiguration("rattle").update("anttPath", process.env.RATTLE_ANTT, vscode.ConfigurationTarget.Global);
  await vscode.commands.executeCommand("rattle.restartAntt");
  await waitFor("antt lsp", () => a.anttRunning(), 30000);
  const lib = fs.readFileSync(path.join(folder(), "src", "Lib.antt"), "utf8").replace(/\r\n/g, "\n");
  const uri = vscode.Uri.file(path.join(folder(), "src", "New.antt"));
  const edit = new vscode.WorkspaceEdit();
  edit.createFile(uri, { ignoreIfExists: true });
  edit.insert(uri, new vscode.Position(0, 0), lib);
  assert.equal(await vscode.workspace.applyEdit(edit), true);
  const doc = await vscode.workspace.openTextDocument(uri);
  console.log("eol of the new file: " + (doc.eol === vscode.EndOfLine.LF ? "LF" : "CRLF"));
  assert.equal(doc.eol, vscode.EndOfLine.LF);
  await doc.save();
  const bytes = fs.readFileSync(uri.fsPath);
  assert.equal(bytes.includes(13), false, "no carriage return on disk");
  await vscode.window.showTextDocument(doc);
  await waitFor("a diagnostic from antt", () => vscode.languages.getDiagnostics(uri).length > 0, 60000);
  const d = vscode.languages.getDiagnostics(uri);
  console.log("antt diagnostics: " + JSON.stringify(d.map((x) => [x.severity, x.range.start.line + 1, x.message.slice(0, 300)])));
  assert.equal(d.some((x) => /carriage return/.test(x.message)), false);
  // antt has read the file (a file with CR ends is refused before anything else): what it asks for is only the `mod New` line that makes it a module
  assert.ok(d.some((x) => /no `mod` line names this file/.test(x.message)), "antt took the file and asks for its mod line");
}

// ---------------------------------------------------------------------------------------------
// Format Document
// ---------------------------------------------------------------------------------------------

const formatDoc = () => vscode.commands.executeCommand("editor.action.formatDocument");

async function prepareFormat(): Promise<{ ed: vscode.TextEditor; a: Api }> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await a.refreshFormatter();
  return { ed, a };
}

// A stand-in cargo-rattle whose `fmt --stdin` takes trailing blanks off, and refuses text with BAD_SYNTAX
async function formatStandin(): Promise<void> {
  const { ed, a } = await prepareFormat();
  assert.equal(a.formatterOffered(), true, "the command is listed, so the formatter is offered");
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// blanks   \n"));
  await formatDoc();
  await waitFor("the text formatted", () => !/ +\n/.test(ed.document.getText()), 20000);
  // not on save by itself
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// again   \n"));
  await ed.document.save();
  await sleep(2500);
  assert.match(ed.document.getText(), /again +\n/, "saving does not format");
  // an error of the formatter: a message, and the text stays as it is
  await ed.edit((b) => b.insert(new vscode.Position(1, 0), "BAD_SYNTAX   \n"));
  const before = ed.document.getText();
  await formatDoc();
  await waitFor("the message", () => a.formatMessage() !== undefined, 20000);
  assert.match(a.formatMessage()!, /line 2: syntax error/);
  assert.equal(ed.document.getText(), before);
  await shot("format-message", true);
}

// The command is not in the package (preview 1, preview 2, the first round): no formatter, and no word about it
async function formatNone(): Promise<void> {
  const { ed, a } = await prepareFormat();
  assert.equal(a.formatterOffered(), false);
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// blanks   \n"));
  const before = ed.document.getText();
  await formatDoc();
  await sleep(2500);
  assert.equal(ed.document.getText(), before);
  assert.equal(a.formatMessage(), undefined);
}

// The real cargo-rattle fmt of the second round, with rattle_format beside the compiler
async function formatReal(): Promise<void> {
  const { ed, a } = await prepareFormat();
  assert.equal(a.formatterOffered(), true);
  const src0 = ed.document.getText();
  const messy = src0.includes("fn max(x: u8, y: u8)") ? src0.replace("fn max(x: u8, y: u8)", "fn  max( x:u8,y:u8 )") : src0.replace(/fn double\(([^)]*)\)/, "fn  double( $1 )  ");
  assert.notEqual(messy, ed.document.getText());
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(0), ed.document.positionAt(ed.document.getText().length)), messy));
  const want = await new Promise<string>((resolve, reject) => {
    const c = execFile(path.join(process.env.RATTLE_PKG!, process.platform === "win32" ? "cargo-rattle.exe" : "cargo-rattle"), ["fmt", "--stdin"], { cwd: folder(), maxBuffer: 1 << 24 }, (e, out) => (e ? reject(e) : resolve(out)));
    c.stdin!.end(messy);
  });
  assert.notEqual(want, messy, "the real formatter changes the messy text");
  await formatDoc();
  await waitFor("the text formatted", () => ed.document.getText() === want, 30000);
  console.log("formatted by the real cargo-rattle fmt, " + want.split("\n").length + " lines");
  // a second run changes nothing
  await formatDoc();
  await sleep(3000);
  assert.equal(ed.document.getText(), want);
  // CRLF stays CRLF
  await ed.edit((b) => b.setEndOfLine(vscode.EndOfLine.CRLF));
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "//   crlf   \n"));
  await formatDoc();
  await sleep(4000);
  const t = ed.document.getText();
  assert.equal(ed.document.eol, vscode.EndOfLine.CRLF);
  assert.equal(/(^|[^\r])\n/.test(t), false, "every line end is CRLF");
  // a text that does not parse: a message, and nothing changes
  await ed.edit((b) => b.insert(new vscode.Position(ed.document.lineCount - 1, 0), "fn (\n"));
  const before = ed.document.getText();
  await formatDoc();
  await waitFor("the message", () => a.formatMessage() !== undefined, 30000);
  console.log("message: " + a.formatMessage());
  assert.equal(ed.document.getText(), before);
  assert.match(a.formatMessage()!, /syntax error|expected|line \d+/i);
  await shot("format-real-message", true);
}

async function anttGoal(): Promise<void> {
  const ed = await open("src/Lib.antt");
  assert.equal(ed.document.languageId, "antt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await vscode.commands.executeCommand("rattle.restartAntt");
  await waitFor("antt lsp", () => a.anttRunning(), 30000);
  await waitFor("a diagnostic from antt", () => vscode.languages.getDiagnostics(ed.document.uri).length > 0, 60000);
  const d = vscode.languages.getDiagnostics(ed.document.uri);
  console.log("antt diagnostics: " + JSON.stringify(d.map((x) => [x.severity, x.range.start.line + 1, x.message])));
  assert.ok(d.some((x) => x.range.start.line === 16), "a diagnostic at the line of the ?");
  await vscode.window.showTextDocument(ed.document, { selection: new vscode.Range(16, 20, 16, 20) });
  await vscode.commands.executeCommand("workbench.actions.view.problems");
  await sleep(1500);
  await vscode.commands.executeCommand("editor.action.showHover");
  await sleep(2000);
  await shot("antt-goal");
}

// ---------------------------------------------------------------------------------------------
// The first minute
// ---------------------------------------------------------------------------------------------

async function emptyFolder(): Promise<void> {
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  assert.equal(vscode.window.activeTextEditor, undefined);
  await sleep(1500);
  assert.equal(a.runs(), 0);
  // the commands, with nothing open: no crash, no run
  await vscode.commands.executeCommand("rattle.prove");
  await vscode.commands.executeCommand("rattle.check");
  assert.equal(a.runs(), 0);
  await shot("first-empty-folder");
}

async function loose(): Promise<void> {
  const ed = await open("loose.rt");
  assert.equal(ed.document.languageId, "rattle");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edit\n"));
  await ed.document.save();
  await vscode.commands.executeCommand("rattle.prove");
  await sleep(1500);
  assert.equal(a.runs(), 0, "a file of no package starts nothing");
  assert.equal(a.statusText().includes("proved") && !a.statusText().includes("not proved"), false);
  await shot("first-loose-file");
}

async function noCompiler(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler("");
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edit\n"));
  await ed.document.save();
  await waitFor("the message", () => a.missingMessage() !== undefined, 10000);
  assert.match(a.missingMessage()!, /https:\/\/rattle-foundation\.github\.io\/install\//);
  assert.equal(a.runs(), 0);
  await sleep(1500);
  await shot("first-no-compiler", true);
}

async function noJson(): Promise<void> {
  // RATTLE_PKG is a stand-in whose `prove --help` has no --message-format: the text is read
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await a.prove(folder());
  assert.equal(a.state(folder())?.phase, "refused");
  const d = vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle");
  assert.equal(d.length, 2, JSON.stringify(d.map((x) => x.message)));
  assert.match(d[0].message, /^(Counterexample: args\.x = \d+, args\.y = \d+|(Broken by|Values at this goal): [^\n]*\bx = \d+)/);
  assert.equal(d[0].range.start.line, 6);
  await vscode.commands.executeCommand("workbench.actions.view.problems");
  await sleep(1500);
  await shot("first-no-json");
}

async function oldPackage(): Promise<void> {
  // a folder that is a package of preview 1: no cargo-rattle in it
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edit\n"));
  await ed.document.save();
  await waitFor("the message", () => a.missingMessage() !== undefined, 10000);
  assert.match(a.missingMessage()!, /has no cargo-rattle in it/);
  await sleep(1500);
  await shot("first-old-package", true);
}

async function slow(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  const f = folder();
  await setCompiler(process.env.RATTLE_PKG);
  const cfg = vscode.workspace.getConfiguration("rattle");
  await cfg.update("proveOnSave", false, vscode.ConfigurationTarget.Global);
  void vscode.commands.executeCommand("rattle.prove");
  await waitFor("proving", () => a.state(f)?.phase === "proving", 10000);
  await waitFor("the slow process", async () => (await count("sleep 70")) === 1, 10000);
  assert.equal(a.runs(), 1);
  assert.match(a.statusText(), /proving/);
  await shot("first-slow-1-proving");
  // a save while proving: the check that would follow does not touch the proof
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// one\n"));
  await ed.document.save();
  await sleep(1500);
  assert.equal(a.runs(), 1, "a save during a proof starts no second run");
  assert.equal(a.state(f)?.phase, "proving");
  // with prove on save, a second save replaces the proof: still one process, never two
  await cfg.update("proveOnSave", true, vscode.ConfigurationTarget.Global);
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// two\n"));
  await ed.document.save();
  await waitFor("the second run", () => a.runs() === 2, 10000);
  await sleep(1500);
  assert.equal(await count("sleep 70"), 1, "exactly one proof process after the second save");
  assert.equal(a.state(f)?.phase, "proving");
  // stop it, from the status item's command
  await vscode.commands.executeCommand("rattle.cancel");
  await waitFor("stopped", () => a.state(f)?.phase === "unproved", 10000);
  await sleep(1000);
  assert.equal(await count("sleep 70"), 0, "nothing of the proof is left running");
  assert.match(a.statusText(), /not proved/);
  await shot("first-slow-2-stopped");
}

async function dirty(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  await a.prove(f);
  assert.equal(a.state(f)?.phase, "proved");
  // an unsaved change that breaks the contract: the proof command saves it, and says what is true of it
  const text = ed.document.getText();
  const at = text.indexOf("if x < y { y } else { x }");
  assert.ok(at >= 0);
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(at), ed.document.positionAt(at + 25)), "if x < y { x } else { y }"));
  assert.equal(ed.document.isDirty, true);
  assert.match(a.statusText(), /not proved/, "the edit made the proof stale");
  await vscode.commands.executeCommand("rattle.prove");
  await waitFor("the result", () => a.state(f)?.phase === "refused", 60000);
  assert.equal(ed.document.isDirty, false, "the proof command saved the file first");
  assert.ok(fs.readFileSync(path.join(f, "src", "main.rt"), "utf8").includes("if x < y { x } else { y }"));
  await sleep(1500);
  await shot("first-dirty");
}


// ---------------------------------------------------------------------------------------------
// A day of work: what a person does, and what the person sees. Each step prints one line `WALK|case|step|json`.
// ---------------------------------------------------------------------------------------------

function rec(c: string, step: string, o: unknown): void {
  console.log(`WALK|${c}|${step}|${JSON.stringify(o)}`);
}

function allDiags(): string[] {
  const out: string[] = [];
  for (const [uri, ds] of vscode.languages.getDiagnostics()) {
    for (const d of ds) {
      if (d.source === "rattle") {
        const rel = path.relative(folder(), uri.fsPath).replace(/\\/g, "/");
        out.push(`${rel}:${d.range.start.line + 1}:${d.range.start.character + 1} ${d.severity === 0 ? "error" : "warning"} ${d.message}`);
      }
    }
  }
  return out;
}

async function saveAndSettle(ed: vscode.TextEditor, a: Api, f: string): Promise<{ started: boolean; ms: number }> {
  const before = a.runs();
  const t0 = Date.now();
  await ed.document.save();
  await waitFor("a run", () => a.runs() > before, 6000).catch(() => undefined);
  const started = a.runs() > before;
  if (started) {
    await waitFor("the end of the run", () => !["checking", "proving"].includes(a.state(f)?.phase ?? ""), 90000).catch(() => undefined);
  }
  await sleep(700);
  return { started, ms: Date.now() - t0 };
}

async function command(c: string, name: string): Promise<string> {
  try {
    await vscode.commands.executeCommand(name);
    return "ok";
  } catch (e) {
    return `error: ${String(e).slice(0, 100)}`;
  }
}

async function replaceIn(ed: vscode.TextEditor, from: string, to: string): Promise<boolean> {
  const at = ed.document.getText().indexOf(from);
  if (at < 0) {
    return false;
  }
  await ed.edit((b) => b.replace(new vscode.Range(ed.document.positionAt(at), ed.document.positionAt(at + from.length)), to));
  return true;
}

async function walkCase(c: string): Promise<void> {
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG === "" ? undefined : process.env.RATTLE_PKG);
  const f = folder();
  const snap = async (step: string, extra: Record<string, unknown> = {}) => {
    rec(c, step, { status: a.statusText(), state: a.state(f)?.phase, note: a.state(f)?.note, diags: allDiags(), messages: a.messages(), tasks: (a as unknown as { runTaskCount?: () => number }).runTaskCount?.(), ...extra });
    await shot(`walk-${c}-${step}`, true);
  };
  const pkgFile = c === "single" ? "loose.rt" : "src/main.rt";
  const ed = await open(pkgFile);
  await sleep(1500);
  await snap("opened");
  if (c === "new" || c === "nocompiler" || c === "single") {
    await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edit\n"));
    const r = await saveAndSettle(ed, a, f);
    await snap("saved-unchanged", r);
  }
  if (c === "type") {
    await replaceIn(ed, "    x + x\n}", "    let n: u8 = true;\n    x + x\n}");
    await snap("saved-type-error", await saveAndSettle(ed, a, f));
  }
  if (c === "borrow") {
    await replaceIn(ed, "    x + x\n}", "    let v = vec![1u8];\n    let w = v;\n    let z = v;\n    x + x\n}");
    await snap("saved-borrow-error", await saveAndSettle(ed, a, f));
  }
  if (c === "contract") {
    await replaceIn(ed, "result ≡ x + x }", "result ≡ x + x + 1 }");
    await snap("saved-wrong-contract", await saveAndSettle(ed, a, f));
    rec(c, "prove-command", { r: await command(c, "rattle.prove") });
    await waitFor("end", () => !["checking", "proving"].includes(a.state(f)?.phase ?? ""), 90000).catch(() => undefined);
    await sleep(800);
    await snap("proved-wrong-contract");
    rec(c, "diag-full", { d: vscode.languages.getDiagnostics(ed.document.uri).filter((d) => d.source === "rattle").map((d) => d.message) });
  }
  if (c === "goal") {
    await replaceIn(ed, "    requires { x < 128 }\n", "");
    await snap("saved-no-requires", await saveAndSettle(ed, a, f));
    rec(c, "prove-command", { r: await command(c, "rattle.prove") });
    await waitFor("end", () => !["checking", "proving"].includes(a.state(f)?.phase ?? ""), 90000).catch(() => undefined);
    await sleep(800);
    await snap("proved-open-goal");
    const d = vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle");
    rec(c, "diag-full", { d: d.map((x) => x.message), related: d.map((x) => (x.relatedInformation ?? []).map((r) => r.message)) });
    await vscode.window.showTextDocument(ed.document, { selection: new vscode.Range(7, 4, 7, 4) });
    await vscode.commands.executeCommand("workbench.actions.view.problems");
    await sleep(500);
    await vscode.commands.executeCommand("editor.action.showHover");
    await sleep(1500);
    await shot("walk-goal-hover", true);
  }
  if (c === "single" || c === "nocompiler" || c === "new") {
    rec(c, "check-command", { r: await command(c, "rattle.check") });
    await sleep(1500);
    await snap("after-check-command");
    rec(c, "prove-command", { r: await command(c, "rattle.prove") });
    await waitFor("end", () => !["checking", "proving"].includes(a.state(f)?.phase ?? ""), 90000).catch(() => undefined);
    await sleep(1200);
    await snap("after-prove-command");
    rec(c, "prove-again", { r: await command(c, "rattle.prove") });
    await sleep(1500);
    await snap("after-prove-command-2");
  }
  // Run
  if (c === "new") {
    let exit: number | undefined;
    const sub = vscode.tasks.onDidEndTaskProcess((e) => {
      if (e.execution.task.source === "Rattle") {
        exit = e.exitCode;
      }
    });
    rec(c, "run-command", { r: await command(c, "rattle.run") });
    await waitFor("the program to end", () => exit !== undefined, 60000).catch(() => undefined);
    sub.dispose();
    await sleep(1000);
    await snap("after-run-command", { exit });
    assert.equal(exit, 0, "Run: the program of the package ran and ended with status 0");
    assert.equal(a.runTaskCount(), 1);
    if (process.platform !== "win32") {
      assert.equal(a.state(f)?.phase, "proved");
    }
  }
  // What the person must be able to see, by case
  const msgs = a.messages();
  const diags = vscode.languages.getDiagnostics(ed.document.uri).filter((x) => x.source === "rattle");
  if (c === "new") {
    assert.match(a.statusText(), process.platform === "win32" ? /proofs need Linux/ : /proved/, a.statusText());
  }
  if (c === "type") {
    assert.equal(diags.length, 1);
    assert.deepEqual([diags[0].range.start.line + 1, diags[0].range.start.character + 1], [8, 17]);
    assert.match(diags[0].message, /expected `u8`, found `bool`/);
    assert.match(a.statusText(), /refused \(1\)/, "one error is counted once");
  }
  if (c === "borrow") {
    assert.equal(diags.length, 1);
    assert.equal(diags[0].range.start.line + 1, 10);
    assert.match(diags[0].message, /moved/);
  }
  if ((c === "contract" || c === "goal") && process.platform !== "win32") {
    assert.equal(diags.length, 1);
    assert.match(diags[0].message, /^(Counterexample: args\.x = \d+|(Broken by|Values at this goal): [^\n]*\bx = \d+[^\n]*)\nRefused goal/);
    assert.match(diags[0].message, /\nKnown facts:\n {2}this-call: ThisCall\n {2}args: /);
  }
  if (c === "single") {
    assert.match(a.statusText(), /no package/);
    assert.equal(msgs.length, 3, "each of the three commands says why it did nothing: " + JSON.stringify(msgs));
    assert.ok(msgs.every((m) => /^loose\.rt is not in a Rattle package/.test(m)));
  }
  if (c === "nocompiler") {
    assert.match(a.statusText(), /not installed/);
    assert.equal(msgs.length, 4, "the save said it once, and each of the three commands said it again: " + JSON.stringify(msgs));
    assert.equal(a.runs(), 0);
  }
}

async function walkTrust(): Promise<void> {
  const a = await api();
  const cfg = vscode.workspace.getConfiguration("rattle");
  const ins = cfg.inspect<string>("compilerPath");
  rec("trust", "setting", { trusted: vscode.workspace.isTrusted, workspaceValue: ins?.workspaceValue, workspaceFolderValue: ins?.workspaceFolderValue, effective: cfg.get("compilerPath") });
  const ed = await open("src/main.rt");
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edit\n"));
  await ed.document.save();
  await sleep(4000);
  await vscode.commands.executeCommand("rattle.prove").then(undefined, () => undefined);
  await sleep(3000);
  rec("trust", "after", { runs: a.runs(), messages: a.messages(), marker: fs.existsSync("/tmp/shim-ran") ? fs.readFileSync("/tmp/shim-ran", "utf8") : "" });
}

async function walkClose(): Promise<void> {
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  void vscode.commands.executeCommand("rattle.prove");
  await waitFor("proving", () => a.state(folder())?.phase === "proving", 15000);
  await waitFor("the slow process", async () => (await count("sleep 70")) === 1, 10000);
  rec("close", "before-close", { slow: await count("sleep 70") });
  void vscode.commands.executeCommand("workbench.action.closeWindow");
  await sleep(20000);
}

async function walkHostile(): Promise<void> {
  // RATTLE_PKG holds e2e/shims/hostile/cargo-rattle, and src/zero.rt is a link to /dev/zero
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  await a.prove(folder());
  const s = a.state(folder());
  rec("hostile", "after-prove", { phase: s?.phase, note: s?.note, status: a.statusText() });
  assert.equal(s?.phase, "refused", "a forged verdict line must not make the run proved");
  assert.match(s?.note ?? "", /more than one verdict/);
  assert.doesNotMatch(a.statusText(), /Rattle: proved/);
  const inside = folder().toLowerCase();
  const marked = vscode.languages.getDiagnostics().filter(([, ds]) => ds.some((d) => d.source === "rattle"));
  for (const [uri] of marked) {
    assert.ok(uri.fsPath.toLowerCase().startsWith(inside), `a diagnostic outside the folder: ${uri.fsPath}`);
  }
  const manifest = vscode.languages.getDiagnostics(vscode.Uri.file(path.join(folder(), "Rattle.json"))).map((d) => d.message);
  rec("hostile", "manifest", { manifest });
  assert.ok(manifest.some((m) => m.startsWith("In /etc/hostname:3: ")), JSON.stringify(manifest));
  assert.ok(manifest.some((m) => /passwd:1: up$/.test(m)), JSON.stringify(manifest));
  // `check` whose last line says failed, in a sentence with control characters, a link and a reordering mark
  await a.check(folder());
  const said = a.messages().filter((m) => m.startsWith("Rattle: "));
  rec("hostile", "said", { said });
  assert.ok(said.length >= 1);
  for (const m of said) {
    assert.doesNotMatch(m, /\]\(/, "no link form in a notification");
    assert.doesNotMatch(m, /[\u0000-\u0008\u000b-\u001f\u202a-\u202e]/);
  }
  assert.ok(said.some((m) => m.includes("[click here] (https://example.org/x)")));
}

function ps(): Promise<string> {
  return new Promise((resolve) => {
    execFile("ps", ["-eo", "pid,pgid,args"], { maxBuffer: 1 << 22 }, (_e, out) => {
      // what the compiler and the prover are; not this test's own lines
      resolve(String(out).split("\n").filter((l) => /(cargo-rattle|\/rattle |\/antt |rattle_format)/.test(l) && !/ps -eo|vscode-rattle|code --|\/code/.test(l)).join("\n"));
    });
  });
}

async function walkCloseReal(): Promise<void> {
  // the real compiler: close the window in the middle of a proof, then list what is still running
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  void vscode.commands.executeCommand("rattle.prove");
  await waitFor("proving", () => a.state(folder())?.phase === "proving", 15000);
  await sleep(9000);
  rec("close-real", "during", { running: await ps() });
  void vscode.commands.executeCommand("workbench.action.closeWindow");
  await sleep(20000);
}

async function walkLeft(): Promise<void> {
  rec("close-real", "after", { running: await ps() });
}

async function walkOffline(): Promise<void> {
  // Rattle.json names a package by an https address that nobody can reach: a save must not try to download it
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const ed = await open("src/main.rt");
  await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edit\n"));
  await ed.document.save();
  await waitFor("the sentence", () => a.messages().some((m) => /A save never downloads/.test(m)), 30000);
  const said = a.messages().filter((m) => /never downloads/.test(m));
  rec("offline", "save", { said, status: a.statusText() });
  assert.ok(said.every((m) => /--offline allows no download of https:\/\/example\.invalid\//.test(m)), JSON.stringify(said));
  // the command that you ask for is allowed to download: here it tries, and the network is not there
  await a.check(folder());
}

// ---------------------------------------------------------------------------------------------
// The state above each function, the two quick fixes, definition and hover: max without proofs/
// ---------------------------------------------------------------------------------------------

async function lenses(doc: vscode.TextDocument): Promise<string[]> {
  const found = (await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider", doc.uri, 100)) ?? [];
  return found.map((l) => `${l.range.start.line + 1} ${l.command?.title ?? "?"}`);
}

async function lensesSay(doc: vscode.TextDocument, want: string[], what: string): Promise<void> {
  let seen: string[] = [];
  try {
    await waitFor(what, async () => {
      seen = await lenses(doc);
      return want.every((w) => seen.includes(w));
    }, 30000);
  } catch (e) {
    throw new Error(`${String(e)}: ${JSON.stringify(seen)}`);
  }
}

async function actionAt(uri: vscode.Uri, title: string): Promise<vscode.Command> {
  for (const d of vscode.languages.getDiagnostics(uri).filter((x) => x.source === "rattle")) {
    const found = (await vscode.commands.executeCommand<vscode.CodeAction[]>("vscode.executeCodeActionProvider", uri, d.range)) ?? [];
    const a = found.find((x) => x.title === title);
    if (a?.command) {
      return a.command;
    }
  }
  throw new Error(`no quick fix "${title}"`);
}

async function functions(): Promise<void> {
  const ed = await open("src/main.rt");
  const doc = ed.document;
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  await a.refreshFunctions(f);
  await lensesSay(doc, ["3 Prove", "3 $(circle-outline) Not proved", "11 $(circle-slash) No contract"], "the states before a proof");
  await a.prove(f);
  await lensesSay(doc, ["3 $(error) 2 open goals", "11 $(circle-slash) No contract"], "the open goals");
  await vscode.commands.executeCommand("workbench.actions.view.problems");
  await sleep(1500);
  await shot("state-open");

  // the answer of the first goal, as the compiler prints it, into a proofs/Lib.antt that is not there yet
  const lib = path.join(f, "proofs", "Lib.antt");
  assert.equal(fs.existsSync(lib), false);
  let c = await actionAt(doc.uri, "Add the answer to proofs/Lib.antt");
  await vscode.commands.executeCommand(c.command, ...(c.arguments ?? []));
  await vscode.workspace.saveAll(false);
  assert.match(fs.readFileSync(lib, "utf8"), /^from RattleGenerated\.Prelude use ThisTarget\nmod proofs /);
  await open("src/main.rt");
  await a.prove(f);
  // the compiler still lists both goals until each has its answer: the second goes into the same file, `from` lines at the top
  c = await actionAt(doc.uri, "Add the answer to proofs/Lib.antt");
  await vscode.commands.executeCommand(c.command, ...(c.arguments ?? []));
  await vscode.workspace.saveAll(false);
  assert.equal(fs.readFileSync(lib, "utf8").match(/^pub max-returns-clause/gm)?.length, 2, fs.readFileSync(lib, "utf8"));
  await open("src/main.rt");
  await a.prove(f);
  console.log("lib after two answers: " + a.state(f)?.phase + "\n" + fs.readFileSync(lib, "utf8"));
  assert.equal(a.state(f)?.phase, "proved", "two answers");
  // and the other quick fix, on a fresh package without proofs: the default tactic alone
  fs.rmSync(path.join(f, "proofs"), { recursive: true });
  await sleep(1000);
  await a.prove(f);
  c = await actionAt(doc.uri, "Turn on the default tactic in proofs/Lib.antt");
  await vscode.commands.executeCommand(c.command, ...(c.arguments ?? []));
  await vscode.workspace.saveAll(false);
  await open("src/main.rt");
  await a.prove(f);
  assert.equal(a.state(f)?.phase, "proved", fs.readFileSync(lib, "utf8"));
  await lensesSay(doc, ["3 $(pass) Proved", "11 $(circle-slash) No contract"], "proved");
  await vscode.commands.executeCommand("workbench.action.closeOtherEditors");
  await vscode.commands.executeCommand("workbench.action.closePanel");
  await vscode.commands.executeCommand("workbench.action.editorLayoutSingle");
  await open("src/main.rt");
  await sleep(1500);
  await shot("state-proved");
  assert.equal(a.anttRunning(), true);
  assert.deepEqual(vscode.languages.getDiagnostics(vscode.Uri.file(lib)).map((d) => d.message), [], "no red error on the file that the quick fix wrote");

  // go to definition and hover, from the call on line 12
  const call = new vscode.Position(11, doc.lineAt(11).text.indexOf("max(3") + 1);
  const where = await vscode.commands.executeCommand<vscode.Location[]>("vscode.executeDefinitionProvider", doc.uri, call);
  assert.deepEqual(where.map((w) => [path.basename(w.uri.fsPath), w.range.start.line + 1]), [["main.rt", 3]]);
  const hover = await vscode.commands.executeCommand<vscode.Hover[]>("vscode.executeHoverProvider", doc.uri, call);
  const said = hover.flatMap((h) => h.contents.map((x) => (x as vscode.MarkdownString).value)).join("\n");
  assert.match(said, /max_proved::max/);
  assert.match(said, /Proved/);
  assert.match(said, /ensures/);

  // one character more, not saved: no function of the package is shown as proved
  await vscode.window.activeTextEditor!.edit((b) => b.insert(new vscode.Position(0, 0), "// changed\n"));
  await lensesSay(doc, ["4 $(history) Changed since the last proof"], "stale after an edit");
  assert.equal((await lenses(doc)).some((l) => l.includes("$(pass)")), false);
  await sleep(1500);
  await shot("state-changed");
  await vscode.commands.executeCommand("workbench.action.files.revert");
}

/** A file is saved while the proof runs (the shim waits 15 s first): the verdict is not for the text on the screen */
async function moved(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  const proving = a.prove(f);
  await sleep(5000);
  fs.appendFileSync(path.join(f, "src", "main.rt"), "\n// written while the proof ran\n");
  await proving;
  assert.equal(a.state(f)?.phase, "unproved", JSON.stringify(a.state(f)));
  assert.match(a.state(f)?.note ?? "", /changed while the proof ran/);
  await sleep(1000);
  assert.equal((await lenses(ed.document)).some((l) => l.includes("$(pass)")), false);
}

// Windows: Prove says how to prove and starts nothing; "Reopen in WSL" is offered only where the command of the WSL extension
// is there, and calls it. The notification cannot be clicked from a test, so the call that shows it is watched.
async function windowsProve(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  await a.refreshFunctions(f);
  await lensesSay(ed.document, ["4 Prove (needs Linux)", "4 $(circle-outline) Not proved"], "the lens on Windows");
  const asked: { message: string; items: string[] }[] = [];
  let pick: string | undefined;
  const real = vscode.window.showInformationMessage;
  (vscode.window as { showInformationMessage: unknown }).showInformationMessage = (message: string, ...items: string[]) => {
    asked.push({ message, items });
    return Promise.resolve(pick);
  };
  const calls: unknown[][] = [];
  try {
    const before = a.runs();
    if (process.env.RATTLE_E2E_ALSO) {
      // with the real WSL extension loaded and not yet used: the button is offered. It is not picked: there is no WSL here.
      assert.ok(vscode.extensions.getExtension("ms-vscode-remote.remote-wsl"), "the WSL extension is loaded");
      await vscode.commands.executeCommand("rattle.prove");
      console.log("windows prove with the WSL extension: " + JSON.stringify(asked));
      assert.deepEqual(asked[0].items, ["Reopen in WSL", "Open the install page"]);
      assert.equal(a.runs(), before);
      return;
    }
    const had = (await vscode.commands.getCommands(true)).includes("remote-wsl.reopenInWSL");
    assert.equal(had, false, "no WSL extension in this window");
    await vscode.commands.executeCommand("rattle.prove");
    console.log("windows prove: " + JSON.stringify(asked));
    assert.equal(asked.length, 1, "the message came");
    assert.match(asked[0].message, /^Rattle proves on Linux only, so nothing was started\./);
    assert.equal(/WSL is installed/.test(asked[0].message), fs.existsSync(path.join(process.env.ProgramFiles!, "WSL", "wsl.exe")));
    assert.deepEqual(asked[0].items, ["Open the install page"]);
    assert.equal(a.runs(), before, "nothing was started");
    // a stand-in for the command of the WSL extension, which records what it is called with
    const stand = vscode.commands.registerCommand("remote-wsl.reopenInWSL", (...args: unknown[]) => void calls.push(args));
    pick = "Reopen in WSL";
    await vscode.commands.executeCommand("rattle.prove");
    await waitFor("the call", () => calls.length > 0, 5000);
    stand.dispose();
    assert.deepEqual(asked[1].items, ["Reopen in WSL", "Open the install page"]);
    assert.deepEqual(calls, [[]], "called once, with no argument: the open folder");
    assert.equal(a.runs(), before);
  } finally {
    (vscode.window as { showInformationMessage: unknown }).showInformationMessage = real;
  }
  await vscode.commands.executeCommand("rattle.prove");
  await sleep(1500);
  await shot("windows-prove", true);
}

/**
 * A file event can arrive late, or for a write that changed nothing (a slow machine, a save of the same text): "proved" stays
 * then, and ends with the first real change.
 */
async function touched(): Promise<void> {
  const ed = await open("src/main.rt");
  const a = await api();
  await setCompiler(process.env.RATTLE_PKG);
  const f = folder();
  await a.prove(f);
  assert.equal(a.state(f)?.phase, "proved");
  const file = path.join(f, "src", "main.rt");
  fs.writeFileSync(file, fs.readFileSync(file));
  await sleep(5000);
  assert.equal(a.state(f)?.phase, "proved", "the same bytes written again: " + JSON.stringify(a.state(f)));
  await lensesSay(ed.document, ["3 $(pass) Proved"], "still proved");
  fs.appendFileSync(file, "// more\n");
  await waitFor("a real change ends it", () => a.state(f)?.phase === "unproved", 30000);
}

/** rattle-lsp, played by e2e/shims/lsp: off until it is asked for, one process at a time, and only its own answers show */
async function rattleLsp(): Promise<void> {
  const shims = path.resolve(__dirname, "..", "..", "..", "e2e", "shims", "lsp");
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rattle-lsp-")), "log");
  process.env.RATTLE_LSP_LOG = log;
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  const did = (what: string) => lines().filter((l) => l.endsWith(` ${what}`)).map((l) => Number(l.split(" ")[0]));
  const alive = () => did("start").filter((pid) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  });
  const set = (k: string, v: unknown) => vscode.workspace.getConfiguration("rattle").update(k, v, vscode.ConfigurationTarget.Global);

  const doc = (await open("src/main.rt")).document;
  const a = await api();
  await setCompiler(path.join(shims, "cargo-rattle"));
  await set("lsp.path", path.join(shims, "rattle-lsp"));
  await sleep(2000);
  assert.equal(a.rtLspRunning(), false, "off by default");
  assert.deepEqual(lines(), [], "nothing was started");

  await set("lsp.enable", true);
  await waitFor("the server has the file", () => a.rtLspRunning() && did("textDocument/didOpen").length > 0, 30000);
  await sleep(1000);
  assert.deepEqual(vscode.languages.getDiagnostics(doc.uri).map((d) => d.message), [], "its diagnostics do not show");
  const options = { tabSize: 4, insertSpaces: true };
  const whole = new vscode.Range(0, 0, doc.lineCount, 0);
  await waitFor("our formatter", () => a.formatterOffered(), 15000);
  const text = doc.getText();
  let asked = 0;
  await waitFor("Format Document is still cargo-rattle fmt", () => {
    if (Date.now() - asked > 3000) { // again on a busy machine; not awaited: with two formatters it would wait for a choice
      asked = Date.now();
      void vscode.commands.executeCommand("editor.action.formatDocument");
    }
    return doc.getText() === `// from cargo-rattle fmt\n${text}`;
  }, 15000);
  // not the command `undo`: it goes to whatever has the focus
  assert.equal(await vscode.window.activeTextEditor!.edit((b) => b.delete(new vscode.Range(0, 0, 1, 0))), true);
  assert.equal(doc.getText(), text);
  assert.deepEqual((await vscode.commands.executeCommand("vscode.executeFormatRangeProvider", doc.uri, whole, options)) ?? [], [], "it does not format a selection");
  assert.deepEqual((await vscode.commands.executeCommand("vscode.executeFormatOnTypeProvider", doc.uri, new vscode.Position(7, 1), "}", options)) ?? [], [], "it does not format while typing");

  await a.refreshFunctions(folder());
  const goes = async (line: number, text: string) => {
    const at = new vscode.Position(line - 1, doc.lineAt(line - 1).text.indexOf(text));
    const where = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>("vscode.executeDefinitionProvider", doc.uri, at);
    return where.map((w) => ("targetRange" in w ? w.targetRange : w.range).start.line + 1);
  };
  assert.deepEqual(await goes(12, "max(3, 7))"), [3], "a function of the package: one answer, from cargo-rattle status");
  assert.deepEqual(await goes(7, "x < y"), [6], "any other name: the server's answer");
  assert.deepEqual(await goes(11, "main"), [6], "a function whose file is outside the folder: the server's answer");

  // two restarts at once must not leave two servers
  const before = alive();
  assert.equal(before.length, 1, JSON.stringify(lines()));
  await Promise.all([vscode.commands.executeCommand("rattle.restartRattleLsp"), vscode.commands.executeCommand("rattle.restartRattleLsp")]);
  await waitFor("one server after the restarts", () => alive().length === 1 && a.rtLspRunning(), 15000);
  assert.notDeepEqual(alive(), before, "a new process");

  await set("lsp.enable", false);
  await waitFor("no server when the setting is off", () => alive().length === 0 && !a.rtLspRunning(), 15000);
  assert.deepEqual(did("exit"), did("start"), "each server was asked to end");

  // a server that does not get through its start is ended too
  const again = async (mode: string) => {
    const n = did("initialize").length;
    process.env.RATTLE_LSP_MODE = mode;
    await set("lsp.enable", true);
    await waitFor(`a server (${mode || "usual"})`, () => did("initialize").length > n, 15000);
  };
  const none = (what: string) => waitFor(what, () => alive().length === 0 && !a.rtLspRunning(), 10000);
  const told = a.messages().length;
  await again("silent");
  await set("lsp.enable", false);
  await none("no server that never answered");
  await sleep(500);
  assert.deepEqual(a.messages().slice(told), [], "ending a start is not an error");
  await again("refuse");
  await none("no server that refused");
  await sleep(500);
  assert.deepEqual(a.messages().slice(told), ["Rattle: rattle-lsp could not start: the stand-in refuses. See the Rattle output."], "said once");
  await set("lsp.enable", false);

  // the library starts a crashed server again: that process counts too
  await again("");
  await waitFor("the server has the file again", () => did("textDocument/didOpen").includes(alive()[0]), 15000);
  process.env.RATTLE_LSP_MODE = "silent";
  const crashed = alive()[0];
  process.kill(crashed, "SIGKILL");
  await waitFor("started again after the crash", () => alive().length === 1 && alive()[0] !== crashed, 15000);
  await set("lsp.enable", false);
  await none("no server after a crash");
  await again("");
  await waitFor("the server has the file once more", () => did("textDocument/didOpen").includes(alive()[0]), 15000);
  process.env.RATTLE_LSP_MODE = "refuse";
  process.kill(alive()[0], "SIGKILL");
  await none("no server that refused after a crash");
  await set("lsp.enable", false);
}

const suites: Record<string, () => Promise<void>> = {
  "rattle-lsp": rattleLsp,
  touched,
  "win-prove": windowsProve,
  functions,
  moved,
  "walk-offline": walkOffline,
  "walk-close-real": walkCloseReal,
  "walk-left": walkLeft,
  "walk-hostile": walkHostile,
  "walk-new": () => walkCase("new"),
  "walk-type": () => walkCase("type"),
  "walk-borrow": () => walkCase("borrow"),
  "walk-contract": () => walkCase("contract"),
  "walk-goal": () => walkCase("goal"),
  "walk-single": () => walkCase("single"),
  "walk-nocompiler": () => walkCase("nocompiler"),
  "walk-trust": walkTrust,
  "walk-close": walkClose,

  refused: () => pictures("refused"),
  proved: () => pictures("proved"),
  "antt-goal": anttGoal,
  "format-standin": formatStandin,
  "format-none": formatNone,
  "format-real": formatReal,
  win: windows,
  "win-antt": windowsAntt,
  "win-lf": windowsNewAntt,
  "check-error": checkError,
  empty: emptyFolder,
  loose,
  "no-compiler": noCompiler,
  "no-json": noJson,
  "old-package": oldPackage,
  slow,
  dirty,
};

export async function run(): Promise<void> {
  const name = process.env.RATTLE_E2E_SUITE ?? "";
  const s = suites[name];
  if (!s) {
    throw new Error(`unknown suite ${name}`);
  }
  await s();
  console.log(`e2e ${name} (${theme}): ok`);
}
