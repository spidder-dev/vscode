// A stand-in for `spidder` in CI, where the compiler is not installed.
// `check --json` reports `coutn` as an unknown name wherever it appears in
// a .py file under the folder it runs in (as spidder would in the files an
// app imports), with columns in characters as spidder counts them.
// `explain FILE` prints the component names in FILE.

import fs from "node:fs";
import path from "node:path";

const [command, ...args] = process.argv.slice(2);

function pythonFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith(".") ? [] : pythonFiles(full);
    return entry.name.endsWith(".py") ? [full] : [];
  });
}

if (command === "check" && args[0] === "--json") {
  const files = pythonFiles(process.cwd()).map((file) => path.relative(process.cwd(), file)).sort();
  const problems = [];
  for (const file of files) {
    fs.readFileSync(file, "utf8").split("\n").forEach((text, index) => {
      const at = text.indexOf("coutn");
      if (at >= 0) {
        const column = Array.from(text.slice(0, at)).length + 1;
        problems.push({
          severity: "error", file, line: index + 1, column, end_line: index + 1, end_column: column + 5,
          code: "unknown-name", message: "`coutn` is not defined in this component",
        });
      }
    });
  }
  console.log(JSON.stringify({ version: 1, files, problems }));
  process.exit(problems.length > 0 ? 1 : 0);
} else if (command === "explain") {
  const text = fs.readFileSync(args[0], "utf8");
  console.log([...text.matchAll(/^def (\w+)/gm)].map((m) => `${m[1]}\n  (explained)`).join("\n"));
} else {
  console.error(`fake spidder: ${command} is not faked`);
  process.exit(2);
}
