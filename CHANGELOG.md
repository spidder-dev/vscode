# Changelog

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
