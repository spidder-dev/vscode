// spidder's tests in VS Code's Testing view: each `def test_...` in a test
// file that imports `spidder.testing`, with a ▶ beside it. Running them runs
// `spidder test --json` and shows each result at its test, and a failure at
// the line it failed on.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

import { NotFound, run } from "./command.ts";
import {
  describeFailure,
  findTests,
  importsTesting,
  isTestFileName,
  NotTestResults,
  parseResults,
  runErrors,
  testArgs,
  testRoot,
  type RunError,
  type TestResult,
} from "./tests.ts";

const TEST_FILES = "**/{test_*.py,*_test.py}";
/** What `spidder test` skips, so the view shows what it runs. */
const SKIPPED = "{**/node_modules/**,**/dist/**,**/build/**,**/venv/**,**/env/**,**/.*/**}";
/** A test run may compile a lot and start a browser: a while. */
const RUN_LIMIT = 10 * 60_000;

/** The outcome of a test's last run, kept for the extension's own tests. */
export interface Outcome {
  outcome: "passed" | "failed" | "errored" | "skipped";
  message?: string;
  /** 0-based line it failed on. */
  line?: number;
}

/** One `spidder test` to run: some files, all their tests or the ones named. */
interface Invocation {
  cwd: string;
  files: string[];
  names?: string[];
  tests: vscode.TestItem[];
}

export class Tests implements vscode.Disposable {
  readonly controller = vscode.tests.createTestController("spidder", "spidder");
  /** By test id, from the last run that ran it. */
  readonly outcomes = new Map<string, Outcome>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly log: vscode.OutputChannel;
  private readonly spidderFor: (folder: string) => string;

