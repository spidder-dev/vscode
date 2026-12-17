// Which spidder app a file belongs to, and what to ask `spidder check`.
//
// Nothing here imports `vscode`, so it is tested with plain Node.

import * as fs from "node:fs";
import * as path from "node:path";

/** A spidder app: a folder whose `pyproject.toml` has `[tool.spidder]`. */
export interface App {
  /** The folder holding `pyproject.toml`, where spidder runs. */
  root: string;
  /** The entry file, from `entry` under `[tool.spidder]`, else `app.py`. */
  entry: string;
}

/** What to check when `file` is saved, and from which folder. */
export interface CheckPlan {
  /** The folder `spidder check` runs in; problems' paths start here. */
  cwd: string;
  /** The files to name, relative to `cwd`. */
  files: string[];
  /** The app, if the file belongs to one. */
  app?: App;
}

/** A string setting under `[tool.spidder]`, read as spidder reads it. */
export function setting(pyproject: string, key: string): string | undefined {
  let inSection = false;
  for (const raw of pyproject.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("[")) {
      inSection = line === "[tool.spidder]";
    } else if (inSection && line.startsWith(key)) {
      const rest = line.slice(key.length).trimStart();
      if (rest.startsWith("=")) {
        return rest.slice(1).trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  return undefined;
}

export function isSpidderPyproject(text: string): boolean {
  return text.split(/\r?\n/).some((line) => line.trim() === "[tool.spidder]");
}

/**
 * The app `file` belongs to: the nearest folder above it with a
 * `pyproject.toml` that has `[tool.spidder]`, as long as the file is inside
 * the folder of the app's entry file, where its imports start.
 */
export function findApp(file: string, read = readText): App | undefined {
  let folder = path.dirname(path.resolve(file));
  for (;;) {
    const pyproject = read(path.join(folder, "pyproject.toml"));
    if (pyproject !== undefined && isSpidderPyproject(pyproject)) {
      const entry = path.resolve(folder, setting(pyproject, "entry") ?? "app.py");
      const inside = path.relative(path.dirname(entry), path.resolve(file));
      return inside.startsWith("..") || path.isAbsolute(inside) ? undefined : { root: folder, entry };
    }
    const parent = path.dirname(folder);
    if (parent === folder) {
      return undefined;
    }
    folder = parent;
  }
}

/**
 * The folder `spidder dev` serves at `/`, run in `cwd` with `args`: the entry
 * file's folder, where its imports start. A source map names its Python
 * from there, so a debugger finds `parts/card.py` in this folder.
 */
export function servedFolder(cwd: string, args: string[], read = readText): string {
  const file = args[0] ?? setting(read(path.join(cwd, "pyproject.toml")) ?? "", "entry") ?? "app.py";
  return path.dirname(path.resolve(cwd, file));
}

/** Whether Python source imports spidder: `from spidder import ...`. */
export function importsSpidder(source: string): boolean {
  return /^[ \t]*(from[ \t]+spidder(_ui)?[ \t.]|import[ \t]+spidder\b)/m.test(source);
}

/**
 * What to run when `file` (whose text is `source`) is saved or opened, or
 * undefined if it is not spidder code. In an app, the entry file is checked
 * with everything it imports, and the file too if it uses spidder, in case
 * the entry does not import it (a file is reported once either way). A file outside any app is checked on its own
 * if it imports spidder, the way `spidder dev file.py` would build it.
 */
export function planCheck(
  file: string,
  source: string,
  exists: (file: string) => boolean = fs.existsSync,
  read = readText,
): CheckPlan | undefined {
  const app = findApp(file, read);
  const absolute = path.resolve(file);
  if (app) {
    const files: string[] = [];
    if (exists(app.entry)) {
      files.push(path.relative(app.root, app.entry));
    }
    if (absolute !== app.entry && importsSpidder(source)) {
      files.push(path.relative(app.root, absolute));
    }
    return files.length > 0 ? { cwd: app.root, files, app } : undefined;
  }
  if (!importsSpidder(source)) {
    return undefined;
  }
  return { cwd: path.dirname(absolute), files: [path.basename(absolute)] };
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}
