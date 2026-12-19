// The integration tests, run inside VS Code by run.mjs on a copy of
// fixture/. Each test waits for what the extension shows, as a person would.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

import { BREAKPOINTS_SINCE } from "../../src/debug.ts";
import { olderThan, spidderVersion } from "../../src/new-app.ts";

const tests: [string, () => Promise<void>][] = [];
const test = (name: string, body: () => Promise<void>) => tests.push([name, body]);

function workspace(): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, "a workspace is open");
  return folder.uri.fsPath;
}

const file = (relative: string) => vscode.Uri.file(path.join(workspace(), relative));
const spidderOnes = (uri: vscode.Uri) => vscode.languages.getDiagnostics(uri).filter((d) => d.source === "spidder");

/** Wait until `ready()` holds, or fail after `ms` with `what`. */
async function until<T>(
  what: string,
  ready: () => T | undefined | false | Promise<T | undefined | false>,
  ms = 20_000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await ready();
    if (value) {
      return value;
    }
    if (Date.now() - start > ms) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Open `relative`, replace `from` with `to`, and save. */
async function edit(relative: string, from: string, to: string): Promise<vscode.TextEditor> {
  const editor = await vscode.window.showTextDocument(file(relative));
  const text = editor.document.getText();
  const at = text.indexOf(from);
  assert.ok(at >= 0, `${from} is in ${relative}`);
  await editor.edit((builder) =>
    builder.replace(new vscode.Range(editor.document.positionAt(at), editor.document.positionAt(at + from.length)), to),
  );
  assert.ok(await editor.document.save(), "saved");
  return editor;
}

test("a clean app shows no problems once checked", async () => {
  await vscode.window.showTextDocument(file("app/app.py"));
  // The check of a clean app clears what is there: wait for it to run once
  // by breaking and fixing the file.
  await edit("app/app.py", 'f"{count}"', 'f"{coutn}"');
  await until("the error", () => spidderOnes(file("app/app.py")).length === 1);
  await edit("app/app.py", 'f"{coutn}"', 'f"{count}"');
  await until("the error to clear", () => spidderOnes(file("app/app.py")).length === 0);
});

test("an error is underlined where it is, with its code", async () => {
  await edit("app/app.py", 'f"{count}"', 'f"{coutn}"');
  const [diagnostic] = await until("the error", () => {
    const found = spidderOnes(file("app/app.py"));
    return found.length === 1 && found;
  });
  // `    return button(f"{coutn}"`: line 8, columns 22 to 27, 1-based.
  assert.deepEqual(
    [diagnostic.range.start.line, diagnostic.range.start.character, diagnostic.range.end.character],
    [7, 21, 26],
  );
  assert.equal(diagnostic.severity, vscode.DiagnosticSeverity.Error);
  assert.equal(diagnostic.code, "unknown-name");
  assert.match(diagnostic.message, /`coutn` is not defined/);
  await edit("app/app.py", 'f"{coutn}"', 'f"{count}"');
  await until("the error to clear", () => spidderOnes(file("app/app.py")).length === 0);
});

test("a misspelling has a quick fix that writes what spidder suggests", async () => {
  const editor = await edit("app/app.py", 'f"{count}"', 'f"{coutn}"');
  const [diagnostic] = await until("the error", () => {
    const found = spidderOnes(file("app/app.py"));
    return found.length === 1 && found;
  });
  const actions = await until("the quick fix", async () => {
    const found = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      "vscode.executeCodeActionProvider",
      file("app/app.py"),
      diagnostic.range,
      vscode.CodeActionKind.QuickFix.value,
    );
    return found?.some((action) => action.title === "Change to `count`") && found;
  });
  const fix = actions.find((action) => action.title === "Change to `count`");
  assert.ok(fix?.edit, "the fix edits the file");
  assert.equal(fix.isPreferred, true);
  assert.ok(await vscode.workspace.applyEdit(fix.edit), "applied");
  assert.match(editor.document.getText(), /button\(f"\{count\}"/);
  assert.ok(await editor.document.save(), "saved");
  await until("the error to clear", () => spidderOnes(file("app/app.py")).length === 0);
});

test("an error in an imported file shows when the app is saved, at the right column after an emoji", async () => {
  await edit("app/parts/card.py", "return div(title)", 'return div("😀", coutn)');
  const [diagnostic] = await until("the error in card.py", () => {
    const found = spidderOnes(file("app/parts/card.py"));
    return found.length === 1 && found;
  });
  // `    return div("😀", coutn)`: `coutn` is the 21st character, and the
  // emoji before it is two UTF-16 code units, so it starts at 21, not 20.
  assert.equal(diagnostic.range.start.character, 21);
  assert.equal(diagnostic.range.end.character, 26);
  await edit("app/parts/card.py", 'return div("😀", coutn)', "return div(title)");
  await until("the error to clear", () => spidderOnes(file("app/parts/card.py")).length === 0);
});

/** The version of the real spidder under test, if there is one. */
function realVersion(): string | undefined {
  const real = process.env.SPIDDER_REAL;
  return real ? spidderVersion(execFileSync(real, ["--version"], { encoding: "utf8" })) : undefined;
}

/** Whether the spidder under test checks as you type: 0.14.0 or later. The stand-in is older. */
const asYouType = (() => {
  const version = realVersion();
  return version !== undefined && !olderThan(version, "0.14.0");
})();

/** Open `relative` and replace `from` with `to`, without saving. */
async function type(relative: string, from: string, to: string): Promise<vscode.TextEditor> {
  const editor = await vscode.window.showTextDocument(file(relative));
  const text = editor.document.getText();
  const at = text.indexOf(from);
  assert.ok(at >= 0, `${from} is in ${relative}`);
  await editor.edit((builder) =>
    builder.replace(new vscode.Range(editor.document.positionAt(at), editor.document.positionAt(at + from.length)), to),
  );
  return editor;
}

/** Throw away what was typed into `relative`. */
async function revert(relative: string): Promise<void> {
  await vscode.window.showTextDocument(file(relative));
  await vscode.commands.executeCommand("workbench.action.files.revert");
}

test("with spidder 0.14.0 or later, an error shows as you type, with its fix, before it is saved", async () => {
  const editor = await type("app/app.py", 'f"{count}"', 'f"{coutn}"');
  if (!asYouType) {
    // An older spidder checks when the file is saved: nothing yet.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(spidderOnes(file("app/app.py")).length, 0);
    await revert("app/app.py");
    return;
  }
  const [diagnostic] = await until("the error, unsaved", () => {
    const found = spidderOnes(file("app/app.py"));
    return found.length === 1 && found;
  });
  assert.ok(editor.document.isDirty, "still not saved");
  assert.deepEqual(
    [diagnostic.range.start.line, diagnostic.range.start.character, diagnostic.range.end.character],
    [7, 21, 26],
  );
  assert.equal(diagnostic.code, "unknown-name");
  const actions = await until("the quick fix", async () => {
    const found = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      "vscode.executeCodeActionProvider",
      file("app/app.py"),
      diagnostic.range,
      vscode.CodeActionKind.QuickFix.value,
    );
    return found?.some((action) => action.title === "Change to `count`") && found;
  });
  // One fix: the server's, not also one from a check on save.
  assert.equal(actions.filter((action) => action.title === "Change to `count`").length, 1);
  const fix = actions.find((action) => action.title === "Change to `count`");
  assert.ok(fix?.edit && (await vscode.workspace.applyEdit(fix.edit)), "applied");
  await until("the error to clear, still unsaved", () => spidderOnes(file("app/app.py")).length === 0);
  assert.ok(editor.document.isDirty, "still not saved");
  await revert("app/app.py");
});

