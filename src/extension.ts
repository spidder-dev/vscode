// The spidder extension: underlines what spidder finds in a spidder app,
// as you type with `spidder lsp` (spidder 0.14.0 on), else running
// `spidder check --json` when a file is opened or saved; shows the
// app's tests in the Testing view and runs them; shows the app in a preview
// panel; shows above each value of a component what it updates; makes new
// apps, with a walkthrough to get started; adds commands to start the dev
// server, build, and explain a file.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

import { appOf, findApp, importsSpidder, planCheck, servedFolder, type App, type CheckPlan } from "./app.ts";
import { findSpidder, NotFound, run } from "./command.ts";
import { fixFor, NotAReport, parseReport, place, summary, type Placed } from "./problems.ts";
import { LanguageServers } from "./language-server.ts";
import { Lenses } from "./lenses.ts";
import { Tailwind } from "./tailwind.ts";
import { Debugging } from "./debug.ts";
import { Preview } from "./preview.ts";
import { Start } from "./start.ts";
import { Tests } from "./testing.ts";

const EXPLAIN_SCHEME = "spidder-explain";

/** What the extension gives its own integration tests. */
export interface Api {
  tests: Tests;
  preview: Preview;
  debugging: Debugging;
  start: Start;
  lenses: Lenses;
  tailwind: Tailwind;
}

export function activate(context: vscode.ExtensionContext): Api {
  const checker = new Checker();
  const servers = new LanguageServers(checker.log, spidderFor);
  checker.servers = servers;
  const explanations = new Explanations();
  const tests = new Tests(checker.log, spidderFor);
  const preview = new Preview(checker.log, spidderFor);
  const debugging = new Debugging(checker.log, spidderFor);
  const start = new Start(context.globalState, checker.log, spidderFor, preview);
  const lenses = new Lenses(checker.log, spidderFor);
  const tailwind = new Tailwind(checker.log);
  context.subscriptions.push(
    checker,
    servers,
    tests,
    preview,
    debugging,
    lenses,
    tailwind,
    vscode.workspace.registerTextDocumentContentProvider(EXPLAIN_SCHEME, explanations),
    vscode.languages.registerCodeActionsProvider({ scheme: "file", language: "python" }, checker, {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    vscode.workspace.onDidSaveTextDocument((document) => checker.documentChanged(document)),
    vscode.workspace.onDidOpenTextDocument((document) => checker.documentOpened(document)),
    checker.watchApps(),
    vscode.window.onDidChangeActiveTextEditor(() => {
      checker.showStatus();
      showPreviewButton();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("spidder")) {
        // Another spidder, or checks turned off or on: start the servers again.
        const restart = event.affectsConfiguration("spidder.path") || event.affectsConfiguration("spidder.checkOnSave");
        checker.configurationChanged(restart);
      }
    }),
    // What a language server shows, in the status bar.
    vscode.languages.onDidChangeDiagnostics(() => checker.showStatus()),
    vscode.commands.registerCommand("spidder.check", () => checker.checkAll()),
    vscode.commands.registerCommand("spidder.dev", () => runInTerminal("dev")),
    vscode.commands.registerCommand("spidder.build", () => runInTerminal("build")),
    vscode.commands.registerCommand("spidder.explain", () => explanations.show(checker.log)),
    vscode.commands.registerCommand("spidder.preview", () => {
      const where = target();
      if (!where) {
        vscode.window.showWarningMessage(
          "spidder: open a file of a spidder app first, or a folder made with `spidder new`, to preview it.",
        );
        return;
      }
      return preview.open(where);
    }),
    vscode.commands.registerCommand("spidder.debug", () => {
      const where = target();
      if (!where) {
        vscode.window.showWarningMessage(
          "spidder: open a file of a spidder app first, or a folder made with `spidder new`, to debug it.",
        );
        return;
      }
      return debugging.start(where, servedFolder(where.cwd, where.args));
    }),
    vscode.commands.registerCommand("spidder.newApp", () => start.newApp()),
    vscode.commands.registerCommand("spidder.checkInstall", () => start.checkInstall()),
    vscode.commands.registerCommand("spidder.start", () =>
      vscode.commands.executeCommand("workbench.action.openWalkthrough", "spidder.spidder#start", false),
    ),
    vscode.commands.registerCommand("spidder.test", () => tests.runAll()),
    vscode.commands.registerCommand("spidder.testFile", () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || document.uri.scheme !== "file") {
        vscode.window.showWarningMessage("spidder: open a test file first.");
        return;
      }
      return document.save().then(() => tests.runAll(document.uri));
    }),
  );
  for (const document of vscode.workspace.textDocuments) {
    checker.documentOpened(document);
  }
  checker.showStatus();
  showPreviewButton();
  // The ▶ beside each test shows once its file is known: find them all.
  tests.discover();
  start.openJustMade();
  return { tests, preview, debugging, start, lenses, tailwind };
}

