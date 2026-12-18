// Runs the integration tests in VS Code, on a copy of fixture/ whose
// settings point `spidder.path` at the stand-in spidder, or at the real one
// in SPIDDER_REAL. VSCODE_PATH runs an installed VS Code instead of
// downloading one.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "spidder-vscode-"));
const workspace = path.join(work, "workspace");
fs.cpSync(path.join(here, "fixture"), workspace, { recursive: true });
const spidder = process.env.SPIDDER_REAL ? path.resolve(process.env.SPIDDER_REAL) : path.join(here, "fake-spidder");
fs.mkdirSync(path.join(workspace, ".vscode"));
fs.writeFileSync(path.join(workspace, ".vscode/settings.json"), JSON.stringify({ "spidder.path": spidder }, null, 2));
console.log(`workspace ${workspace}, spidder ${spidder}`);

try {
  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(root, "dist/test/suite.js"),
    vscodeExecutablePath: process.env.VSCODE_PATH || undefined,
    // The user data folder, where the tests find the debugger's browser profile.
    extensionTestsEnv: { SPIDDER_REAL: process.env.SPIDDER_REAL ?? "", SPIDDER_TEST_USER_DATA: path.join(work, "user") },
    launchArgs: [
      workspace,
      "--disable-extensions",
      "--disable-workspace-trust",
      "--skip-welcome",
      "--skip-release-notes",
      `--user-data-dir=${path.join(work, "user")}`,
      `--extensions-dir=${path.join(work, "extensions")}`,
    ],
  });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
