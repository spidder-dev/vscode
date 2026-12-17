import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";

import { findApp, importsSpidder, planCheck, servedFolder, setting } from "../../src/app.ts";

const root = path.resolve("/work/shop");
const PYPROJECT = '[project]\nname = "shop"\n\n[tool.spidder]\nentry = "src/main.py"\n';

/** A pretend disk: path -> text. */
function disk(files: Record<string, string>) {
  const read = (file: string) => files[path.resolve(file)];
  const exists = (file: string) => path.resolve(file) in files;
  return { read, exists };
}

test("settings are read from [tool.spidder] only", () => {
  const text = '[project]\nentry = "no.py"\n[tool.spidder]\nentry = \'app2.py\'\naccent = "red"\n[tool.other]\nentry = "x"\n';
  assert.equal(setting(text, "entry"), "app2.py");
  assert.equal(setting(text, "accent"), "red");
  assert.equal(setting(text, "base"), undefined);
});

test("a file belongs to the app above it, from the entry's folder down", () => {
  const { read } = disk({ [path.join(root, "pyproject.toml")]: PYPROJECT });
  assert.deepEqual(findApp(path.join(root, "src/parts/card.py"), read), {
    root,
    entry: path.join(root, "src/main.py"),
  });
  // Beside pyproject.toml, but outside src/: not part of the app's imports.
  assert.equal(findApp(path.join(root, "tools/seed.py"), read), undefined);
  // A pyproject.toml without [tool.spidder] is someone else's project.
  const other = disk({ [path.join(root, "pyproject.toml")]: '[project]\nname = "x"\n' });
  assert.equal(findApp(path.join(root, "app.py"), other.read), undefined);
});

test("spidder imports are recognised, and look-alikes are not", () => {
  assert.ok(importsSpidder("from spidder import component, div\n"));
  assert.ok(importsSpidder("import os\nfrom spidder.ui import Button\n"));
  assert.ok(importsSpidder("from spidder_ui import Button\n"));
  assert.ok(importsSpidder("import spidder\n"));
  assert.ok(!importsSpidder("from spidders import x\n"));
  assert.ok(!importsSpidder("import spiddery\n"));
  assert.ok(!importsSpidder("# from spidder import x\n"));
  assert.ok(!importsSpidder("from flask import Flask\n"));
});

test("saving a file of an app checks the entry, and the file if the entry may not reach it", () => {
  const files = {
    [path.join(root, "pyproject.toml")]: PYPROJECT,
    [path.join(root, "src/main.py")]: "from spidder import component\n",
  };
  const { read, exists } = disk(files);
  const card = path.join(root, "src/parts/card.py");
  assert.deepEqual(planCheck(card, "from spidder import component\n", exists, read)?.files, [
    path.join("src", "main.py"),
    path.join("src", "parts", "card.py"),
  ]);
  // A helpers-only file is reached through the entry, if at all.
  assert.deepEqual(planCheck(card, "def shout(x: str) -> str:\n    return x\n", exists, read)?.files, [
    path.join("src", "main.py"),
  ]);
  // The entry itself, once.
  const main = path.join(root, "src/main.py");
  const plan = planCheck(main, "from spidder import component\n", exists, read);
  assert.deepEqual(plan, { cwd: root, files: [path.join("src", "main.py")], app: { root, entry: main } });
});

test("outside an app, only a file that imports spidder is checked, on its own", () => {
  const { read, exists } = disk({});
  const file = path.resolve("/tmp/play/counter.py");
  assert.deepEqual(planCheck(file, "from spidder import component\n", exists, read), {
    cwd: path.dirname(file),
    files: ["counter.py"],
  });
  assert.equal(planCheck(file, "import django\n", exists, read), undefined);
});

test("spidder dev serves the entry file's folder: an app's, or a lone file's", () => {
  const { read } = disk({ [path.join(root, "pyproject.toml")]: PYPROJECT });
  assert.equal(servedFolder(root, [], read), path.join(root, "src"));
  const plain = disk({ [path.join(root, "pyproject.toml")]: '[project]\nname = "x"\n[tool.spidder]\n' });
  assert.equal(servedFolder(root, [], plain.read), root);
  assert.equal(servedFolder(path.join(root, "scratch"), ["try.py"], read), path.join(root, "scratch"));
});
