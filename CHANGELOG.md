# Changelog

## Unreleased

- spidder is found in a `.venv` above the folder you have open, as the
  quick start makes it, not only in the open folder.
- Get started: a walkthrough to install spidder, make an app, preview,
  check and test it.
- New app: runs `spidder new` where you choose, and opens the app with
  its preview. Names that are not a project's are refused before it runs.
- Commands: New app, Get started, Check spidder is installed.
- Preview: your app in a panel beside the code, updated as you save, with
  Reload, Full, Tablet and Phone widths, and Open in browser. It runs a
  `spidder dev` of its own, which closing the panel stops.
- Tests: the `def test_` functions of `test_*.py` and `*_test.py` files
  that import `spidder.testing` are listed in the Testing view, with a ▶
  beside each to run it with `spidder test`. A failure shows at the line
  that failed, with what was asserted; a test file that does not compile
  shows the error at its line. Run in your browser runs them with
  `spidder test --open`. Needs spidder 0.11.0 or later.
- Commands: Run tests, Run tests in this file.
- Snippets: `test` and `spidder-test-file`.

## 0.1.0

The first release.

- Errors and warnings from `spidder check`, underlined when a file of a
  spidder app is opened or saved, and listed in the Problems panel, for
  the app's entry file and every file it imports.
- The status bar shows what the check of the open file's app found.
- Commands: Start dev server, Build, Explain this file, Check app.
- Snippets: `component`, `state`, `fetch`, `router` and `spidder-app`.
- Finds `spidder` in the project's `.venv` or `venv`, or on the `PATH`,
  or where `spidder.path` says.