/** The preview button shows in the title bar of a file of a spidder app. */
function showPreviewButton(): void {
  const document = vscode.window.activeTextEditor?.document;
  const previewable =
    document?.uri.scheme === "file" &&
    document.languageId === "python" &&
    (findApp(document.fileName) !== undefined || importsSpidder(document.getText()));
  vscode.commands.executeCommand("setContext", "spidder.previewable", previewable);
}

export function deactivate(): void {}

/** What the last check of one folder found. */
interface Result {
  files: Set<string>;
  placed: Placed[];
}

class Checker implements vscode.Disposable, vscode.CodeActionProvider {
  readonly log = vscode.window.createOutputChannel("spidder");
  private readonly diagnostics = vscode.languages.createDiagnosticCollection("spidder");
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
  /** By the folder spidder ran in. */
  private readonly results = new Map<string, Result>();
  /** Checks running, by folder, and whether another is wanted after. */
  private readonly running = new Map<string, { again?: CheckPlan; stop: AbortController }>();
  private warned = new Set<string>();
  /** The `spidder lsp` servers, which check as you type in place of this. */
  servers?: LanguageServers;
  /**
   * The apps in the workspace, for the folders they name in `paths`: a file
   * there is checked with the app. Found once, then kept as pyproject.toml
   * files change.
   */
  private apps: App[] = [];
  private readonly appsFound: Promise<void> = this.findApps();

  constructor() {
    this.status.command = "workbench.actions.view.problems";
    this.status.name = "spidder";
  }

  dispose(): void {
    for (const { stop } of this.running.values()) {
      stop.abort();
    }
    this.log.dispose();
    this.diagnostics.dispose();
    this.status.dispose();
  }

  /** Every app in the workspace: each pyproject.toml with `[tool.spidder]`. */
  private async findApps(): Promise<void> {
    const found = await vscode.workspace.findFiles(
      "**/pyproject.toml",
      "**/{node_modules,.git,.venv,venv,site-packages}/**",
      1000,
    );
    this.apps = found.flatMap((uri) => appOf(uri.fsPath) ?? []);
  }

