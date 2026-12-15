// Getting started: `spidder: New app`, which runs `spidder new` and opens
// the app, and `spidder: Check spidder is installed`, for the walkthrough.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";

import { NotFound, run } from "./command.ts";
import { appNameProblem, olderThan, spidderVersion } from "./new-app.ts";
import type { Preview } from "./preview.ts";

export const INSTALL_URL = "https://spidder.in/docs/quick-start";

/** The oldest spidder the extension works with: `check --json` came in 0.10.0. */
const OLDEST = "0.10.0";

/** An app just made, to open once its window has opened it. */
const JUST_MADE = "spidder.justMade";

/** How long an app just made waits to be opened. */
const JUST_MADE_FOR = 5 * 60_000;

export class Start {
  private readonly state: vscode.Memento;
  private readonly log: vscode.OutputChannel;
  private readonly spidderFor: (folder: string) => string;
  private readonly preview: Preview;

  constructor(
    state: vscode.Memento,
    log: vscode.OutputChannel,
    spidderFor: (folder: string) => string,
    preview: Preview,
  ) {
    this.state = state;
    this.log = log;
    this.spidderFor = spidderFor;
    this.preview = preview;
  }

  /**
   * `spidder: New app`: ask where and its name, run `spidder new`, then open
   * app.py with the preview beside it. `where` and `name` skip the questions.
   */
  async newApp(where?: vscode.Uri, name?: string): Promise<string | undefined> {
    if (!where) {
      const picked = await vscode.window.showOpenDialog({
        title: "spidder: where to make the app",
        openLabel: "Make the app here",
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir()),
      });
      where = picked?.[0];
      if (!where) {
        return undefined;
      }
    }
    const parent = where.fsPath;
    const taken = (value: string) => {
      try {
        return fs.readdirSync(path.join(parent, value)).length > 0;
      } catch {
        return false;
      }
    };
    if (name === undefined) {
      name = await vscode.window.showInputBox({
        title: `spidder: a new app in ${parent}`,
        prompt: "The app's name: the name of its folder and its project.",
        value: "my-app",
        validateInput: (value) => appNameProblem(value, taken(value)),
      });
      if (name === undefined) {
        return undefined;
      }
    } else {
      const problem = appNameProblem(name, taken(name));
      if (problem) {
        vscode.window.showErrorMessage(`spidder: ${problem}`);
        return undefined;
      }
    }
    const spidder = this.spidderFor(parent);
    this.log.appendLine(`new app: ${spidder} new ${name} (in ${parent})`);
    let ran;
    try {
      ran = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `spidder: making ${name}…` },
        () => run(spidder, ["new", name], parent, 60_000),
      );
    } catch (error) {
      if (error instanceof NotFound) {
        this.notInstalled(spidder);
        return undefined;
      }
      throw error;
    }
    this.log.append(ran.stdout + ran.stderr);
    const folder = path.join(parent, name);
    if (ran.status !== 0 || !fs.existsSync(path.join(folder, "app.py"))) {
      const said = (ran.stderr || ran.stdout).split("\n").find((line) => line.trim() !== "") ?? "";
      vscode.window.showErrorMessage(`spidder new did not make the app${said ? `: ${said.replace(/^error: /, "")}` : "."}`);
      return undefined;
    }
    const inWorkspace = vscode.workspace.workspaceFolders?.some((open) => isInside(folder, open.uri.fsPath));
    if (inWorkspace) {
      await this.openApp(folder);
      return folder;
    }
    let newWindow = false;
    if (vscode.workspace.workspaceFolders?.length) {
      const choice = await vscode.window.showInformationMessage(
        `spidder: made ${name}. Open it?`,
        "Open",
        "Open in a new window",
      );
      if (choice === undefined) {
        return folder;
      }
      newWindow = choice === "Open in a new window";
    }
    // Opening a folder starts the extension again, in that window: it opens
    // app.py and the preview then.
    await this.remember(folder);
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(folder), { forceNewWindow: newWindow });
    return folder;
  }

  /** Open `folder`'s app.py and preview when a window next opens it. */
  remember(folder: string): Thenable<void> {
    return this.state.update(JUST_MADE, { folder, at: Date.now() });
  }

  /** On starting: if this window opened an app just made, show its app.py and preview. */
  async openJustMade(): Promise<void> {
    const made = this.state.get<{ folder: string; at: number }>(JUST_MADE);
    if (!made) {
      return;
    }
    const here = vscode.workspace.workspaceFolders?.some((open) => path.resolve(open.uri.fsPath) === path.resolve(made.folder));
    if (!here) {
      if (Date.now() - made.at > JUST_MADE_FOR) {
        await this.state.update(JUST_MADE, undefined);
      }
      return;
    }
    await this.state.update(JUST_MADE, undefined);
    await this.openApp(made.folder);
  }

  private async openApp(folder: string): Promise<void> {
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(folder, "app.py")));
    await this.preview.open({ cwd: folder, args: [] });
  }

  /** `spidder: Check spidder is installed`: run `spidder --version`, and say what it found. */
  async checkInstall(): Promise<string | undefined> {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
    const spidder = this.spidderFor(folder);
    let ran;
    try {
      ran = await run(spidder, ["--version"], folder, 30_000);
    } catch (error) {
      if (error instanceof NotFound) {
        this.notInstalled(spidder);
        return undefined;
      }
      throw error;
    }
    const version = spidderVersion(ran.stdout);
    if (ran.status !== 0 || !version) {
      vscode.window.showErrorMessage(`spidder: \`${spidder} --version\` did not say its version: ${(ran.stderr || ran.stdout).trim()}`);
      return undefined;
    }
    if (olderThan(version, OLDEST)) {
      const choice = await vscode.window.showWarningMessage(
        `spidder ${version} is installed, and the extension needs ${OLDEST} or later. Update it with \`pip install -U spidder\`.`,
        "How to install",
      );
      if (choice) {
        vscode.env.openExternal(vscode.Uri.parse(INSTALL_URL));
      }
      return version;
    }
    await vscode.commands.executeCommand("setContext", "spidder.installed", true);
    vscode.window.showInformationMessage(
      `spidder ${version} is installed${spidder === "spidder" ? "" : `, at ${spidder}`}.`,
    );
    return version;
  }

  private async notInstalled(spidder: string): Promise<void> {
    const where =
      spidder === "spidder"
        ? "spidder is not installed, or not where the editor looks: in a .venv of the folder you have open, or a folder above it, or on your PATH."
        : `There is no spidder at ${spidder}.`;
    const choice = await vscode.window.showErrorMessage(
      `${where} Install it with \`pip install spidder\`, or set spidder.path.`,
      "How to install",
    );
    if (choice) {
      vscode.env.openExternal(vscode.Uri.parse(INSTALL_URL));
    }
  }
}

function isInside(file: string, folder: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}