test("with spidder 0.14.0 or later, an unsaved edit to an imported file shows in the file importing it", async () => {
  if (!asYouType) {
    return;
  }
  await vscode.window.showTextDocument(file("app/app.py"));
  await type("app/parts/card.py", "def Card", "def Panel");
  const [diagnostic] = await until("the error in app.py", () => {
    const found = spidderOnes(file("app/app.py"));
    return found.length === 1 && found;
  });
  assert.equal(diagnostic.code, "no-such-component");
  await revert("app/parts/card.py");
  await until("the error to clear", () => spidderOnes(file("app/app.py")).length === 0);
});

test("with spidder 0.16.0 or later, an unsaved edit to a file in a shared folder shows in the app", async () => {
  if (!asYouType || olderThan(realVersion() ?? "0", "0.16.0")) {
    return;
  }
  // app/pyproject.toml names ../shared in paths, and parts/card.py imports Badge from it.
  await vscode.window.showTextDocument(file("app/parts/card.py"));
  await until("card.py checked, with no problems", () => spidderOnes(file("app/parts/card.py")).length === 0);
  await type("shared/badge.py", "def Badge", "def Bdge");
  const [diagnostic] = await until("the error in card.py, unsaved", () => {
    const found = spidderOnes(file("app/parts/card.py"));
    return found.length === 1 && found;
  });
  assert.equal(diagnostic.code, "no-such-component");
  await revert("shared/badge.py");
  await until("the error to clear", () => spidderOnes(file("app/parts/card.py")).length === 0);

  // An error in the shared file itself shows once: the app's server checks it, and no other.
  await type("shared/badge.py", "span(text)", "span(txet)");
  await until("the error in badge.py, unsaved", () => spidderOnes(file("shared/badge.py")).length === 1);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(spidderOnes(file("shared/badge.py")).length, 1);
  await revert("shared/badge.py");
  await until("the error to clear", () => spidderOnes(file("shared/badge.py")).length === 0);
});

