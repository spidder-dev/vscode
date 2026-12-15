// Above each component and each of its values, what the value writes when it
// changes: `spidder explain --json`, run when a component file is opened or
// saved. While the file is edited, each line follows the text it was above.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

import { findApp, importsSpidder } from "./app.ts";
import { NotFound, run } from "./command.ts";
import { isTestFileName } from "./tests.ts";
import {
  componentTitle,
  followLine,
  noJsonOption,
  NotExplained,
  parseExplained,
  valueTitle,
  valueTooltip,
  type Explained,
  type Value,
} from "./wires.ts";

/** The last report of one file, and the file as it was then. */
interface Known {
  report: Explained;
  lines: string[];
}

export class Lenses implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;
  /** By file path. */
  private readonly known = new Map<string, Known>();
  /** Files being explained now, and whether to explain again after. */
  private readonly running = new Map<string, { again: boolean }>();
  /** spidders that have no `explain --json`, told about once. */
  private readonly tooOld = new Set<string>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly log: vscode.OutputChannel;
  private readonly spidderFor: (folder: string) => string;

  constructor(log: vscode.OutputChannel, spidderFor: (folder: string) => string) {
    this.log = log;
    this.spidderFor = spidderFor;
    this.disposables.push(
      vscode.languages.registerCodeLensProvider({ language: "python", scheme: "file" }, this),
      vscode.commands.registerCommand("spidder.showWires", (uri: vscode.Uri, at: vscode.Position, places: vscode.Location[]) =>
        vscode.commands.executeCommand("editor.action.showReferences", uri, at, places),
      ),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (this.wanted(document)) {
          this.explain(document.fileName);
        }
      }),
      vscode.workspace.onDidCloseTextDocument((document) => this.known.delete(document.fileName)),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("spidder")) {
          this.tooOld.clear();
          this.changed.fire();
        }
      }),
      this.changed,
    );
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  /** What the lenses of `file` were made from, for the tests. */
  reportOf(file: string): Explained | undefined {
    return this.known.get(file)?.report;
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!this.wanted(document)) {
      return [];
    }
    const known = this.known.get(document.fileName);
    if (!known) {
      this.explain(document.fileName);
      return [];
    }
    // Edited since, or saved and not explained again yet: follow the text.
    const now = document.getText().split(/\r?\n/);
    const here = (line: number | null) => (line === null ? undefined : followLine(known.lines, now, line - 1));
    const lenses: vscode.CodeLens[] = [];
    for (const component of known.report.components) {
      let line = here(component.line);
      if (line === undefined) {
        continue;
      }
      // Above its decorators, not between them and the `def`.
      while (line > 0 && now[line - 1].trimStart().startsWith("@")) {
        line -= 1;
      }
      lenses.push(
        new vscode.CodeLens(new vscode.Range(line, 0, line, 0), {
          title: `${component.name}: ${componentTitle(component)}`,
          tooltip: "What can change in this component: spidder explain",
          command: "spidder.explain",
        }),
      );
      for (const value of component.values) {
        const at = here(value.line);
        if (at !== undefined) {
          lenses.push(this.valueLens(document, value, at, here));
        }
      }
    }
    return lenses;
  }

  private valueLens(
    document: vscode.TextDocument,
    value: Value,
    line: number,
    here: (line: number | null) => number | undefined,
  ): vscode.CodeLens {
    const range = new vscode.Range(line, 0, line, 0);
    const title = valueTitle(value);
    const places: vscode.Location[] = [];
    for (const wire of value.wires) {
      const at = here(wire.line);
      if (at !== undefined) {
        const start = new vscode.Position(at, Math.max(0, (wire.column ?? 1) - 1));
        const word = document.getWordRangeAtPosition(start) ?? new vscode.Range(start, start);
        places.push(new vscode.Location(document.uri, word));
      }
    }
    if (places.length === 0) {
      return new vscode.CodeLens(range, { title, tooltip: valueTooltip(value), command: "" });
    }
    const column = Math.max(0, (value.column ?? 1) - 1);
    return new vscode.CodeLens(range, {
      title,
      tooltip: `${valueTooltip(value)}\nClick to see each place.`,
      command: "spidder.showWires",
      arguments: [document.uri, new vscode.Position(line, column), places],
    });
  }

  /** Whether `document` gets lenses: a component file of a spidder app, not a test. */
  private wanted(document: vscode.TextDocument): boolean {
    if (document.languageId !== "python" || document.uri.scheme !== "file") {
      return false;
    }
    if (!vscode.workspace.getConfiguration("spidder", document.uri).get<boolean>("codeLens", true)) {
      return false;
    }
    if (isTestFileName(document.fileName)) {
      return false;
    }
    const text = document.getText();
    if (!/^[ \t]*@component\b/m.test(text)) {
      return false;
    }
    return findApp(document.fileName) !== undefined || importsSpidder(text);
  }

  /** Run `spidder explain --json` on `file` as saved, then show what it says. */
  private async explain(file: string): Promise<void> {
    const busy = this.running.get(file);
    if (busy) {
      busy.again = true;
      return;
    }
    this.running.set(file, { again: false });
    try {
      const cwd = findApp(file)?.root ?? path.dirname(file);
      const spidder = this.spidderFor(cwd);
      if (this.tooOld.has(spidder)) {
        return;
      }
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      const ran = await run(spidder, ["explain", "--json", path.relative(cwd, file)], cwd);
      if (ran.status === 0) {
        this.known.set(file, { report: parseExplained(ran.stdout), lines });
        this.changed.fire();
      } else if (noJsonOption(ran.status, ran.stderr)) {
        this.tooOld.add(spidder);
        this.log.appendLine(
          `explain: ${spidder} has no \`explain --json\`, which shows above each value what it updates. It needs spidder 0.13.0 or later: pip install -U spidder.`,
        );
      }
      // A file that does not compile keeps the lines from when it last
      // did: the check shows what is wrong.
    } catch (error) {
      if (!(error instanceof NotFound) && !(error instanceof NotExplained)) {
        this.log.appendLine(`explain: ${error}`);
      } else if (error instanceof NotExplained) {
        this.log.appendLine(`explain: spidder explain --json printed something else (${error.message})`);
      }
    } finally {
      const again = this.running.get(file)?.again;
      this.running.delete(file);
      if (again) {
        this.explain(file);
      }
    }
  }
}