  constructor(log: vscode.OutputChannel, spidderFor: (folder: string) => string) {
    this.log = log;
    this.spidderFor = spidderFor;
    this.controller.resolveHandler = async (item) => {
      if (!item) {
        await this.discover();
      }
    };
    this.controller.refreshHandler = () => this.discover();
    this.controller.createRunProfile(
      "Run",
      vscode.TestRunProfileKind.Run,
      (request, token) => this.run(request, token),
      true,
    );
    this.controller.createRunProfile(
      "Run in your browser",
      vscode.TestRunProfileKind.Debug,
      (request) => this.runInBrowser(request),
      true,
    );
    const watcher = vscode.workspace.createFileSystemWatcher(TEST_FILES);
    this.disposables.push(
      this.controller,
      watcher,
      watcher.onDidCreate((uri) => this.updateFromDisk(uri)),
      watcher.onDidChange((uri) => this.updateFromDisk(uri)),
      watcher.onDidDelete((uri) => this.controller.items.delete(uri.toString())),
      vscode.workspace.onDidOpenTextDocument((document) => this.updateFromDocument(document)),
      vscode.workspace.onDidChangeTextDocument((event) => this.updateFromDocument(event.document)),
    );
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  /** Every spidder test file in the workspace. */
  async discover(): Promise<void> {
    const files = await vscode.workspace.findFiles(TEST_FILES, SKIPPED);
    const found = new Set<string>();
    for (const uri of files) {
      if (this.update(uri, this.textOf(uri))) {
        found.add(uri.toString());
      }
    }
    this.controller.items.forEach((item) => {
      if (!found.has(item.id)) {
        this.controller.items.delete(item.id);
      }
    });
  }

  /** `spidder: Run tests`: every test, or the tests of `file`. */
  async runAll(file?: vscode.Uri): Promise<void> {
    await this.discover();
    let include: vscode.TestItem[] | undefined;
    if (file) {
      const item = this.controller.items.get(file.toString());
      if (!item) {
        vscode.window.showWarningMessage(
          "spidder: this file has no tests. A test file is named test_*.py or *_test.py, imports spidder.testing, and has functions named test_...",
        );
        return;
      }
      include = [item];
    } else if (this.controller.items.size === 0) {
      vscode.window.showWarningMessage(
        "spidder: no tests here. A test file is named test_*.py or *_test.py and imports spidder.testing.",
      );
      return;
    }
    const stop = new vscode.CancellationTokenSource();
    try {
      await this.run(new vscode.TestRunRequest(include), stop.token);
    } finally {
      stop.dispose();
    }
    vscode.commands.executeCommand("workbench.view.testing.focus");
  }

  private textOf(uri: vscode.Uri): string {
    const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
    if (open) {
      return open.getText();
    }
    try {
      return fs.readFileSync(uri.fsPath, "utf8");
    } catch {
      return "";
    }
  }

  private updateFromDisk(uri: vscode.Uri): void {
    if (!vscode.workspace.textDocuments.some((document) => document.uri.toString() === uri.toString())) {
      this.update(uri, this.textOf(uri));
    }
  }

  private updateFromDocument(document: vscode.TextDocument): void {
    if (document.uri.scheme === "file" && isTestFileName(document.fileName)) {
      this.update(document.uri, document.getText());
    }
  }

  /** Show `uri`'s tests, or nothing if it has none. Whether it has any. */
  private update(uri: vscode.Uri, text: string): boolean {
    const found = importsTesting(text) ? findTests(text) : [];
    if (found.length === 0) {
      this.controller.items.delete(uri.toString());
      return false;
    }
    let file = this.controller.items.get(uri.toString());
    if (!file) {
      file = this.controller.createTestItem(uri.toString(), vscode.workspace.asRelativePath(uri), uri);
      this.controller.items.add(file);
    }
    const tests = found.map((test) => {
      const item = file.children.get(testId(uri, test.name)) ?? this.controller.createTestItem(testId(uri, test.name), test.name, uri);
      item.range = new vscode.Range(test.line, test.start, test.line, test.end);
      return item;
    });
    file.children.replace(tests);
    return true;
  }

  /** The `spidder test` runs a request needs: one per folder, and per whole files or named tests. */
  private plan(request: vscode.TestRunRequest): Invocation[] {
    const excluded = new Set((request.exclude ?? []).map((item) => item.id));
    const roots: vscode.TestItem[] = [];
    if (request.include) {
      roots.push(...request.include);
    } else {
      this.controller.items.forEach((item) => roots.push(item));
    }
    // By file: all its tests, or the ones asked for.
    const whole = new Map<string, vscode.TestItem>();
    const some = new Map<string, Set<vscode.TestItem>>();
    for (const item of roots) {
      if (excluded.has(item.id) || !item.uri) {
        continue;
      }
      const fileItem = item.parent ?? item;
      const file = item.uri.fsPath;
      if (item.parent === undefined) {
        const left: vscode.TestItem[] = [];
        item.children.forEach((child) => {
          if (!excluded.has(child.id)) {
            left.push(child);
          }
        });
        if (left.length === item.children.size) {
          whole.set(file, fileItem);
        } else {
          for (const child of left) {
            some.set(file, (some.get(file) ?? new Set()).add(child));
          }
        }
      } else {
        some.set(file, (some.get(file) ?? new Set()).add(item));
      }
    }
    const invocations = new Map<string, Invocation>();
    const add = (file: string, tests: vscode.TestItem[], names?: string[]) => {
      const cwd = testRoot(file);
      const key = `${cwd}\0${names ? "some" : "whole"}`;
      const invocation = invocations.get(key) ?? { cwd, files: [], names: names ? [] : undefined, tests: [] };
      invocation.files.push(path.relative(cwd, file));
      invocation.tests.push(...tests);
      if (names) {
        invocation.names!.push(...names);
      }
      invocations.set(key, invocation);
    };
    for (const [file, item] of whole) {
      const tests: vscode.TestItem[] = [];
      item.children.forEach((child) => tests.push(child));
      add(file, tests);
    }
    for (const [file, items] of some) {
      if (!whole.has(file)) {
        add(file, [...items], [...items].map((item) => item.label));
      }
    }
    return [...invocations.values()];
  }

  private async run(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const testRun = this.controller.createTestRun(request);
    const invocations = this.plan(request);
    for (const invocation of invocations) {
      for (const item of invocation.tests) {
        testRun.enqueued(item);
      }
    }
    const stop = new AbortController();
    const cancelled = token.onCancellationRequested(() => stop.abort());
    try {
      for (const invocation of invocations) {
        if (token.isCancellationRequested) {
          invocation.tests.forEach((item) => this.skipped(testRun, item));
          continue;
        }
        await this.invoke(testRun, invocation, stop.signal);
      }
    } finally {
      cancelled.dispose();
      testRun.end();
    }
  }

  private async invoke(testRun: vscode.TestRun, invocation: Invocation, signal: AbortSignal): Promise<void> {
    const { cwd, tests } = invocation;
    for (const item of tests) {
      testRun.started(item);
    }
    const spidder = this.spidderFor(cwd);
    const args = testArgs(invocation.files, invocation.names);
    const command = `${spidder} ${args.map(quote).join(" ")}`;
    this.log.appendLine(`${cwd}$ ${command}`);
    output(testRun, `$ ${command}\n`);
    let ran;
    try {
      ran = await run(spidder, args, cwd, RUN_LIMIT, signal);
    } catch (error) {
      const message =
        error instanceof NotFound
          ? `Cannot find the \`spidder\` command (${spidder}). Install it in this project's environment with \`pip install spidder\`, or set \`spidder.path\`.`
          : String(error);
      this.log.appendLine(message);
      output(testRun, `${message}\n`);
      tests.forEach((item) => this.errored(testRun, item, message));
      return;
    }
    if (ran.status === null) {
      tests.forEach((item) => this.skipped(testRun, item));
      return;
    }
    if (ran.stderr.trim() !== "") {
      this.log.appendLine(ran.stderr.trimEnd());
    }
    let report;
    try {
      report = parseResults(ran.stdout);
    } catch (error) {
      if (!(error instanceof NotTestResults)) {
        throw error;
      }
      this.couldNotRun(testRun, invocation, ran.status, ran.stderr);
      return;
    }
    const left = new Set(tests);
    for (const result of report.tests) {
      const uri = vscode.Uri.file(path.resolve(cwd, result.file));
      const item = this.controller.items.get(uri.toString())?.children.get(testId(uri, result.name));
      if (!item) {
        continue;
      }
      left.delete(item);
      this.report(testRun, item, uri, result);
    }
    // Asked for, but not run: -k matched none, or the file has changed since.
    left.forEach((item) => this.skipped(testRun, item));
    const failed = report.tests.filter((result) => result.outcome === "failed");
    for (const result of failed) {
      output(testRun, `\n${describeFailure(result)}\n`);
    }
    output(
      testRun,
      `\n${failed.length} failed, ${report.tests.length - failed.length} passed in ${report.seconds.toFixed(2)}s` +
        (report.browser ? `, in ${report.browser}` : "") +
        "\n",
    );
  }

  private report(testRun: vscode.TestRun, item: vscode.TestItem, uri: vscode.Uri, result: TestResult): void {
    if (result.outcome === "passed") {
      testRun.passed(item, result.ms);
      this.outcomes.set(item.id, { outcome: "passed" });
      return;
    }
    const text = `${result.error ?? "Error"}: ${result.message ?? ""}`;
    const message = new vscode.TestMessage(text);
    const line = result.line === undefined ? undefined : result.line - 1;
    if (line !== undefined) {
      message.location = new vscode.Location(uri, new vscode.Position(line, 0));
    }
    testRun.failed(item, message, result.ms);
    this.outcomes.set(item.id, { outcome: "failed", message: text, line });
  }

  /** The tests did not run: a test file that did not compile, no browser, or an old spidder. */
  private couldNotRun(testRun: vscode.TestRun, invocation: Invocation, status: number, stderr: string): void {
    const errors = runErrors(stderr);
    let summary = errors.map((error) => error.message).join("\n");
    if (errors.length === 0) {
      summary =
        status === 5
          ? "No test ran."
          : `spidder test did not run (exit status ${status}). It needs spidder 0.11.0 or later: \`pip install -U spidder\`.`;
    }
    output(testRun, `${stderr.trim() || summary}\n`);
    if (status === 5) {
      invocation.tests.forEach((item) => this.skipped(testRun, item));
      return;
    }
    for (const item of invocation.tests) {
      const here = errors.find((error) => error.file !== undefined && sameFile(invocation.cwd, error, item));
      const message = new vscode.TestMessage(here ? here.message : summary);
      if (here && item.uri) {
        message.location = new vscode.Location(item.uri, new vscode.Position((here.line ?? 1) - 1, (here.column ?? 1) - 1));
      }
      testRun.errored(item, message);
      this.outcomes.set(item.id, { outcome: "errored", message: here ? here.message : summary });
    }
  }

  private errored(testRun: vscode.TestRun, item: vscode.TestItem, message: string): void {
    testRun.errored(item, new vscode.TestMessage(message));
    this.outcomes.set(item.id, { outcome: "errored", message });
  }

  private skipped(testRun: vscode.TestRun, item: vscode.TestItem): void {
    testRun.skipped(item);
    this.outcomes.set(item.id, { outcome: "skipped" });
  }

  /** The Debug profile: `spidder test --open` in a terminal, to look at the pages in your own browser. */
  private runInBrowser(request: vscode.TestRunRequest): void {
    const testRun = this.controller.createTestRun(request, "spidder test --open", false);
    for (const invocation of this.plan(request)) {
      const args = ["test", "--open", ...invocation.files];
      if (invocation.names && invocation.names.length > 0) {
        args.push("-k", invocation.names.join(" or "));
      }
      const terminal = vscode.window.createTerminal({
        name: "spidder test --open",
        cwd: invocation.cwd,
        shellPath: this.spidderFor(invocation.cwd),
        shellArgs: args,
      });
      terminal.show();
      output(testRun, `Running ${invocation.files.join(", ")} in your browser: see the terminal.\n`);
    }
    testRun.end();
  }
}

function testId(file: vscode.Uri, name: string): string {
  return `${file.toString()}::${name}`;
}

function sameFile(cwd: string, error: RunError, item: vscode.TestItem): boolean {
  return item.uri !== undefined && path.resolve(cwd, error.file!) === item.uri.fsPath;
}

/** Test output wants \r\n. */
function output(testRun: vscode.TestRun, text: string): void {
  testRun.appendOutput(text.replace(/\r?\n/g, "\r\n"));
}

function quote(arg: string): string {
  return /^[\w./:=-]+$/.test(arg) ? arg : JSON.stringify(arg);
}