  /**
   * Keep the apps known as pyproject.toml files come, go and change. When
   * the folders an app shares change, the servers start again, as each
   * takes its folders when it starts.
   */
  watchApps(): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher("**/pyproject.toml");
    const changed = async () => {
      await this.appsFound;
      const shared = (apps: App[]) =>
        JSON.stringify(apps.filter((app) => app.paths.length > 0).map((app) => [app.root, app.paths]).sort());
      const before = shared(this.apps);
      await this.findApps();
      if (shared(this.apps) !== before) {
        this.configurationChanged(true);
      }
    };
    return vscode.Disposable.from(
      watcher,
      watcher.onDidCreate(changed),
      watcher.onDidChange(changed),
      watcher.onDidDelete(changed),
    );
  }

  documentOpened(document: vscode.TextDocument): void {
    void this.appsFound.then(() => this.opened(document));
  }

  private opened(document: vscode.TextDocument): void {
    const plan = this.plan(document);
    if (!plan) {
      return;
    }
    void this.served(plan).then((served) => {
      // Each folder once when opened; saves check it again.
      if (!served && !this.results.has(plan.cwd) && !this.running.has(plan.cwd)) {
        this.check(plan);
      }
    });
  }

  /**
   * Whether a language server checks `plan`'s folder as you type, starting
   * one if its spidder has `spidder lsp`. What a check on save showed for
   * the folder is then cleared, so nothing shows twice.
   */
  private async served(plan: CheckPlan): Promise<boolean> {
    if (!this.servers || !(await this.servers.serves(plan.cwd, plan.app !== undefined, plan.app?.paths))) {
      return false;
    }
    const before = this.results.get(plan.cwd);
    if (before) {
      for (const file of before.files) {
        this.diagnostics.delete(vscode.Uri.file(file));
      }
      this.results.delete(plan.cwd);
      this.showStatus();
    }
    return true;
  }

  documentChanged(document: vscode.TextDocument): void {
    void this.appsFound.then(() => this.saved(document));
  }

  private saved(document: vscode.TextDocument): void {
    const plan = this.plan(document);
    if (plan) {
      void this.served(plan).then((served) => {
        if (!served) {
          void this.check(plan);
        }
      });
    } else if (path.basename(document.fileName) === "pyproject.toml") {
      // The entry may have changed: check what is open again.
      this.recheckOpen();
    }
  }

  configurationChanged(restart: boolean): void {
    if (restart && this.servers) {
      void this.servers.stopAll().then(() => this.configurationChanged(false));
      return;
    }
    this.warned.clear();
    if (!enabled()) {
      this.results.clear();
      this.diagnostics.clear();
      this.showStatus();
      return;
    }
    this.recheckOpen();
  }

  /** `spidder: Check app`: every app open or in the workspace, now. */
  async checkAll(): Promise<void> {
    await this.appsFound;
    const plans = new Map<string, CheckPlan>();
    for (const document of vscode.workspace.textDocuments) {
      const plan = this.plan(document, true);
      if (plan) {
        plans.set(plan.cwd, plan);
      }
    }
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const app = findApp(path.join(folder.uri.fsPath, "app.py"));
      if (app && fs.existsSync(app.entry)) {
        plans.set(app.root, { cwd: app.root, files: [path.relative(app.root, app.entry)], app });
      }
    }
    if (plans.size === 0) {
      vscode.window.showInformationMessage(
        "spidder: no spidder app here. Open a file that imports spidder, or a folder made with `spidder new`.",
      );
      return;
    }
    await Promise.all(
      [...plans.values()].map(async (plan) => (enabled() && (await this.served(plan))) || this.check(plan, true)),
    );
    vscode.commands.executeCommand("workbench.actions.view.problems");
  }

  private recheckOpen(): void {
    const plans = new Map<string, CheckPlan>();
    for (const document of vscode.workspace.textDocuments) {
      const plan = this.plan(document);
      if (plan) {
        plans.set(plan.cwd, plan);
      }
    }
    for (const plan of plans.values()) {
      void this.served(plan).then((served) => {
        if (!served) {
          void this.check(plan);
        }
      });
    }
  }

  private plan(document: vscode.TextDocument, always = false): CheckPlan | undefined {
    if (document.languageId !== "python" || document.uri.scheme !== "file" || (!always && !enabled())) {
      return undefined;
    }
    return planCheck(document.fileName, document.getText(), undefined, undefined, this.apps);
  }

  /** Run one check; a check of the same folder already running runs again after. */
  private async check(plan: CheckPlan, always = false): Promise<void> {
    if (!always && !enabled()) {
      return;
    }
    const busy = this.running.get(plan.cwd);
    if (busy) {
      busy.again = merge(busy.again, plan);
      return;
    }
    const entry = { stop: new AbortController() } as { again?: CheckPlan; stop: AbortController };
    this.running.set(plan.cwd, entry);
    try {
      await this.checkOnce(plan, entry.stop.signal);
    } finally {
      this.running.delete(plan.cwd);
    }
    if (entry.again) {
      await this.check(entry.again, always);
    }
  }

  private async checkOnce(plan: CheckPlan, signal: AbortSignal): Promise<void> {
    const spidder = spidderFor(plan.cwd);
    const args = ["check", "--json", ...plan.files];
    this.log.appendLine(`${plan.cwd}$ ${spidder} ${args.join(" ")}`);
    let ran;
    try {
      ran = await run(spidder, args, plan.cwd, 30_000, signal);
    } catch (error) {
      if (error instanceof NotFound) {
        this.warnOnce(
          "missing",
          `spidder: cannot find the \`spidder\` command (${spidder}). Install it in this project's environment with \`pip install spidder\`, or set \`spidder.path\`.`,
        );
      } else {
        this.log.appendLine(String(error));
      }
      return;
    }
    if (ran.status === null) {
      return;
    }
    if (ran.stderr.trim() !== "") {
      this.log.appendLine(ran.stderr.trimEnd());
    }
    let report;
    try {
      report = parseReport(ran.stdout);
    } catch (error) {
      if (!(error instanceof NotAReport)) {
        throw error;
      }
      this.log.appendLine(`not a report (${error.message}), exit status ${ran.status}: ${ran.stdout.slice(0, 500)}`);
      // An older spidder takes `check` for a file name.
      this.warnOnce(
        "old",
        "spidder: this spidder has no `check` command, which came in 0.10.0. Update it with `pip install -U spidder`.",
      );
      return;
    }
    const fallback = path.resolve(plan.cwd, plan.files[0]);
    const placed = place(report, plan.cwd, fallback, linesOf);
    this.log.appendLine(`  ${report.files.length} file(s): ${summary(placed)}`);
    this.show(plan.cwd, report.files.map((file) => path.resolve(plan.cwd, file)).concat(fallback), placed);
  }

  /** Replace what the last check of `cwd` showed with `placed`. */
  private show(cwd: string, files: string[], placed: Placed[]): void {
    const before = this.results.get(cwd);
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const problem of placed) {
      const range = new vscode.Range(
        problem.start.line,
        problem.start.character,
        problem.end.line,
        problem.end.character,
      );
      const severity =
        problem.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning;
      const diagnostic = new vscode.Diagnostic(range, problem.message, severity);
      diagnostic.source = "spidder";
      diagnostic.code = problem.code;
      const list = byFile.get(problem.file) ?? [];
      list.push(diagnostic);
      byFile.set(problem.file, list);
    }
    const shown = new Set([...files, ...byFile.keys()]);
    for (const file of before?.files ?? []) {
      if (!shown.has(file)) {
        this.diagnostics.delete(vscode.Uri.file(file));
      }
    }
    for (const file of shown) {
      this.diagnostics.set(vscode.Uri.file(file), byFile.get(file) ?? []);
    }
    this.results.set(cwd, { files: shown, placed });
    this.showStatus();
  }

  /** "Change to `count`", for each problem spidder suggested a fix for. */
  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source !== "spidder") {
        continue;
      }
      const { start, end } = diagnostic.range;
      const now = document.getText(diagnostic.range);
      for (const result of this.results.values()) {
        const fix = fixFor(result.placed, document.fileName, start, end, diagnostic.message, now);
        if (fix === undefined) {
          continue;
        }
        const action = new vscode.CodeAction(`Change to \`${fix}\``, vscode.CodeActionKind.QuickFix);
        action.edit = new vscode.WorkspaceEdit();
        action.edit.replace(document.uri, diagnostic.range, fix);
        action.diagnostics = [diagnostic];
        action.isPreferred = true;
        actions.push(action);
        break;
      }
    }
    return actions;
  }

  /** The status bar: what the check of the active file's app found. */
  showStatus(): void {
    const document = vscode.window.activeTextEditor?.document;
    const plan = document && this.plan(document);
    if (plan && this.servers?.isServing(plan.cwd)) {
      this.showServedStatus(plan);
      return;
    }
    const result = plan && this.results.get(plan.cwd);
    if (!result) {
      this.status.hide();
      return;
    }
    const errors = result.placed.filter((p) => p.severity === "error").length;
    const warnings = result.placed.length - errors;
    this.status.text =
      errors > 0
        ? `$(error) spidder ${errors}`
        : warnings > 0
          ? `$(warning) spidder ${warnings}`
          : "$(check) spidder";
    this.status.tooltip = `spidder check: ${summary(result.placed)} in ${result.files.size} file(s). Click to see them.`;
    this.status.show();
  }

  /** The status bar for a folder a language server checks: what it shows now. */
  private showServedStatus(plan: CheckPlan): void {
    const ours = (file: string) => {
      if (plan.app === undefined) {
        return path.dirname(file) === plan.cwd;
      }
      const relative = path.relative(plan.cwd, file);
      return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
    };
    const shown: { severity: string }[] = [];
    for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
      if (uri.scheme !== "file" || !ours(uri.fsPath)) {
        continue;
      }
      for (const diagnostic of diagnostics) {
        if (diagnostic.source === "spidder") {
          shown.push({ severity: diagnostic.severity === vscode.DiagnosticSeverity.Error ? "error" : "warning" });
        }
      }
    }
    const errors = shown.filter((p) => p.severity === "error").length;
    const warnings = shown.length - errors;
    this.status.text =
      errors > 0 ? `$(error) spidder ${errors}` : warnings > 0 ? `$(warning) spidder ${warnings}` : "$(check) spidder";
    this.status.tooltip = `spidder checks as you type: ${summary(shown)}. Click to see them.`;
    this.status.show();
  }

  private warnOnce(key: string, message: string): void {
    if (this.warned.has(key)) {
      return;
    }
    this.warned.add(key);
    vscode.window.showWarningMessage(message, "Open settings", "Show log").then((choice) => {
      if (choice === "Open settings") {
        vscode.commands.executeCommand("workbench.action.openSettings", "spidder.path");
      } else if (choice === "Show log") {
        this.log.show();
      }
    });
  }
}

