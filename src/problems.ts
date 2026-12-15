// Reading `spidder check --json`, and placing each problem in a file.
//
// spidder counts columns in characters; VS Code counts UTF-16 code units,
// which differ after an emoji or any other character outside the Basic
// Multilingual Plane. Nothing here imports `vscode`.

import * as path from "node:path";

/** One problem, as `spidder check --json` prints it. */
export interface Problem {
  severity: "error" | "warning";
  file: string | null;
  line: number | null;
  column: number | null;
  end_line: number | null;
  end_column: number | null;
  code: string;
  message: string;
  /** What to write in place of the span (spidder 0.13.0 on; absent before). */
  suggestion?: string | null;
}

export interface Report {
  files: string[];
  problems: Problem[];
}

/** A problem placed in a file: 0-based lines, UTF-16 columns. */
export interface Placed {
  file: string;
  severity: "error" | "warning";
  start: { line: number; character: number };
  end: { line: number; character: number };
  code: string;
  message: string;
  /** What to write in place of the span, or null. */
  suggestion: string | null;
  /** The text the span covered when it was checked, or null if it spans lines. */
  word: string | null;
}

/** Why the output could not be read. */
export class NotAReport extends Error {}

/** The report in `stdout`; throws `NotAReport` if it is not one. */
export function parseReport(stdout: string): Report {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    throw new NotAReport("not JSON");
  }
  const report = value as { version?: unknown; files?: unknown; problems?: unknown };
  if (typeof report !== "object" || report === null || report.version !== 1) {
    throw new NotAReport(`version ${JSON.stringify(report?.version)}`);
  }
  if (!Array.isArray(report.files) || !Array.isArray(report.problems)) {
    throw new NotAReport("no files or problems");
  }
  return { files: report.files as string[], problems: report.problems as Problem[] };
}

/** The UTF-16 offset of 1-based character `column` in `line`. */
export function utf16Column(line: string, column: number): number {
  let offset = 0;
  let characters = 1;
  for (const character of line) {
    if (characters >= column) {
      return offset;
    }
    offset += character.length;
    characters += 1;
  }
  // Past the end of the line: as far past it as asked.
  return offset + Math.max(0, column - characters);
}

/**
 * Every problem, placed in its file. Paths are resolved from `cwd`. A
 * problem with no file goes on `fallback` (the entry file), and one with
 * no place goes on the first line. `lines` gives a file's lines, to turn
 * columns into UTF-16; a file it cannot give is left out.
 */
export function place(
  report: Report,
  cwd: string,
  fallback: string,
  lines: (file: string) => string[] | undefined,
): Placed[] {
  const placed: Placed[] = [];
  for (const problem of report.problems) {
    const file = problem.file === null ? fallback : path.resolve(cwd, problem.file);
    const text = lines(file);
    if (text === undefined) {
      continue;
    }
    const at = (line: number | null, column: number | null) => {
      if (line === null || column === null) {
        return { line: 0, character: 0 };
      }
      const index = Math.min(Math.max(line - 1, 0), Math.max(text.length - 1, 0));
      return { line: index, character: utf16Column(text[index] ?? "", column) };
    };
    const start = at(problem.line, problem.column);
    const end = problem.line === null ? { line: 0, character: (text[0] ?? "").length } : at(problem.end_line, problem.end_column);
    const word = start.line === end.line ? (text[start.line] ?? "").slice(start.character, end.character) : null;
    placed.push({
      file,
      severity: problem.severity,
      start,
      end,
      code: problem.code,
      message: problem.message,
      suggestion: typeof problem.suggestion === "string" ? problem.suggestion : null,
      word,
    });
  }
  return placed;
}

type Position = { line: number; character: number };

/**
 * What to write in place of the problem in `file` at `start`–`end` with
 * `message`, if spidder suggested something and `now`, the text there
 * now, is still what it checked. After an edit that changed it, a fix
 * would replace the wrong text, so there is none until the next check.
 */
export function fixFor(
  placed: Placed[],
  file: string,
  start: Position,
  end: Position,
  message: string,
  now: string,
): string | undefined {
  const same = (a: Position, b: Position) => a.line === b.line && a.character === b.character;
  const problem = placed.find(
    (p) => p.file === file && p.message === message && same(p.start, start) && same(p.end, end),
  );
  if (!problem?.suggestion || problem.word === null || problem.word === "" || problem.word !== now) {
    return undefined;
  }
  return problem.suggestion;
}

/** "2 errors, 1 warning", or "no problems". */
export function summary(placed: { severity: string }[]): string {
  const errors = placed.filter((p) => p.severity === "error").length;
  const warnings = placed.length - errors;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (errors === 0 && warnings === 0) {
    return "no problems";
  }
  return [errors && count(errors, "error"), warnings && count(warnings, "warning")].filter(Boolean).join(", ");
}
