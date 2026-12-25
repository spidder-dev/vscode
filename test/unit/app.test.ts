import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";

import {
  appOf,
  findApp,
  importsSpidder,
  planCheck,
  servedFolder,
  setting,
  settingList,
  sharedWith,
  type App,
} from "../../src/app.ts";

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
    paths: [],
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
  // A server's own file, unless it imports an app's names too.
  assert.ok(!importsSpidder("from fastapi import FastAPI\nfrom spidder.server import table_page\n"));
  assert.ok(!importsSpidder("import spidder.server\n"));
  assert.ok(importsSpidder("from spidder.server import table_page\nfrom spidder import component\n"));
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
  assert.deepEqual(plan, { cwd: root, files: [path.join("src", "main.py")], app: { root, entry: main, paths: [] } });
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

test("a list setting is read as spidder reads it: over lines, with comments", () => {
  const text =
    '[tool.spidder]\npaths = [\n  "../shared",  # cards and buttons\n  \'../more\', # "quoted" in a comment\n]\nentry = "app.py"\n';
  assert.deepEqual(settingList(text, "paths"), ["../shared", "../more"]);
  assert.deepEqual(settingList('[tool.spidder]\npaths = ["a#b"] # c\n', "paths"), ["a#b"]);
  assert.equal(settingList('[tool.other]\npaths = ["x"]\n', "paths"), undefined);
  assert.equal(settingList("[tool.spidder]\n", "paths"), undefined);
});

test("an app knows the folders it names in paths, from its own folder", () => {
  const app = path.join(root, "app");
  const { read } = disk({ [path.join(app, "pyproject.toml")]: '[tool.spidder]\npaths = ["../shared"]\n' });
  assert.deepEqual(appOf(path.join(app, "pyproject.toml"), read), {
    root: app,
    entry: path.join(app, "app.py"),
    paths: [path.join(root, "shared")],
  });
  assert.equal(appOf(path.join(root, "pyproject.toml"), disk({ [path.join(root, "pyproject.toml")]: "[project]\n" }).read), undefined);
});

test("a file in a shared folder is checked with the app that names it, through its entry", () => {
  const first: App = { root: path.join(root, "a"), entry: path.join(root, "a/app.py"), paths: [path.join(root, "shared")] };
  const second: App = { root: path.join(root, "b"), entry: path.join(root, "b/app.py"), paths: [path.join(root, "shared")] };
  const card = path.join(root, "shared/parts/card.py");
  // Of two apps, the first by folder, whichever order they were found in.
  assert.equal(sharedWith(card, [second, first]), first);
  assert.equal(sharedWith(path.join(root, "sharedish/card.py"), [first]), undefined);
  assert.equal(sharedWith(path.join(root, "shared"), [first]), undefined);

  const { read, exists } = disk({ [first.entry]: "from spidder import component\n" });
  assert.deepEqual(planCheck(card, "from spidder import component\n", exists, read, [second, first]), {
    cwd: first.root,
    files: ["app.py"],
    app: first,
  });
  // With no entry to check it through, it is checked on its own.
  const none = disk({});
  assert.deepEqual(planCheck(card, "from spidder import component\n", none.exists, none.read, [first])?.cwd, path.dirname(card));
});