/** Two plans for one folder: every file either names. */
function merge(a: CheckPlan | undefined, b: CheckPlan): CheckPlan {
  if (!a) {
    return b;
  }
  return { ...b, files: [...new Set([...a.files, ...b.files])] };
}

function enabled(): boolean {
  return vscode.workspace.getConfiguration("spidder").get<boolean>("checkOnSave", true);
}

/** The `spidder` command for a project in `folder`. */
function spidderFor(folder: string): string {
  const workspace = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(path.join(folder, "x")));
  const configured = vscode.workspace.getConfiguration("spidder", workspace?.uri).get<string>("path", "");
  return findSpidder(folder, workspace?.uri.fsPath, configured);
}

/** A file's lines: from its open editor if it has one, else from disk. */
function linesOf(file: string): string[] | undefined {
  const open = vscode.workspace.textDocuments.find((document) => document.uri.fsPath === file);
  if (open) {
    return open.getText().split(/\r?\n/);
  }
  try {
    return fs.readFileSync(file, "utf8").split(/\r?\n/);
  } catch {
    return undefined;
  }
}

/** Where to run `spidder dev` or `build`, and the file to name, if any. */
function target(): { cwd: string; args: string[] } | undefined {
  const document = vscode.window.activeTextEditor?.document;
  if (document?.uri.scheme === "file" && document.languageId === "python") {
    const app = findApp(document.fileName);
    if (app) {
      return { cwd: app.root, args: [] };
    }
    if (importsSpidder(document.getText())) {
      return { cwd: path.dirname(document.fileName), args: [path.basename(document.fileName)] };
    }
  }
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const app = findApp(path.join(folder.uri.fsPath, "app.py"));
    if (app) {
      return { cwd: app.root, args: [] };
    }
  }
  return undefined;
}

