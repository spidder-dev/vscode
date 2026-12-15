import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";

import { findSpidder } from "../../src/command.ts";
import { fixFor, NotAReport, parseReport, place, summary, utf16Column } from "../../src/problems.ts";

// Real output of `spidder check --json` for the README's example app.
const OUTPUT =
  '{"version":1,"files":["app.py","parts.py"],"problems":[' +
  '{"severity":"error","file":"app.py","line":7,"column":22,"end_line":7,"end_column":27,"code":"unknown-name","message":"`coutn` is not defined in this component","suggestion":"count"},' +
  '{"severity":"error","file":"parts.py","line":4,"column":16,"end_line":4,"end_column":20,"code":"unsupported-expr","message":"unsupported expression in a view: a generator expression (use a list comprehension)","suggestion":null}]}';

test("a report is read, and anything else is refused", () => {
  const report = parseReport(OUTPUT);
  assert.deepEqual(report.files, ["app.py", "parts.py"]);
  assert.equal(report.problems[0].code, "unknown-name");
  // What an older spidder prints when it takes `check` for a file name.
  assert.throws(() => parseReport(""), NotAReport);
  assert.throws(() => parseReport('{"version":2,"files":[],"problems":[]}'), NotAReport);
  assert.throws(() => parseReport('{"version":1}'), NotAReport);
});

test("columns become UTF-16, which differs after an emoji", () => {
  assert.equal(utf16Column("abc", 1), 0);
  assert.equal(utf16Column("abc", 3), 2);
  assert.equal(utf16Column('p("é", Buton)', 8), 7);
  // The emoji is one character to spidder and two code units to VS Code.
  assert.equal(utf16Column('p("😀", Buton)', 8), 8);
  // At and past the end of the line.
  assert.equal(utf16Column("ab", 3), 2);
  assert.equal(utf16Column("ab", 5), 4);
});

test("problems are placed in their files, 0-based", () => {
  const cwd = path.resolve("/work/app");
  const lines = (file: string) =>
    file === path.join(cwd, "app.py")
      ? ["", "", "", "", "", "", '    return button(f"{coutn}", on_click=lambda: set_count(count + 1))']
      : file === path.join(cwd, "parts.py")
        ? ["", "", "", "    return sum(item for item in items)"]
        : undefined;
  const placed = place(parseReport(OUTPUT), cwd, path.join(cwd, "app.py"), lines);
  assert.deepEqual(placed[0], {
    file: path.join(cwd, "app.py"),
    severity: "error",
    start: { line: 6, character: 21 },
    end: { line: 6, character: 26 },
    code: "unknown-name",
    message: "`coutn` is not defined in this component",
    suggestion: "count",
    word: "coutn",
  });
  assert.deepEqual(placed[1].start, { line: 3, character: 15 });
  assert.equal(placed[1].suggestion, null);
  assert.equal(summary(placed), "2 errors");
});

test("a problem with no file goes on the entry, and one with no place on line 1", () => {
  const cwd = path.resolve("/work/app");
  const report = parseReport(
    '{"version":1,"files":["app.py"],"problems":[{"severity":"error","file":null,"line":null,"column":null,"end_line":null,"end_column":null,"code":"circular-import","message":"circular import: a.py → b.py"}]}',
  );
  const placed = place(report, cwd, path.join(cwd, "app.py"), () => ["from a import X"]);
  assert.equal(placed[0].file, path.join(cwd, "app.py"));
  assert.deepEqual([placed[0].start, placed[0].end], [{ line: 0, character: 0 }, { line: 0, character: 15 }]);
  // A file that cannot be read (the built-in component library) is left out.
  assert.deepEqual(place(parseReport(OUTPUT), cwd, "", () => undefined), []);
});

test("a fix is what spidder suggested, while the text is still what it checked", () => {
  const cwd = path.resolve("/work/app");
  const app = path.join(cwd, "app.py");
  const lines = () => ["", "", "", "", "", "", '    return button(f"{coutn}", on_click=lambda: set_count(count + 1))'];
  const placed = place(parseReport(OUTPUT), cwd, app, lines);
  const start = { line: 6, character: 21 };
  const end = { line: 6, character: 26 };
  const message = "`coutn` is not defined in this component";
  assert.equal(fixFor(placed, app, start, end, message, "coutn"), "count");
  // Edited since the check: replacing the span would replace other text.
  assert.equal(fixFor(placed, app, start, end, message, "coutnt"), undefined);
  // Another file, place or message is another problem.
  assert.equal(fixFor(placed, path.join(cwd, "other.py"), start, end, message, "coutn"), undefined);
  assert.equal(fixFor(placed, app, { line: 6, character: 20 }, end, message, "coutn"), undefined);
  assert.equal(fixFor(placed, app, start, end, "something else", "coutn"), undefined);
  // A problem spidder suggested nothing for, or a spidder older than 0.13.0.
  const older = place(
    parseReport(OUTPUT.replace(',"suggestion":"count"', "")),
    cwd,
    app,
    lines,
  );
  assert.equal(older[0].suggestion, null);
  assert.equal(fixFor(older, app, start, end, message, "coutn"), undefined);
});

test("the summary counts both kinds", () => {
  assert.equal(summary([]), "no problems");
  assert.equal(summary([{ severity: "warning" }]), "1 warning");
  assert.equal(summary([{ severity: "error" }, { severity: "warning" }, { severity: "warning" }]), "1 error, 2 warnings");
});

test("spidder is found in the project's environment before the PATH", () => {
  const work = path.resolve("/work");
  const bin = process.platform === "win32" ? path.join("Scripts", "spidder.exe") : path.join("bin", "spidder");
  const found = new Set([path.join(work, ".venv", bin)]);
  const exists = (file: string) => found.has(file);
  // From a sub-folder, up to the workspace.
  assert.equal(findSpidder(path.join(work, "shop"), work, "", exists), path.join(work, ".venv", bin));
  // And above it: the quick start's .venv is in the folder of your projects,
  // and you may open just one project.
  assert.equal(findSpidder(path.join(work, "shop"), path.join(work, "shop"), "", exists), path.join(work, ".venv", bin));
  // The nearest wins.
  found.add(path.join(work, "shop", "venv", bin));
  assert.equal(findSpidder(path.join(work, "shop", "pages"), work, "", exists), path.join(work, "shop", "venv", bin));
  found.delete(path.join(work, "shop", "venv", bin));
  // A setting wins, relative to the workspace.
  assert.equal(findSpidder(work, work, "tools/spidder", exists), path.join(work, "tools", "spidder"));
  // Nothing found: the PATH.
  assert.equal(findSpidder(path.resolve("/elsewhere"), path.resolve("/elsewhere"), "", exists), "spidder");
});
