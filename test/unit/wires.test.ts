import assert from "node:assert/strict";
import { test } from "node:test";

import {
  componentTitle,
  followLine,
  noJsonOption,
  NotExplained,
  parseExplained,
  valueTitle,
  valueTooltip,
  type Value,
} from "../../src/wires.ts";

// Real output of `spidder explain app.py --json` for the integration tests' app.
const OUTPUT =
  '{"version":1,"file":"app.py","components":[{"name":"Counter","line":6,"column":5,"values":[{"name":"count","kind":"state","detail":null,"line":7,"column":5,"handler_reads":1,"wires":[{"target":"text in <button>","line":8,"column":12,"context":null}]}],"static_elements":1,"static_texts":0},{"name":"App","line":12,"column":5,"values":[],"static_elements":1,"static_texts":0}],"totals":{"components":2,"values":1,"wires":1,"static_elements":2,"static_texts":0}}';

const value = (overrides: Partial<Value>): Value => ({
  name: "count",
  kind: "state",
  detail: null,
  line: 7,
  column: 5,
  handler_reads: 0,
  wires: [],
  ...overrides,
});
const wire = (target: string, line: number | null = 8, context: string | null = null) => ({
  target,
  line,
  column: 12,
  context,
});

test("a report is read, and anything else is refused", () => {
  const report = parseExplained(OUTPUT);
  assert.deepEqual(
    report.components.map((c) => c.name),
    ["Counter", "App"],
  );
  assert.throws(() => parseExplained("Counter (line 6)\n"), NotExplained);
  assert.throws(() => parseExplained('{"version":2,"components":[]}'), NotExplained);
});

test("a spidder with no explain --json is told apart from a file that does not compile", () => {
  assert.ok(noJsonOption(2, "error: explain takes at most one component file\nusage: ..."));
  assert.ok(!noJsonOption(1, "error: `coutn` is not defined in this component"));
});

test("a component says what can change in it", () => {
  const [counter, app] = parseExplained(OUTPUT).components;
  assert.equal(componentTitle(counter), "1 live value · 1 wire · 1 node built once");
  assert.equal(componentTitle(app), "No live values: built once, never written again");
});

test("a value says what it writes", () => {
  assert.equal(valueTitle(value({ wires: [wire("text in <button>")] })), "count → text in <button>");
  assert.equal(
    valueTitle(value({ name: "items", wires: [wire("text in <h1>"), wire("whether <p> or <ul> shows"), wire("which rows the list in <ul> has")] })),
    "items → 3 places: text in <h1>, whether <p> or <ul> shows, which rows the list in <ul> has",
  );
  // The same target twice is named once, with how many.
  assert.equal(valueTitle(value({ wires: [wire("class of <li>"), wire("class of <li>", 9)] })), "count → 2 places: class of <li> ×2");
  // A long list is cut short.
  const many = Array.from({ length: 8 }, (_, i) => wire(`prop \`p${i}\` of SomeComponent`));
  const title = valueTitle(value({ wires: many }));
  assert.ok(title.startsWith("count → 8 places: prop `p0` of SomeComponent, ") && title.endsWith(", …"), title);
  assert.ok(title.length <= 104, title);
});

test("a value that writes nothing says why", () => {
  assert.equal(valueTitle(value({ handler_reads: 2 })), "count: not on the page, only event handlers read it");
  assert.equal(valueTitle(value({ kind: "prop", name: "title" })), "title: not used");
  assert.equal(valueTitle(value({})), "count: never read");
});

test("the tooltip lists each wire, with where and when", () => {
  const tooltip = valueTooltip(value({ handler_reads: 1, wires: [wire("text in <span>", 12, "in each row"), wire("text", null)] }));
  assert.match(tooltip, /^→ text in <span>, line 12 \(in each row\)\n→ text\n/);
  assert.match(tooltip, /Read by 1 event handler/);
});

test("a line follows its text while the file is edited", () => {
  const explained = ["a", "    count, set_count = state(0)", "b", "    return p(count)"];
  // Unchanged.
  assert.equal(followLine(explained, explained, 1), 1);
  // Two lines added above.
  const added = ["x", "y", ...explained];
  assert.equal(followLine(explained, added, 1), 3);
  assert.equal(followLine(explained, added, 3), 5);
  // A line removed above.
  assert.equal(followLine(explained, explained.slice(1), 1), 0);
  // The line itself changed: no place.
  assert.equal(followLine(explained, ["a", "    total, set_total = state(0)", "b"], 1), undefined);
  // Out of reach.
  assert.equal(followLine(explained, [...Array(300).fill(""), ...explained], 1, 200), undefined);
});
