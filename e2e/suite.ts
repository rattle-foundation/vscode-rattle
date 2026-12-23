// Runs inside VS Code. Each suite does what a person would do, and checks what the person would see.
import * as vscode from "vscode";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { execFile } from "node:child_process";

interface Api {
  state(folder: string): { phase: string; goals: number; errors: number; note?: string } | undefined;
  prove(folder: string): Promise<void>;
  check(folder: string): Promise<void>;
  statusText(): string;
  anttRunning(): boolean;
  anttMissingMessage(): string | undefined;
  formatterOffered(): boolean;
  formatMessage(): string | undefined;
  refreshFormatter(): Promise<void>;
  missingMessage(): string | undefined;
  runs(): number;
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
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(folder(), rel)));
  return vscode.window.showTextDocument(doc);
}

async function api(): Promise<Api> {
  return vscode.extensions.getExtension<Api>("rattle-foundation.rattle")!.activate();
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
    assert.match(diags[0].message, /^Counterexample: args\.x = \d+, args\.y = \d+/);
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
  assert.match(d[0].message, /^Counterexample: args\.x = \d+, args\.y = \d+/);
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

const suites: Record<string, () => Promise<void>> = {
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
