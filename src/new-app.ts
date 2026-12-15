// Naming a new app, and reading `spidder --version`. Nothing here imports
// `vscode`.

/**
 * What is wrong with `name` as the name of a new app, or undefined. It is the
 * folder's name and, in pyproject.toml, the project's, so it follows the
 * rules for a Python project's name.
 */
export function appNameProblem(name: string, taken: boolean): string | undefined {
  if (name.trim() === "") {
    return "Give the app a name, such as my-app.";
  }
  if (!/^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(name)) {
    return "Use letters, digits, - _ and . only, starting and ending with a letter or a digit: it names the folder and the project.";
  }
  if (taken) {
    return `There is a folder named ${name} here already, with files in it.`;
  }
  return undefined;
}

/** The version in `spidder --version`'s output: `spidder 0.12.0 (Tailwind 4.3.5, ...)`. */
export function spidderVersion(output: string): string | undefined {
  return /^spidder (\d+\.\d+\.\d+\S*)/m.exec(output)?.[1];
}

/** Whether version `a` is older than `b`, both as `1.2.3`. */
export function olderThan(a: string, b: string): boolean {
  const parts = (version: string) => version.split(/[.+-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) {
      return x[i] < y[i];
    }
  }
  return false;
}
