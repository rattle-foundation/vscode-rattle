// Runs inside VS Code. Each suite opens a file of the workspace, runs the command, and checks what the user would see.
import * as vscode from "vscode";
import * as assert from "node:assert/strict";
import * as path from "node:path";
import { execFile } from "node:child_process";

interface Api {
  state(folder: string): { phase: string; goals: number; errors: number } | undefined;
  prove(folder: string): Promise<void>;
  check(folder: string): Promise<void>;
  statusText(): string;
  anttRunning(): boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function shot(name: string): Promise<void> {
  const dir = process.env.SHOTS;
  if (!dir) {
    return Promise.resolve();
  }
  // `import` of ImageMagick, in the container, on the virtual display of xvfb. No shell.
  return new Promise((resolve) => {
    execFile("import", ["-window", "root", path.join(dir, `${name}.png`)], () => resolve());
  });
}

async function waitFor(what: string, f: () => boolean, ms = 60000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(200);
  }
}

async function packageSuite(expect: "refused" | "proved"): Promise<void> {
  const folder = vscode.workspace.workspaceFolders![0].uri.fsPath;
  const file = vscode.Uri.file(path.join(folder, "src", "main.rt"));
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc);
  assert.equal(doc.languageId, "rattle");
  const ext = vscode.extensions.getExtension<Api>("rattle-foundation.rattle")!;
  const api = await ext.activate();
  await vscode.workspace.getConfiguration("rattle").update("compilerPath", process.env.RATTLE_PKG, vscode.ConfigurationTarget.Global);

  await api.check(folder);
  assert.equal(api.state(folder)?.phase, "unproved", "after check: types fine, nothing proved");
  assert.match(api.statusText(), /not proved/);

  const run = api.prove(folder);
  await waitFor("proving", () => api.state(folder)?.phase === "proving", 5000);
  assert.match(api.statusText(), /proving/);
  await shot(`${expect}-1-proving`);
  await run;

  const diags = vscode.languages.getDiagnostics(file).filter((d) => d.source === "rattle");
  if (expect === "refused") {
    assert.equal(api.state(folder)?.phase, "refused");
    assert.match(api.statusText(), /refused/);
    assert.equal(diags.length, 1, JSON.stringify(diags.map((d) => d.message)));
    assert.match(diags[0].message, /^Counterexample: args\.x = 0\n/);
    assert.match(diags[0].message, /Refused goal `returns` of `double`/);
    assert.equal(diags[0].range.start.line, 7, "line 8, as the compiler counts it");
    await vscode.window.showTextDocument(doc, { selection: diags[0].range });
    await vscode.commands.executeCommand("workbench.actions.view.problems");
    await vscode.commands.executeCommand("editor.action.showHover");
  } else {
    assert.equal(api.state(folder)?.phase, "proved");
    assert.match(api.statusText(), /proved/);
    assert.equal(diags.length, 0);
  }
  await sleep(1500);
  await shot(`${expect}-2-result`);

  if (expect === "proved") {
    // an edit makes the proof stale: the item must not go on saying "proved"
    const ed = vscode.window.activeTextEditor!;
    await ed.edit((b) => b.insert(new vscode.Position(0, 0), "// edited\n"));
    await waitFor("not proved after an edit", () => api.state(folder)?.phase === "unproved", 5000);
    assert.match(api.statusText(), /not proved/);
    await shot("proved-3-edited");
  }
}

async function anttSuite(): Promise<void> {
  const folder = vscode.workspace.workspaceFolders![0].uri.fsPath;
  const file = vscode.Uri.file(path.join(folder, "src", "Lib.antt"));
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc);
  assert.equal(doc.languageId, "antt");
  await vscode.workspace.getConfiguration("rattle").update("compilerPath", process.env.RATTLE_PKG, vscode.ConfigurationTarget.Global);
  const ext = vscode.extensions.getExtension<Api>("rattle-foundation.rattle")!;
  const api = await ext.activate();
  await vscode.commands.executeCommand("rattle.restartAntt");
  await waitFor("antt lsp", () => api.anttRunning(), 30000);
  await waitFor("a diagnostic from antt", () => vscode.languages.getDiagnostics(file).length > 0, 60000);
  const d = vscode.languages.getDiagnostics(file);
  assert.ok(d.some((x) => x.severity === vscode.DiagnosticSeverity.Error), JSON.stringify(d.map((x) => x.message)));
  await vscode.window.showTextDocument(doc, { selection: d[0].range });
  await vscode.commands.executeCommand("workbench.actions.view.problems");
  await sleep(1500);
  await shot("antt-1-lsp");
}

export async function run(): Promise<void> {
  const suite = process.env.RATTLE_E2E_SUITE;
  if (suite === "refused" || suite === "proved") {
    await packageSuite(suite);
  } else if (suite === "antt") {
    await anttSuite();
  } else {
    throw new Error(`unknown suite ${String(suite)}`);
  }
  console.log(`e2e ${suite}: ok`);
}