test("a Python file that is not spidder code is never checked", async () => {
  await edit("plain/other.py", "coutn = 1", "coutn = 2");
  await vscode.commands.executeCommand("spidder.check");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.deepEqual(spidderOnes(file("plain/other.py")), []);
});

test("explain shows the file's components beside it", async () => {
  await vscode.window.showTextDocument(file("app/app.py"));
  await vscode.commands.executeCommand("spidder.explain");
  const shown = await until("the explanation", () =>
    vscode.window.visibleTextEditors.find((editor) => editor.document.uri.scheme === "spidder-explain"),
  );
  const text = shown.document.getText();
  assert.match(text, /Counter/);
  assert.match(text, /App/);
});

/** What the extension keeps of each test's last run, by test id. */
type Outcomes = Map<string, { outcome: string; message?: string; line?: number }>;

async function testing(): Promise<{ items: vscode.TestItemCollection; outcomes: Outcomes }> {
  const extension = vscode.extensions.getExtension("spidder.spidder");
  assert.ok(extension, "the extension is installed");
  const api = await extension.activate();
  return { items: api.tests.controller.items, outcomes: api.tests.outcomes };
}

const TESTS = "app/tests/test_app.py";
const testId = (name: string) => `${file(TESTS).toString()}::${name}`;

test("the tests show in the Testing view, each at its def", async () => {
  const { items } = await testing();
  const fileItem = await until("the test file", () => items.get(file(TESTS).toString()));
  const found: [string, number | undefined][] = [];
  fileItem.children.forEach((child) => found.push([child.label, child.range?.start.line]));
  assert.deepEqual(found, [
    ["test_starts_at_zero", 5],
    ["test_counts_to_two", 10],
  ]);
});

test("running a file shows each result, and a failure at its line", async () => {
  const { outcomes } = await testing();
  outcomes.clear();
  await vscode.window.showTextDocument(file(TESTS));
  await vscode.commands.executeCommand("spidder.testFile");
  const failed = await until("both results", () => outcomes.size === 2 && outcomes.get(testId("test_counts_to_two")), 60_000);
  assert.equal(outcomes.get(testId("test_starts_at_zero"))?.outcome, "passed");
  assert.equal(failed.outcome, "failed");
  assert.equal(failed.message, "AssertionError: assert '1' == '2'");
  // `assert ... == "2"`: line 14, 1-based.
  assert.equal(failed.line, 13);
});

test("the ▶ beside a test runs that test alone", async () => {
  const { outcomes } = await testing();
  outcomes.clear();
  const editor = await vscode.window.showTextDocument(file(TESTS));
  editor.selection = new vscode.Selection(5, 6, 5, 6);
  await vscode.commands.executeCommand("testing.runAtCursor");
  await until("its result", () => outcomes.get(testId("test_starts_at_zero")), 60_000);
  assert.deepEqual([...outcomes.keys()], [testId("test_starts_at_zero")]);
  assert.equal(outcomes.get(testId("test_starts_at_zero"))?.outcome, "passed");
});

test("a test typed into the file shows before it is saved", async () => {
  const { items } = await testing();
  const editor = await vscode.window.showTextDocument(file(TESTS));
  const end = editor.document.lineAt(editor.document.lineCount - 1).range.end;
  await editor.edit((builder) => builder.insert(end, "\n\ndef test_typed():\n    pass\n"));
  await until("the new test", () => items.get(file(TESTS).toString())?.children.get(testId("test_typed")));
  await vscode.commands.executeCommand("workbench.action.files.revert");
  await until("it to go", () => !items.get(file(TESTS).toString())?.children.get(testId("test_typed")));
});

test("a test file that does not compile says where, at each test", async () => {
  const { outcomes } = await testing();
  outcomes.clear();
  await edit(TESTS, "def test_starts_at_zero():", "def test_starts_at_zero(:");
  await vscode.commands.executeCommand("spidder.testFile");
  const errored = await until("the error", () => outcomes.get(testId("test_counts_to_two")), 60_000);
  assert.equal(errored.outcome, "errored");
  assert.match(errored.message ?? "", /could not parse Python/);
  await edit(TESTS, "def test_starts_at_zero(:", "def test_starts_at_zero():");
});

