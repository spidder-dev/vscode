// Finding spidder tests in Python files, and reading what `spidder test
// --json` reports about them.
//
// Nothing here imports `vscode`, so it is tested with plain Node.

import * as fs from "node:fs";
import * as path from "node:path";

/** A test file's name, as `spidder test` looks for: `test_*.py` or `*_test.py`. */
export function isTestFileName(file: string): boolean {
  const name = path.basename(file);
  return name.endsWith(".py") && (name.startsWith("test_") || name.endsWith("_test.py"));
}

/** Whether Python source imports `spidder.testing`, which makes a test file one of spidder's. */
export function importsTesting(source: string): boolean {
  return /^[ \t]*(from[ \t]+spidder\.testing[ \t]+import\b|import[ \t]+spidder\.testing\b)/m.test(source);
}

/** A `def test_...():` at the top of a test file. */
export interface FoundTest {
  name: string;
  /** 0-based line of its `def`. */
  line: number;
  /** 0-based characters of its name on that line. */
  start: number;
  end: number;
}

/** The tests in a spidder test file, in the file's order. */
export function findTests(source: string): FoundTest[] {
  const found: FoundTest[] = [];
  source.split(/\r?\n/).forEach((text, line) => {
    const match = /^def[ \t]+(test_\w*)[ \t]*\(/.exec(text);
    if (match) {
      const start = match[0].indexOf(match[1]);
      found.push({ name: match[1], line, start, end: start + match[1].length });
    }
  });
  return found;
}

/**
 * Where `spidder test` runs for a test file: the nearest folder above it
 * with a `pyproject.toml`, where the project's imports start, else the
 * file's own folder.
 */
export function testRoot(file: string, exists: (file: string) => boolean = fs.existsSync): string {
  const own = path.dirname(path.resolve(file));
  let folder = own;
  for (;;) {
    if (exists(path.join(folder, "pyproject.toml"))) {
      return folder;
    }
    const parent = path.dirname(folder);
    if (parent === folder) {
      return own;
    }
    folder = parent;
  }
}

/**
 * The arguments to run `files` (relative to where spidder runs), or only
 * the tests named in them. `-k` matches part of a name, so a test whose
 * name holds another's runs too; its result is as real as the rest.
 */
export function testArgs(files: string[], names?: string[]): string[] {
  const args = ["test", "--json", ...files];
  if (names && names.length > 0) {
    args.push("-k", names.join(" or "));
  }
  return args;
}

/** One test's result, as `spidder test --json` reports it. */
export interface TestResult {
  file: string;
  name: string;
  outcome: "passed" | "failed";
  ms: number;
  error?: string;
  message?: string;
  /** 1-based. */
  line?: number;
  code?: string;
}

export interface TestReport {
  browser: string;
  passed: number;
  failed: number;
  seconds: number;
  tests: TestResult[];
}

/** Output that is not `spidder test --json`'s report. */
export class NotTestResults extends Error {}

export function parseResults(stdout: string): TestReport {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new NotTestResults("not JSON");
  }
  const report = value as Partial<TestReport> | null;
  if (!report || typeof report !== "object" || !Array.isArray(report.tests)) {
    throw new NotTestResults("no tests list");
  }
  const tests = report.tests.filter(
    (test): test is TestResult =>
      !!test &&
      typeof test.file === "string" &&
      typeof test.name === "string" &&
      (test.outcome === "passed" || test.outcome === "failed"),
  );
  return {
    browser: typeof report.browser === "string" ? report.browser : "",
    passed: typeof report.passed === "number" ? report.passed : 0,
    failed: typeof report.failed === "number" ? report.failed : 0,
    seconds: typeof report.seconds === "number" ? report.seconds : 0,
    tests,
  };
}

/** An error that stopped the tests running: a test file that did not compile. */
export interface RunError {
  message: string;
  /** Where it is, relative to where spidder ran, if it says. */
  file?: string;
  /** 1-based. */
  line?: number;
  column?: number;
}

/**
 * The errors in what `spidder test` printed when the tests could not run:
 * `error: ...` lines, each with the `--> file:line:column` after it, if
 * there is one. Its summary line (`a test file did not compile, ...`) is left out.
 */
export function runErrors(stderr: string): RunError[] {
  const lines = stderr.split(/\r?\n/);
  const errors: RunError[] = [];
  lines.forEach((text, index) => {
    if (!text.startsWith("error: ")) {
      return;
    }
    const error: RunError = { message: text.slice("error: ".length) };
    const where = /^\s*--> (.+):(\d+):(\d+)\s*$/.exec(lines[index + 1] ?? "");
    if (where) {
      error.file = where[1];
      error.line = Number(where[2]);
      error.column = Number(where[3]);
    }
    errors.push(error);
  });
  const placed = errors.filter((error) => error.file !== undefined);
  return placed.length > 0 ? placed : errors;
}

/** A failure as `spidder test` prints it, for the test output. */
export function describeFailure(result: TestResult): string {
  const lines = [`FAILED ${result.file}::${result.name}`];
  if (result.line !== undefined) {
    lines.push(`${result.file}:${result.line}`);
  }
  if (result.code) {
    lines.push(`    ${result.code}`);
  }
  lines.push(`${result.error ?? "Error"}: ${result.message ?? ""}`);
  return lines.join("\n");
}
