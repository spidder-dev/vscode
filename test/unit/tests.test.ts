import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";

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
} from "../../src/tests.ts";

test("test files are named as spidder test finds them", () => {
  assert.ok(isTestFileName("/a/tests/test_cart.py"));
  assert.ok(isTestFileName("cart_test.py"));
  assert.ok(!isTestFileName("cart.py"));
  assert.ok(!isTestFileName("test_cart.txt"));
  assert.ok(!isTestFileName("contest.py"));
});

test("a test file imports spidder.testing", () => {
  assert.ok(importsTesting("from spidder.testing import click, render\n"));
  assert.ok(importsTesting("import os\nimport spidder.testing\n"));
  assert.ok(!importsTesting("from spidder import component\nimport pytest\n"));
  assert.ok(!importsTesting("# from spidder.testing import render\n"));
});

test("tests are the top-level functions named test_", () => {
  const source = [
    "from spidder.testing import render",
    "",
    "def add(screen):",
    "    pass",
    "",
    "def test_counts():",
    "    def test_inner():",
    "        pass",
    "",
    "def  test_spaced (): pass",
    "class TestThing:",
    "    def test_method(self): pass",
  ].join("\r\n");
  assert.deepEqual(findTests(source), [
    { name: "test_counts", line: 5, start: 4, end: 15 },
    { name: "test_spaced", line: 9, start: 5, end: 16 },
  ]);
});

test("tests run from the project's folder, else beside the file", () => {
  const root = path.resolve("/work/shop");
  const exists = (file: string) => file === path.join(root, "pyproject.toml");
  assert.equal(testRoot(path.join(root, "tests/test_cart.py"), exists), root);
  assert.equal(testRoot(path.resolve("/else/test_x.py"), exists), path.resolve("/else"));
});

test("arguments run whole files, or the tests named", () => {
  assert.deepEqual(testArgs(["tests/test_a.py"]), ["test", "--json", "tests/test_a.py"]);
  assert.deepEqual(testArgs(["tests/test_a.py", "test_b.py"], ["test_one", "test_two"]), [
    "test",
    "--json",
    "tests/test_a.py",
    "test_b.py",
    "-k",
    "test_one or test_two",
  ]);
  assert.deepEqual(testArgs([], []), ["test", "--json"]);
});

test("results are read from spidder test --json", () => {
  // As spidder 0.12.0 prints it.
  const stdout =
    '{"browser": "Chrome (headless)", "passed": 1, "failed": 1, "seconds": 0.54, "tests": [' +
    '{"file": "tests/test_counter.py", "name": "test_starts_at_zero", "outcome": "passed", "ms": 4.1}, ' +
    '{"file": "tests/test_counter.py", "name": "test_fails", "outcome": "failed", "ms": 2.3, "error": "AssertionError", ' +
    '"message": "assert \'Click me\' == \'nope\'", "line": 21, "code": "assert x == \\"nope\\""}]}\n';
  const report = parseResults(stdout);
  assert.equal(report.browser, "Chrome (headless)");
  assert.equal(report.tests.length, 2);
  assert.equal(report.tests[1].line, 21);
  assert.equal(
    describeFailure(report.tests[1]),
    "FAILED tests/test_counter.py::test_fails\ntests/test_counter.py:21\n    assert x == \"nope\"\nAssertionError: assert 'Click me' == 'nope'",
  );
  assert.throws(() => parseResults("no tests found"), NotTestResults);
  assert.throws(() => parseResults('{"files": []}'), NotTestResults);
});

test("a test file that does not compile says where", () => {
  const stderr = [
    "error: could not parse Python: Expected a parameter or the end of the parameter list",
    "  --> tests/test_bad.py:2:14",
    "  |",
    "2 | def test_bad(:",
    "  |              ^",
    "error: a test file did not compile, so no test ran",
  ].join("\n");
  assert.deepEqual(runErrors(stderr), [
    {
      message: "could not parse Python: Expected a parameter or the end of the parameter list",
      file: "tests/test_bad.py",
      line: 2,
      column: 14,
    },
  ]);
  assert.deepEqual(runErrors("error: no browser found\n"), [{ message: "no browser found" }]);
});
