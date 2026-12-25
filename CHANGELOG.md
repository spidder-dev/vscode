# Changelog

## Unreleased

- **Your server's own files aren't checked as spidder code** (#22): one
  that imports `spidder.server`, which runs in Python on the server, gets no
  errors from spidder.
- **Debug app waits up to 60 seconds for the browser**, not 30. A first
  start with a new profile on a slow machine could take longer than 30
  seconds, and the debugging then failed with "Could not attach to main
  target".

## 0.5.1

- **Shared folders, checked as you type**: an app can import from a folder
  outside its own, named in its `pyproject.toml` as
  `[tool.spidder] paths = ["../shared"]` (spidder 0.16.0 or later). An
  edit to a file there now shows in the app's files as you type, before
  you save; before, they showed it only once the file was saved. The
  extension finds the apps in the workspace when it starts, and starts
  their language servers again when a `pyproject.toml` changes the folders
  an app shares. If two open apps share a folder, the first by folder name
  checks it, so each problem shows once; the other app sees the edit when
  the file is saved.

## 0.5.0

- **Debug app**: set a breakpoint on a line of your Python and run
  spidder: Debug app (Command Palette, or the Run menu in the editor's
  title bar). The app opens in Chrome under VS Code's JavaScript
  debugger, served by a `spidder dev` of its own, and stops at the
  breakpoint, in your `.py` file. A value made with `state()` shows its
  value. With spidder 0.15.0 or later, a breakpoint in a lambda, a
  computed value or `on_mount` stops when it runs, such as on a click;
  with an older spidder, when the page is built, and the extension says
  so. What the extension reads when it starts grows by about 3.5 KB.

## 0.4.0

- **Problems as you type**: with spidder 0.14.0 or later, errors and
  warnings show while you type, a moment after you stop, before you save,
  and the quick fix works on unsaved text too. The extension starts
  `spidder lsp` for each app, with the app's own spidder; an edit to one
  file that breaks another shows in the other. With an older spidder it
  checks when a file is opened or saved, as before. VS Code's language
  client (about 350 KB) is read only when a spidder has `spidder lsp`, so
  what the extension reads when it starts grows by about 3 KB. The
  `spidder.checkOnSave` setting turns both off.

## 0.3.1

- The README, which the Marketplace and Open VSX show, has a short
  recording of each feature working: the preview, what each value
  updates, the quick fix, Tailwind completion and the tests. The extension
  itself is unchanged.

## 0.3.0

- **What each value updates**: above each component and each value that
  can change, a line says what the value writes on the page when it
  changes, from `spidder explain --json`. Click it to see each place. A
  value that writes nothing says so. Needs spidder 0.13.0 or later; the
  `spidder.codeLens` setting turns it off.
- **Quick fixes**: a misspelled name, prop, element, component, state
  setter or import has a fix, Change to `count`, when spidder finds
  something in scope close to it. Press `Ctrl+.` (`Cmd+.`) on the error.
  Needs spidder 0.13.0 or later.
- **Tailwind classes**: in `className="..."`, Tailwind classes complete as
  you type, with colour swatches, variants (`hover:`, `md:`) and opacity
  (`/50`), and a class shows its CSS when selected or hovered. It uses
  Tailwind 4.3.5, the version spidder builds with, and spidder's theme:
  `accent` and its shades, set by your app's `accent`, and spidder.ui's
  animations. Works without spidder installed. The `spidder.tailwind`
  setting turns it off.

## 0.2.0

- **Preview**: your app in a panel beside the code, updated as you save,
  with Reload, Full, Tablet and Phone widths, and Open in browser. Open it
  with the preview button in the title bar of a file of your app, or
  spidder: Open preview. It runs a `spidder dev` of its own, which closing
  the panel stops.
- **Tests**: the `def test_` functions of `test_*.py` and `*_test.py`
  files that import `spidder.testing` are listed in the Testing view, with
  a ▶ beside each to run it with `spidder test`. A failure shows at the
  line that failed, with what was asserted; a test file that does not
  compile shows the error at its line. Run in your browser (Debug Test)
  runs them with `spidder test --open`. Needs spidder 0.11.0 or later.
- **Get started**: a walkthrough to install spidder, make an app, and
  preview, check and test it.
- **New app**: runs `spidder new` where you choose, and opens the app with
  its preview. A name that is not a Python project's, or a folder already
  in use, is refused before it runs.
- Commands: Open preview, Run tests, Run tests in this file, New app, Get
  started, Check spidder is installed.
- Snippets: `test` and `spidder-test-file`.
- spidder is found in a `.venv` above the folder you have open, as the
  quick start makes it, not only in the open folder.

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
