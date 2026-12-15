// A stand-in for `spidder` in CI, where the compiler is not installed.
// `check --json` reports `coutn` as an unknown name wherever it appears in
// a .py file under the folder it runs in (as spidder would in the files an
// app imports), with columns in characters as spidder counts them, and
// suggests `count` in its place.
// `explain FILE` prints the component names in FILE; `explain --json FILE`
// finds state, props and the elements whose text reads them, as spidder
// reports them for files as plain as the fixture's.
// `test --json [FILE...] [-k A or B]` runs the `def test_` functions of test
// files that import spidder.testing: one fails at a line marked FAIL_HERE,
// and `def name(:` does not compile, with the messages spidder gives.
// `--version` and `new NAME` answer as spidder does, with a smaller app.
// `dev [--port N] [--allow-host NAME]` serves a page on 127.0.0.1, answering
// localhost names (and NAME) only, and says where as spidder does; it
// prints each request it answers, which spidder does not.

import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const [command, ...args] = process.argv.slice(2);

function pythonFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name.startsWith(".") ? [] : pythonFiles(full);
    return entry.name.endsWith(".py") ? [full] : [];
  });
}

if (command === "--version") {
  console.log("spidder 0.12.0 (stand-in)");
} else if (command === "new") {
  const folder = args[0];
  if (fs.existsSync(folder) && fs.readdirSync(folder).length > 0) {
    console.error(`error: ${folder} already exists and is not empty`);
    process.exit(1);
  }
  fs.mkdirSync(path.join(folder, "components"), { recursive: true });
  fs.writeFileSync(path.join(folder, "pyproject.toml"), `[project]\nname = "${folder}"\n\n[tool.spidder]\nentry = "app.py"\n`);
  fs.writeFileSync(path.join(folder, "app.py"), "from spidder import component, h1\n\n\n@component\ndef App():\n    return h1(\"Your spidder app is live\")\n");
  console.log(`Created ${folder}/. Next:`);
} else if (command === "dev") {
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const port = Number(option("--port") ?? 8000);
  const allowed = option("--allow-host");
  const server = http.createServer((request, response) => {
    const host = (request.headers.host ?? "").replace(/:\d+$/, "");
    if (!["localhost", "127.0.0.1", allowed].includes(host)) {
      response.writeHead(403, { "Content-Type": "text/plain" }).end("localhost only");
      return;
    }
    // What asked: "iframe" when it is the preview's frame.
    console.log(`GET ${request.url} (${request.headers["sec-fetch-dest"] ?? "no destination"})`);
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(`<!doctype html><title>spidder dev</title><div id="app">stand-in for ${process.cwd()}</div>`);
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`serving app.py at http://127.0.0.1:${server.address().port}/`);
    console.log("watching for changes; press Ctrl+C to stop");
  });
} else if (command === "check" && args[0] === "--json") {
  const files = pythonFiles(process.cwd()).map((file) => path.relative(process.cwd(), file)).sort();
  const problems = [];
  for (const file of files) {
    fs.readFileSync(file, "utf8").split("\n").forEach((text, index) => {
      const at = text.indexOf("coutn");
      if (at >= 0) {
        const column = Array.from(text.slice(0, at)).length + 1;
        problems.push({
          severity: "error", file, line: index + 1, column, end_line: index + 1, end_column: column + 5,
          code: "unknown-name", message: "`coutn` is not defined in this component", suggestion: "count",
        });
      }
    });
  }
  console.log(JSON.stringify({ version: 1, files, problems }));
  process.exit(problems.length > 0 ? 1 : 0);
} else if (command === "test" && args[0] === "--json") {
  const rest = args.slice(1);
  const k = rest.indexOf("-k");
  const names = k >= 0 ? rest[k + 1].split(" or ") : undefined;
  const given = k >= 0 ? rest.slice(0, k).concat(rest.slice(k + 2)) : rest;
  const isTest = (file) => /^(test_.*|.*_test)\.py$/.test(path.basename(file));
  const files = (given.length > 0 ? given : pythonFiles(process.cwd()).map((f) => path.relative(process.cwd(), f)))
    .filter((file) => isTest(file) && /^from spidder\.testing import/m.test(fs.readFileSync(file, "utf8")))
    .sort();
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    const bad = lines.findIndex((text) => /^def \w+\(:/.test(text));
    if (bad >= 0) {
      const column = lines[bad].indexOf("(:") + 2;
      console.error(`error: could not parse Python: Expected a parameter or the end of the parameter list\n  --> ${file}:${bad + 1}:${column}`);
      console.error("error: a test file did not compile, so no test ran");
      process.exit(2);
    }
  }
  const tests = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((text, index) => {
      const name = /^def (test_\w*)\(/.exec(text)?.[1];
      if (!name || (names && !names.some((n) => name.includes(n) || file.includes(n)))) return;
      let end = index + 1;
      while (end < lines.length && (lines[end].startsWith(" ") || lines[end] === "") && !/^def /.test(lines[end])) end++;
      const failing = lines.slice(index, end).findIndex((line) => line.includes("FAIL_HERE"));
      tests.push(
        failing < 0
          ? { file, name, outcome: "passed", ms: 1.0 }
          : { file, name, outcome: "failed", ms: 1.0, error: "AssertionError", message: "assert '1' == '2'",
              line: index + failing + 1, code: lines[index + failing].trim() },
      );
    });
  }
  const failed = tests.filter((t) => t.outcome === "failed").length;
  console.log(JSON.stringify({ browser: tests.length ? "Stand-in" : "", passed: tests.length - failed, failed, seconds: 0.01, tests }));
  process.exit(tests.length === 0 ? 5 : failed > 0 ? 1 : 0);
} else if (command === "explain" && args.includes("--json")) {
  const file = args.find((arg) => arg !== "--json") ?? "app.py";
  const text = fs.readFileSync(file, "utf8");
  if (text.includes("coutn")) {
    console.error("error: `coutn` is not defined in this component");
    process.exit(1);
  }
  const lines = text.split("\n");
  const starts = [];
  lines.forEach((line, i) => {
    const def = /^def (\w+)\((.*)\):/.exec(line);
    if (def && lines[i - 1]?.trim() === "@component") starts.push({ i, name: def[1], params: def[2] });
  });
  const components = starts.map(({ i, name, params }, n) => {
    const end = n + 1 < starts.length ? starts[n + 1].i : lines.length;
    const values = [];
    for (const param of params.split(",")) {
      const prop = /^\s*(\w+)\s*:/.exec(param);
      if (prop) values.push({ name: prop[1], kind: "prop", line: i + 1, column: 5, from: i + 1 });
    }
    for (let j = i + 1; j < end; j++) {
      const made = /^(\s*)(\w+), set_\w+ = state\(/.exec(lines[j]);
      if (made) values.push({ name: made[2], kind: "state", line: j + 1, column: made[1].length + 1, from: j + 1 });
    }
    return {
      name, line: i + 1, column: 5,
      values: values.map(({ name: value, kind, line, column, from }) => {
        const wires = [];
        let handler_reads = 0;
        for (let j = from; j < end; j++) {
          const write = new RegExp(`(\\w+)\\((?:f"[^"]*\\{${value}\\}|${value}\\b)`).exec(lines[j]);
          if (write) wires.push({ target: `text in <${write[1]}>`, line: j + 1, column: write.index + 1, context: null });
          if (new RegExp(`lambda[^:]*:.*\\b${value}\\b`).test(lines[j])) handler_reads += 1;
        }
        return { name: value, kind, detail: null, line, column, handler_reads, wires };
      }),
      static_elements: 1,
      static_texts: 0,
    };
  });
  const values = components.reduce((sum, c) => sum + c.values.length, 0);
  const wires = components.reduce((sum, c) => sum + c.values.reduce((w, v) => w + v.wires.length, 0), 0);
  console.log(JSON.stringify({
    version: 1, file, components,
    totals: { components: components.length, values, wires, static_elements: components.length, static_texts: 0 },
  }));
} else if (command === "explain") {
  const text = fs.readFileSync(args[0], "utf8");
  console.log([...text.matchAll(/^def (\w+)/gm)].map((m) => `${m[1]}\n  (explained)`).join("\n"));
} else {
  console.error(`fake spidder: ${command} is not faked`);
  process.exit(2);
}