/** `spidder dev` or `spidder build` in a terminal of its own. */
function runInTerminal(command: "dev" | "build"): void {
  const where = target();
  if (!where) {
    vscode.window.showWarningMessage(
      `spidder: open a file of a spidder app first, or a folder made with \`spidder new\`, to run \`spidder ${command}\`.`,
    );
    return;
  }
  const terminal = vscode.window.createTerminal({
    name: `spidder ${command}`,
    cwd: where.cwd,
    shellPath: spidderFor(where.cwd),
    shellArgs: [command, ...where.args],
  });
  terminal.show();
}

/** `spidder explain`, shown as a read-only document beside the file. */
class Explanations implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? "";
  }

  async show(log: vscode.OutputChannel): Promise<void> {
    const document = vscode.window.activeTextEditor?.document;
    if (!document || document.languageId !== "python" || document.uri.scheme !== "file") {
      vscode.window.showWarningMessage("spidder: open the Python file of a component to explain it.");
      return;
    }
    await document.save();
    const cwd = findApp(document.fileName)?.root ?? path.dirname(document.fileName);
    const file = path.relative(cwd, document.fileName);
    const spidder = spidderFor(cwd);
    log.appendLine(`${cwd}$ ${spidder} explain ${file}`);
    let ran;
    try {
      ran = await run(spidder, ["explain", file], cwd);
    } catch (error) {
      vscode.window.showErrorMessage(
        error instanceof NotFound
          ? `spidder: cannot find the \`spidder\` command (${spidder}). Install it with \`pip install spidder\`, or set \`spidder.path\`.`
          : `spidder explain failed: ${error}`,
      );
      return;
    }
    if (ran.status !== 0) {
      const first = ran.stderr.split("\n").find((line) => line.trim() !== "") ?? `exit status ${ran.status}`;
      vscode.window.showErrorMessage(`spidder explain: ${first.replace(/^error: /, "")}`, "Show log").then((choice) => {
        if (choice) {
          log.show();
        }
      });
      log.appendLine(ran.stderr.trimEnd());
      return;
    }
    const uri = vscode.Uri.from({ scheme: EXPLAIN_SCHEME, path: `/${path.basename(document.fileName)} explained` });
    this.texts.set(uri.toString(), ran.stdout);
    this.changed.fire(uri);
    const shown = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(shown, { viewColumn: vscode.ViewColumn.Beside, preview: true });
  }
}
