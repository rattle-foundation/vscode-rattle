// Starts a VS Code (downloaded by @vscode/test-electron), loads this extension from the folder, opens a workspace and runs e2e/suite.js in it.
// Usage: node out/e2e/e2e/run.js WORKSPACE_FOLDER SUITE_NAME   (env: RATTLE_PKG = the unpacked Rattle package, SHOTS = folder for screenshots)
import * as path from "node:path";
import { runTests } from "@vscode/test-electron";

async function main(): Promise<void> {
  const [workspace, suite] = process.argv.slice(2);
  const project = path.resolve(__dirname, "..", "..", "..");
  await runTests({
    extensionDevelopmentPath: project,
    extensionTestsPath: path.resolve(__dirname, "suite"),
    extensionTestsEnv: { RATTLE_E2E_SUITE: suite },
    launchArgs: [workspace, "--disable-extensions", "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--disable-gpu"],
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
