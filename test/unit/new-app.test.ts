import assert from "node:assert/strict";
import { test } from "node:test";

import { appNameProblem, olderThan, spidderVersion } from "../../src/new-app.ts";

test("an app's name is a folder's and a Python project's", () => {
  for (const name of ["my-app", "app", "habits_2", "a.b", "A1"]) {
    assert.equal(appNameProblem(name, false), undefined, name);
  }
  for (const name of ["bad name!", "-app", "app-", ".hidden", "my app", "app/x", "../up", "ünï"]) {
    assert.match(appNameProblem(name, false) ?? "", /letters, digits/, name);
  }
  assert.match(appNameProblem("", false) ?? "", /Give the app a name/);
  assert.match(appNameProblem("my-app", true) ?? "", /already/);
});

test("the version is read from spidder --version", () => {
  assert.equal(
    spidderVersion("spidder 0.12.0 (Tailwind 4.3.5, spidder-ui not installed: built-in copy of spidder-dev/components b1e4056)\n"),
    "0.12.0",
  );
  assert.equal(spidderVersion("spidder 0.13.0rc1\n"), "0.13.0rc1");
  assert.equal(spidderVersion("usage: ...\n"), undefined);
});

test("versions compare by number, not as text", () => {
  assert.ok(olderThan("0.9.1", "0.10.0"));
  assert.ok(!olderThan("0.10.0", "0.10.0"));
  assert.ok(!olderThan("0.12.0", "0.10.0"));
  assert.ok(olderThan("0.10.0", "1.0.0"));
});