async function preview() {
  const extension = vscode.extensions.getExtension("spidder.spidder");
  assert.ok(extension, "the extension is installed");
  return (await extension.activate()).preview;
}

const previewTab = () =>
  vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .find((tab) => tab.input instanceof vscode.TabInputWebview && tab.label.startsWith("Preview"));

test("the preview shows the app beside the code, served by a spidder dev of its own", async () => {
  const panel = await preview();
  await vscode.window.showTextDocument(file("app/app.py"));
  await vscode.commands.executeCommand("spidder.preview");
  const running = await until("the server", () => panel.current?.kind === "running" && panel.current, 30_000);
  assert.equal(running.cwd, path.join(workspace(), "app"));
  assert.equal(running.args[0], "dev");
  assert.ok(running.args.includes("--port"), running.args.join(" "));
  assert.notEqual(running.args[running.args.indexOf("--port") + 1], "8000");
  assert.equal(previewTab()?.label, "Preview: app");
  const page = await (await fetch(running.kind === "running" ? running.url : "")).text();
  assert.match(page, /<title>spidder dev<\/title>/);
  assert.match(page, /id="app"/);
  if (!process.env.SPIDDER_REAL) {
    // The stand-in prints what asks for a page: the panel's frame did.
    await until("the frame to load the app", () => panel.current?.output.includes("GET / (iframe)"));
  }
});

test("opening the preview again keeps its server", async () => {
  const panel = await preview();
  const before = panel.current;
  assert.ok(before?.kind === "running");
  await vscode.window.showTextDocument(file("app/app.py"));
  await vscode.commands.executeCommand("spidder.preview");
  assert.equal(panel.current?.pid, before.pid);
});

test("a server that stops says so in the preview, and starts again", async () => {
  const panel = await preview();
  const pid = panel.current?.pid;
  assert.ok(pid);
  process.kill(pid);
  const stopped = await until("it to stop", () => panel.current?.kind === "stopped" && panel.current);
  assert.match(stopped.kind === "stopped" ? stopped.why : "", /spidder dev stopped/);
  await vscode.window.showTextDocument(file("app/app.py"));
  await vscode.commands.executeCommand("spidder.preview");
  const again = await until("it to run again", () => panel.current?.kind === "running" && panel.current, 30_000);
  assert.notEqual(again.pid, pid);
});

