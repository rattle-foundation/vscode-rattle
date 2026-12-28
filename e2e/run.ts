// Starts a VS Code (downloaded by @vscode/test-electron), loads this extension from the folder, opens a workspace and runs e2e/suite.js in it.
// Usage: node out/e2e/e2e/run.js SUITE WORKSPACE_FOLDER|none THEME(light|dark)
// env: RATTLE_PKG (the compiler setting for the run, or empty), SHOTS (folder for screenshots), TRUST=0 (leave the workspace untrusted)
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const [suite, workspace, theme] = process.argv.slice(2);
  // RATTLE_EXT_DIR: an extension that `code --install-extension` unpacked, so that the package itself is what runs
  const project = process.env.RATTLE_EXT_DIR ?? path.resolve(__dirname, "..", "..", "..");
  const udd = fs.mkdtempSync(path.join(os.tmpdir(), "vsc-udd-"));
  fs.mkdirSync(path.join(udd, "User"), { recursive: true });
  const settings: Record<string, unknown> = {
    "workbench.colorTheme": theme === "light" ? "Default Light Modern" : "Default Dark Modern",
    "workbench.startupEditor": "none",
    "workbench.tips.enabled": false,
    "workbench.enableExperiments": false,
    "editor.fontSize": 15,
    "editor.minimap.enabled": false,
    "update.mode": "none",
    "telemetry.telemetryLevel": "off",
    "extensions.autoUpdate": false,
    "window.dialogStyle": "custom",
    "chat.disableAIFeatures": true,
  };
  if (process.env.TRUST === "0") {
    settings["security.workspace.trust.enabled"] = true;
    settings["security.workspace.trust.startupPrompt"] = "never";
    settings["security.workspace.trust.banner"] = "never";
    settings["security.workspace.trust.emptyWindow"] = false;
  }
  fs.writeFileSync(path.join(udd, "User", "settings.json"), JSON.stringify(settings, null, 2));
  const args = ["--user-data-dir", udd, "--disable-extensions", "--skip-welcome", "--skip-release-notes", "--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage", "--force-device-scale-factor=2"];
  if (process.env.TRUST !== "0") {
    args.push("--disable-workspace-trust");
  }
  await runTests({
    // RATTLE_E2E_ALSO: the folder of one more extension to load beside this one
    extensionDevelopmentPath: process.env.RATTLE_E2E_ALSO ? [project, process.env.RATTLE_E2E_ALSO] : project,
    extensionTestsPath: path.resolve(__dirname, "suite"),
    extensionTestsEnv: { RATTLE_E2E_SUITE: suite, THEME: theme },
    // test-electron starts Windows programs through a shell and does not quote: a folder with spaces needs its own quotes
    launchArgs: (workspace === "none" ? args : [workspace, ...args]).map((a) => (process.platform === "win32" && /\s/.test(a) ? `"${a}"` : a)),
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
