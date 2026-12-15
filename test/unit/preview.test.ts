import assert from "node:assert/strict";
import { test } from "node:test";

import { devArgs, isLocalHost, previewHtml, servingAddress } from "../../src/preview-page.ts";

test("the address is read from what spidder dev prints first", () => {
  const output = "compiled app.py (mounting App)\nserving app.py at http://127.0.0.1:41234/\nwatching for changes; press Ctrl+C to stop\n";
  assert.equal(servingAddress(output), "http://127.0.0.1:41234/");
  assert.equal(servingAddress("compiled app.py (mounting App)\n"), undefined);
  // A path with spaces, on Windows line ends.
  assert.equal(servingAddress("serving C:\\my app\\app.py at http://127.0.0.1:8000/\r\n"), "http://127.0.0.1:8000/");
});

test("a forwarded address is allowed, and this machine's need not be", () => {
  assert.deepEqual(devArgs([], 41234, "127.0.0.1"), ["dev", "--port", "41234"]);
  assert.deepEqual(devArgs(["page.py"], 41234, "localhost"), ["dev", "page.py", "--port", "41234"]);
  assert.deepEqual(devArgs([], 41234, "abc-41234.app.github.dev"), [
    "dev",
    "--port",
    "41234",
    "--allow-host",
    "abc-41234.app.github.dev",
  ]);
  for (const host of ["localhost", "LOCALHOST", "app.localhost", "127.0.0.1", "[::1]"]) {
    assert.ok(isLocalHost(host), host);
  }
  for (const host of ["localhost.example", "example.com", "127.0.0.2"]) {
    assert.ok(!isLocalHost(host), host);
  }
});

test("the running page frames the app, and nothing else", () => {
  const html = previewHtml({ kind: "running", title: "Preview: app", url: "http://127.0.0.1:41234/" }, "abc");
  assert.match(html, /frame-src http:\/\/127\.0\.0\.1:41234;/);
  assert.match(html, /script-src 'nonce-abc'/);
  assert.match(html, /<iframe id="app" src="http:\/\/127\.0\.0\.1:41234\/"/);
  assert.match(html, /Phone/);
  // No frame before the server runs.
  assert.match(previewHtml({ kind: "starting", title: "Preview: app" }, "abc"), /frame-src 'none'/);
});

test("a stopped server shows why, with its output escaped", () => {
  const html = previewHtml(
    { kind: "stopped", title: "Preview: app", why: "spidder dev stopped (exit status 1).", output: "error: <bad> & worse" },
    "abc",
  );
  assert.match(html, /spidder dev stopped \(exit status 1\)\./);
  assert.match(html, /error: &#60;bad&#62; &#38; worse/);
  assert.match(html, /data-send="restart"/);
  assert.doesNotMatch(html, /<iframe/);
});
