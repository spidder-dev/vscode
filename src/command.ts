// Finding the `spidder` command and running it. Nothing here imports
// `vscode`.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const windows = process.platform === "win32";

/** Where a virtual environment keeps its commands. */
const ENVIRONMENTS = [".venv", "venv", "env"];

/**
 * The `spidder` command for a project in `folder`: `configured` if set
 * (relative to `workspace`), else one in a virtual environment in `folder`
 * or any folder above it, else `spidder` on the PATH. Above, because the
 * quick start makes `.venv` in the folder that holds your projects, and you
 * may open just the project.
 */
export function findSpidder(
  folder: string,
  workspace: string | undefined,
  configured: string,
  exists: (file: string) => boolean = fs.existsSync,
): string {
  if (configured.trim() !== "") {
    return path.resolve(workspace ?? folder, configured.trim());
  }
  const program = windows ? path.join("Scripts", "spidder.exe") : path.join("bin", "spidder");
  let here = path.resolve(folder);
  for (;;) {
    for (const environment of ENVIRONMENTS) {
      const candidate = path.join(here, environment, program);
      if (exists(candidate)) {
        return candidate;
      }
    }
    const parent = path.dirname(here);
    if (parent === here) {
      return "spidder";
    }
    here = parent;
  }
}

export interface Ran {
  /** The exit status; null if it was stopped. */
  status: number | null;
  stdout: string;
  stderr: string;
}

/** The command could not be started: not installed, or not where it was said to be. */
export class NotFound extends Error {}

/** Run `spidder` with `args` in `cwd`. Stopped after `timeout` ms. */
export function run(spidder: string, args: string[], cwd: string, timeout = 30_000, signal?: AbortSignal): Promise<Ran> {
  return new Promise((resolve, reject) => {
    execFile(
      spidder,
      args,
      { cwd, timeout, signal, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        if (code === "ENOENT" || code === "EACCES") {
          reject(new NotFound(spidder));
          return;
        }
        if (error && (error as { name?: string }).name === "AbortError") {
          resolve({ status: null, stdout: "", stderr: "" });
          return;
        }
        const status = error === null ? 0 : typeof error.code === "number" ? error.code : null;
        resolve({ status, stdout, stderr });
      },
    );
  });
}