test("closing the preview stops its server", async () => {
  const panel = await preview();
  const running = panel.current;
  assert.ok(running?.kind === "running");
  const tab = previewTab();
  assert.ok(tab);
  await vscode.window.tabGroups.close(tab);
  await until("the panel to go", () => panel.current === undefined);
  let answered = true;
  for (let i = 0; i < 50 && answered; i++) {
    answered = await fetch(running.url).then(
      () => true,
      () => false,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(!answered, "the server stopped");
});

async function debugging() {
  const extension = vscode.extensions.getExtension("spidder.spidder");
  assert.ok(extension, "the extension is installed");
  return (await extension.activate()).debugging;
}

/** Every `stopped` event a debug session sends, with its session. */
const stops: { session: vscode.DebugSession; threadId: number }[] = [];
vscode.debug.registerDebugAdapterTrackerFactory("*", {
  createDebugAdapterTracker: (session) => ({
    onDidSendMessage: (message: { type?: string; event?: string; body?: { threadId: number } }) => {
      if (message.type === "event" && message.event === "stopped" && message.body) {
        stops.push({ session, threadId: message.body.threadId });
      }
    },
  }),
});

/** Every debug session started, in order. */
const sessions: vscode.DebugSession[] = [];
vscode.debug.onDidStartDebugSession((session) => sessions.push(session));

/** The debug session Debug app starts, of those started after the first `after`. */
const debugSession = (after: number) =>
  until(
    "the debug session",
    () => sessions.slice(after).find((session) => session.configuration.spidderServer !== undefined),
    30_000,
  );

/** The session of the page itself, which js-debug starts under the launch. */
const pageSession = (parent: vscode.DebugSession) =>
  // As long as Debug app gives the browser to start: 60 seconds.
  until("the page's session", () => sessions.find((session) => session.parentSession === parent), 60_000);

test("Debug app serves the app and opens it under the debugger; stopping stops its server", async () => {
  assert.ok(vscode.extensions.getExtension("ms-vscode.js-debug"), "VS Code's JavaScript debugger is there");
  const running = await debugging();
  await vscode.window.showTextDocument(file("app/app.py"));
  const before = sessions.length;
  assert.equal(await vscode.commands.executeCommand("spidder.debug"), true);
  const session = await debugSession(before);
  const [server] = running.running;
  assert.ok(server, "a server runs");
  assert.match(session.configuration.type, /^(pwa-)?chrome$/);
  assert.equal(session.configuration.url, server.url);
  assert.equal(session.configuration.webRoot, path.join(workspace(), "app"));
  // The page opens under the debugger. Wait for it, as a person would:
  // stopping while js-debug is still finding and starting Chrome, which
  // took over 15 seconds on a runner, can leave that Chrome behind.
  await pageSession(session);
  await vscode.debug.stopDebugging(session);
  await until("the server to stop", () => running.running.length === 0);
  await browserClosed();
  let answered = true;
  for (let i = 0; i < 50 && answered; i++) {
    answered = await fetch(server.url).then(
      () => true,
      () => false,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(!answered, "the server stopped");
});

test("with the real spidder, a breakpoint on a lambda's line stops in the Python, with state's value", async () => {
  const real = process.env.SPIDDER_REAL;
  if (!real) {
    return; // The stand-in serves no source maps.
  }
  const version = spidderVersion(execFileSync(real, ["--version"], { encoding: "utf8" })) ?? "0.0.0";
  const runsWhereItIs = !olderThan(version, BREAKPOINTS_SINCE);
  const source = fs.readFileSync(file("app/app.py").fsPath, "utf8").split("\n");
  const line = source.findIndex((text) => text.includes("on_click=lambda"));
  assert.ok(line >= 0);
  const breakpoint = new vscode.SourceBreakpoint(new vscode.Location(file("app/app.py"), new vscode.Position(line, 0)));
  vscode.debug.addBreakpoints([breakpoint]);
  stops.length = 0;
  try {
    await vscode.window.showTextDocument(file("app/app.py"));
    const before = sessions.length;
    const started = vscode.commands.executeCommand("spidder.debug");
    const parent = await debugSession(before);
    const page = await pageSession(parent);
    await started;
    if (runsWhereItIs) {
      // The page is built with no stop: the lambda has not run yet.
      await until("the button", async () => {
        const answer = await page.customRequest("evaluate", { expression: "!!document.querySelector('button')", context: "repl" });
        return answer.result === "true";
      }, 30_000);
      assert.equal(stops.length, 0, "no stop while the page is built");
      await page.customRequest("evaluate", {
        expression: "setTimeout(() => document.querySelector('button').click())",
        context: "repl",
      });
    }
    const stop = await until("a stop", () => stops[0], 30_000);
    const { stackFrames } = await stop.session.customRequest("stackTrace", { threadId: stop.threadId });
    const [frame] = stackFrames;
    assert.equal(frame.source?.path, file("app/app.py").fsPath);
    assert.equal(frame.line, line + 1);
    if (runsWhereItIs) {
      const { scopes } = await stop.session.customRequest("scopes", { frameId: frame.id });
      let count: string | undefined;
      for (const scope of scopes) {
        const { variables } = await stop.session.customRequest("variables", { variablesReference: scope.variablesReference });
        count ??= variables.find((variable: { name: string }) => variable.name === "count")?.value;
      }
      assert.match(count ?? "", /Signal.*value: 0/);
      console.log(`    stopped at app.py:${frame.line} on the click; count shows ${count}`);
    } else {
      console.log(`    spidder ${version}: stopped at app.py:${frame.line} as the page was built`);
    }
    await stop.session.customRequest("continue", { threadId: stop.threadId });

    // A file in a folder of the app: found there, when the page is built again.
    vscode.debug.removeBreakpoints([breakpoint]);
    const card = file("app/parts/card.py");
    const cardLine = fs.readFileSync(card.fsPath, "utf8").split("\n").findIndex((text) => text.includes("return div("));
    assert.ok(cardLine >= 0);
    const inCard = new vscode.SourceBreakpoint(new vscode.Location(card, new vscode.Position(cardLine, 0)));
    vscode.debug.addBreakpoints([inCard]);
    try {
      stops.length = 0;
      await page.customRequest("evaluate", { expression: "setTimeout(() => location.reload())", context: "repl" });
      const again = await until("a stop in parts/card.py", () => stops[0], 30_000);
      const [cardFrame] = (await again.session.customRequest("stackTrace", { threadId: again.threadId })).stackFrames;
      assert.equal(cardFrame.source?.path, card.fsPath);
      assert.equal(cardFrame.line, cardLine + 1);
      console.log(`    stopped at parts/card.py:${cardFrame.line} as the page was built again`);
      await again.session.customRequest("continue", { threadId: again.threadId });
    } finally {
      vscode.debug.removeBreakpoints([inCard]);
    }
    await vscode.debug.stopDebugging(parent);
    const running = await debugging();
    await until("the server to stop", () => running.running.length === 0);
    await browserClosed();
  } finally {
    vscode.debug.removeBreakpoints([breakpoint]);
  }
});

/**
 * Wait until the browser of the last debug session has closed. It holds a
 * lock in the debugger's profile until it has; a launch that finds the lock
 * asks whether to debug anyway, and in tests that question is refused, so
 * the next session would not start. The lock is a symlink to nowhere, so it
 * is looked at, not followed.
 */
async function browserClosed(): Promise<void> {
  const user = process.env.SPIDDER_TEST_USER_DATA;
  if (!user) {
    return;
  }
  const storage = path.join(user, "User", "workspaceStorage");
  const locks = () =>
    (fs.existsSync(storage) ? fs.readdirSync(storage) : [])
      .map((folder) => path.join(storage, folder, "ms-vscode.js-debug", ".profile", "SingletonLock"))
      .filter((lock) => {
        try {
          fs.lstatSync(lock);
          return true;
        } catch {
          return false;
        }
      });
  // On GitHub's runners Chrome either closed at once (0.0s) or was still
  // there after 90 seconds, so this waits 30. When it times out, it says
  // who holds the lock, so a failure shows a running Chrome from a stale lock.
  const started = Date.now();
  const seconds = () => ((Date.now() - started) / 1000).toFixed(1);
  try {
    await until("the debugger's browser to close", () => locks().length === 0, 30_000);
  } catch (error) {
    console.log(`  (the debugger's browser was still open after ${seconds()}s)`);
    for (const lock of locks()) {
      // Chrome's lock points at "hostname-pid".
      let target = "?";
      let alive = "?";
      try {
        target = fs.readlinkSync(lock);
        const pid = Number(target.slice(target.lastIndexOf("-") + 1));
        try {
          process.kill(pid, 0);
          alive = "running";
        } catch {
          alive = "not running: a stale lock";
        }
      } catch (problem) {
        target = String(problem);
      }
      console.log(`  (lock ${lock} -> ${target}, ${alive})`);
    }
    try {
      const ps = execFileSync("ps", ["-eo", "pid,ppid,etimes,stat,args"], { encoding: "utf8" });
      for (const line of ps.split("\n").filter((l) => /chrom/i.test(l) && !/crashpad|zygote|--type=/.test(l))) {
        console.log(`  (process ${line.trim().slice(0, 300)})`);
      }
    } catch (problem) {
      console.log(`  (ps failed: ${String(problem)})`);
    }
    throw error;
  }
  console.log(`  (the debugger's browser closed in ${seconds()}s)`);
}

async function start() {
  const extension = vscode.extensions.getExtension("spidder.spidder");
  assert.ok(extension, "the extension is installed");
  return (await extension.activate()).start;
}

async function closePreview(): Promise<void> {
  const tab = previewTab();
  if (tab) {
    await vscode.window.tabGroups.close(tab);
  }
  const panel = await preview();
  await until("the preview to close", () => panel.current === undefined);
}

test("New app makes an app with spidder new, and opens it with its preview", async () => {
  const made = await (await start()).newApp(vscode.Uri.file(workspace()), "made-app");
  const folder = path.join(workspace(), "made-app");
  assert.equal(made, folder);
  assert.ok(fs.existsSync(path.join(folder, "app.py")));
  assert.ok(fs.existsSync(path.join(folder, "pyproject.toml")));
  assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, path.join(folder, "app.py"));
  const panel = await preview();
  const running = await until("its preview", () => panel.current?.kind === "running" && panel.current, 30_000);
  assert.equal(running.cwd, folder);
  assert.equal(previewTab()?.label, "Preview: made-app");
  assert.match(await (await fetch(running.kind === "running" ? running.url : "")).text(), /id="app"/);
  await closePreview();
});

test("New app will not take a name that is not a project's, or a folder in use", async () => {
  const making = await start();
  assert.equal(await making.newApp(vscode.Uri.file(workspace()), "bad name!"), undefined);
  assert.ok(!fs.existsSync(path.join(workspace(), "bad name!")));
  const before = fs.readdirSync(path.join(workspace(), "app")).sort();
  assert.equal(await making.newApp(vscode.Uri.file(workspace()), "app"), undefined);
  assert.deepEqual(fs.readdirSync(path.join(workspace(), "app")).sort(), before);
});

test("an app made for another window opens there, with its preview", async () => {
  // As when New app opens the folder: the window that opens it starts the
  // extension, which finds the app it was to open.
  const making = await start();
  const entry = path.join(workspace(), "app.py");
  fs.writeFileSync(entry, 'from spidder import component, h1\n\n\n@component\ndef App():\n    return h1("hi")\n');
  try {
    await making.remember(path.join(workspace(), "elsewhere"));
    await making.openJustMade();
    const panel = await preview();
    assert.equal(panel.current, undefined, "not this window's app: nothing opens");
    await making.remember(workspace());
    await making.openJustMade();
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, entry);
    await until("its preview", () => panel.current?.kind === "running" && panel.current.cwd === workspace(), 30_000);
    await closePreview();
    // Once only.
    await making.openJustMade();
    assert.equal(panel.current, undefined);
  } finally {
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    fs.rmSync(entry);
  }
});

test("Check spidder is installed says its version", async () => {
  const version = await (await start()).checkInstall();
  assert.match(version ?? "", /^\d+\.\d+\.\d+/);
});

test("Get started opens the walkthrough", async () => {
  await vscode.commands.executeCommand("spidder.start");
  await until("the walkthrough", () =>
    vscode.window.tabGroups.all.flatMap((group) => group.tabs).find((tab) => /Welcome|Walkthrough/i.test(tab.label)),
  );
  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
});

/** The lenses above `relative`, once spidder explain has given them. */
async function lensesOf(relative: string, ready: (lenses: vscode.CodeLens[]) => boolean = (l) => l.length > 0) {
  const uri = file(relative);
  return until(`the lenses of ${relative}`, async () => {
    const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider", uri);
    const ours = lenses.filter((lens) => lens.command?.title);
    return ready(ours) && ours;
  }, 30_000);
}

const titled = (lenses: vscode.CodeLens[]) => lenses.map((lens) => [lens.range.start.line, lens.command?.title]);

test("above each component and value, what it updates", async () => {
  await vscode.window.showTextDocument(file("app/app.py"));
  const lenses = await lensesOf("app/app.py");
  assert.deepEqual(titled(lenses), [
    // Above `@component`, and above the line that makes the value.
    [4, "Counter: 1 live value · 1 wire · 1 node built once"],
    [6, "count → text in <button>"],
    [10, "App: No live values: built once, never written again"],
  ]);
  // Clicking it shows the places it writes: `button(` on line 8.
  const count = lenses[1].command!;
  assert.equal(count.command, "spidder.showWires");
  const places = count.arguments![2] as vscode.Location[];
  assert.deepEqual(
    places.map((place) => [place.range.start.line, place.range.start.character, place.range.end.character]),
    [[7, 11, 17]],
  );
  await vscode.commands.executeCommand(count.command, ...count.arguments!);
  await vscode.commands.executeCommand("closeReferenceSearch");
  // A prop, in another file.
  await vscode.window.showTextDocument(file("app/parts/card.py"));
  assert.deepEqual(titled(await lensesOf("app/parts/card.py")), [
    [4, "Card: 1 live value · 1 wire · 1 node built once"],
    // A prop, above the `def` that takes it.
    [5, "title → text in <div>"],
    [9, "Tag: No live values: built once, never written again"],
  ]);
});

test("while the file is edited, each line follows its text", async () => {
  const editor = await vscode.window.showTextDocument(file("app/app.py"));
  await editor.edit((builder) => builder.insert(new vscode.Position(0, 0), "# one\n# two\n"));
  const moved = await lensesOf("app/app.py", (lenses) => lenses[0]?.range.start.line === 6);
  assert.deepEqual(titled(moved).map(([line]) => line), [6, 8, 12]);
  await vscode.commands.executeCommand("workbench.action.files.revert");
  await lensesOf("app/app.py", (lenses) => lenses[0]?.range.start.line === 4);
});

test("a file that does not compile keeps the lines it had", async () => {
  const extension = vscode.extensions.getExtension("spidder.spidder")!;
  const lenses = (await extension.activate()).lenses;
  const app = path.join(workspace(), "app", "app.py");
  const before = lenses.reportOf(app);
  assert.ok(before);
  await edit("app/app.py", 'f"{count}"', 'f"{coutn}"');
  // The check runs too; give explain the same time to answer.
  await until("the error", () => spidderOnes(file("app/app.py")).length > 0, 30_000);
  assert.equal(lenses.reportOf(app), before);
  assert.equal(titled(await lensesOf("app/app.py"))[1][1], "count → text in <button>");
  await edit("app/app.py", 'f"{coutn}"', 'f"{count}"');
  await until("the error to go", () => spidderOnes(file("app/app.py")).length === 0, 30_000);
});

test("no lines in a test file, or when the setting is off", async () => {
  await vscode.window.showTextDocument(file("app/tests/test_app.py"));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const inTests = await vscode.commands.executeCommand<vscode.CodeLens[]>(
    "vscode.executeCodeLensProvider",
    file("app/tests/test_app.py"),
  );
  assert.deepEqual(inTests.filter((lens) => lens.command?.title.includes("→")), []);
  const settings = vscode.workspace.getConfiguration("spidder");
  await settings.update("codeLens", false, vscode.ConfigurationTarget.Workspace);
  try {
    await vscode.window.showTextDocument(file("app/app.py"));
    const off = await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider", file("app/app.py"));
    assert.deepEqual(off.filter((lens) => lens.command?.title), []);
  } finally {
    await settings.update("codeLens", undefined, vscode.ConfigurationTarget.Workspace);
  }
  await lensesOf("app/app.py");
});

test("className completes Tailwind classes, with colours and CSS, and shows CSS on hover", async () => {
  const editor = await edit("app/app.py", 'button(f"{count}",', 'button(f"{count}", className="p-4 bg-re", title="bg-",');
  const text = editor.document.getText();
  const at = editor.document.positionAt(text.indexOf('bg-re"') + "bg-re".length);
  const started = Date.now();
  const list = await vscode.commands.executeCommand<vscode.CompletionList>(
    "vscode.executeCompletionItemProvider",
    editor.document.uri,
    at,
    undefined,
    0,
  );
  const took = Date.now() - started;
  const red = list.items.find((item) => item.label === "bg-red-500");
  assert.ok(red, `bg-red-500 among ${list.items.length} items (${took} ms)`);
  assert.equal(red.kind, vscode.CompletionItemKind.Color);
  assert.equal(red.documentation, "#fb2c36");
  // It replaces what was typed of the class, and nothing before it.
  const range = red.range instanceof vscode.Range ? red.range : red.range?.replacing;
  assert.equal(editor.document.getText(range), "bg-re");
  // Only the best of the 24,000, so it asks again as more is typed.
  assert.ok(list.items.length <= 1000 + 400, `${list.items.length} items`);
  const fresh = await vscode.commands.executeCommand<vscode.CompletionList>(
    "vscode.executeCompletionItemProvider",
    editor.document.uri,
    editor.document.positionAt(text.indexOf('className="') + 'className="'.length),
  );
  assert.ok(fresh.isIncomplete, "more as more is typed");
  assert.ok(fresh.items.some((item) => item.label === "hover:"), "the variants too");
  // Resolved, a class shows its CSS.
  const resolved = await vscode.commands.executeCommand<vscode.CompletionList>(
    "vscode.executeCompletionItemProvider",
    editor.document.uri,
    editor.document.positionAt(text.indexOf("p-4") + 3),
    undefined,
    1_000_000,
  );
  const padding = resolved.items.find((item) => item.label === "p-4");
  assert.match(String((padding?.documentation as vscode.MarkdownString)?.value), /padding: calc\(var\(--spacing\) \* 4\)/);
  // Not in another string.
  const elsewhere = await vscode.commands.executeCommand<vscode.CompletionList>(
    "vscode.executeCompletionItemProvider",
    editor.document.uri,
    editor.document.positionAt(text.indexOf('bg-",') + 3),
  );
  assert.ok(!elsewhere.items.some((item) => item.label === "bg-red-500"), "no classes in title=");
  const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
    "vscode.executeHoverProvider",
    editor.document.uri,
    editor.document.positionAt(text.indexOf("p-4") + 1),
  );
  const shown = hovers.flatMap((hover) => hover.contents.map((part) => (typeof part === "string" ? part : part.value)));
  assert.ok(shown.some((part) => part.includes(".p-4 {")), shown.join("\n"));
  await edit("app/app.py", 'button(f"{count}", className="p-4 bg-re", title="bg-",', 'button(f"{count}",');
});

test("the commands are there", async () => {
  const commands = await vscode.commands.getCommands(true);
  for (const name of ["spidder.newApp", "spidder.start", "spidder.checkInstall", "spidder.check", "spidder.dev", "spidder.build", "spidder.explain", "spidder.preview", "spidder.debug", "spidder.test", "spidder.testFile"]) {
    assert.ok(commands.includes(name), name);
  }
});

export async function run(): Promise<void> {
  const failed: string[] = [];
  for (const [name, body] of tests) {
    try {
      await body();
      console.log(`  ✔ ${name}`);
    } catch (error) {
      failed.push(name);
      console.log(`  ✖ ${name}\n    ${error instanceof Error ? (error.stack ?? error.message) : error}`);
    }
  }
  console.log(`${tests.length - failed.length} of ${tests.length} passed (spidder: ${process.env.SPIDDER_REAL || "stand-in"})`);
  if (failed.length > 0) {
    throw new Error(`${failed.length} failed`);
  }
}
