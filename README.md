# spidder for VS Code

[spidder](https://spidder.in), the Python frontend framework, builds web UIs in pure Python. This extension
shows spidder's errors and warnings in your code as you type, with a fix
for a misspelled name; shows your app beside the code as you work on it,
and above each value what it updates on the page; stops at breakpoints
on your Python; completes Tailwind classes in `className`; runs your
tests with a click; and runs `spidder dev`, `build` and `explain` from
the editor.

## Install

In VS Code, open the Extensions view (Ctrl+Shift+X, or Cmd+Shift+X on a
Mac), search for spidder and install it, or run:

```sh
code --install-extension spidder.spidder
```

It is on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=spidder.spidder),
and on [Open VSX](https://open-vsx.org/extension/spidder/spidder) for
Cursor, VSCodium and other editors that install from there.

It needs spidder 0.10.0 or later, installed in your project's environment
or on your `PATH`. The tests need 0.11.0, and the lines above each value
and the quick fixes need 0.13.0, problems as you type need 0.14.0,
breakpoints in lambdas need 0.15.0, and shared folders need 0.16.0;
Tailwind completion needs no spidder at all. The latest has everything:

```sh
pip install -U spidder
```

## Get started

New to spidder? Run **spidder: Get started** from the Command Palette
(Ctrl+Shift+P, or Cmd+Shift+P on a Mac), or open it from the Welcome
page: a walkthrough that installs spidder, makes an app, and shows you
the preview, the checks as you type, and the tests.

**spidder: New app** asks where to make the app and its name, runs
`spidder new`, and opens `app.py` with the preview beside it. An app made
outside the folder you have open opens in this window or a new one, as
you choose.

## Preview

Click the preview button in the title bar of a file of your app (or run
spidder: Open preview) to see the app in a panel beside the code. Save a
file and the preview updates; if the app does not compile, the preview
shows the error until you fix it.

![Clicking the preview button opens the app beside app.py. The heading is changed in the code and saved, the preview shows the new heading, and the app's counter counts to 3 when clicked.](images/preview.gif)

The bar above the app has:

- **Reload**, to load the app again from the start;
- **Full**, **Tablet** and **Phone**, to see it as wide as the panel, 768
  or 390 pixels wide;
- **Open in browser**, to open the same app in your own browser.

The preview runs a `spidder dev` of its own, on a free port, so it does
not get in the way of one you run yourself. Closing the panel stops it.

## Debugging

Set a breakpoint on a line of your Python: click left of its line
number. Then run **spidder: Debug app**, from the Command Palette or the
Run menu in the title bar of a file of your app. Your app opens in
Chrome, and VS Code's debugger stops at the breakpoint, on that line of
your `.py` file.

Where a breakpoint on a line stops:

- **A statement in a helper function**: each time it runs.
- **An element**: when it is built.
- **A lambda**, such as `on_click=lambda: set_count(count + 1)`, or one
  passed to a component: each time it is called, such as on each click.
- **A computed value**, such as `twice = doubled(count)`: when it is first
  worked out, and each time what it reads changes.
- **`on_mount`, `on_cleanup`, `every` and `after`**: when they run.

Paused there, the Variables view shows your names. A value made with
`state()` shows as `Signal {value: 3, ...}`: its `value` is what it holds
now.

Lambdas, computed values and `on_mount` stop where they run with spidder
0.15.0 or later. With an older spidder, a breakpoint on their line stops
only when the page is built. Debug app runs a `spidder dev` of its own,
on a free port; stopping the debugging stops it. It uses VS Code's
built-in JavaScript debugger, which needs Chrome installed.

## What each value updates

Above each component, and each value in it that can change, a line says
what the value writes on the page when it changes:

![A second use of count is typed and saved. The line above the value changes to say it writes 2 places, and clicking it shows both.](images/lens.gif)

```text
Counter: 1 live value · 1 wire · 1 node built once
@component
def Counter():
    count → text in <button>
    count, set_count = state(0)
    return button(f"{count}", on_click=lambda: set_count(count + 1))
```

(The first and fourth lines are the ones the editor adds, in small grey type.)

Click a value's line to see each place it writes. That is all that
happens when it changes: spidder decides it when it compiles, so no
component runs again and nothing is compared. A value that writes
nothing says so (`not used`, `never read`, or only read by event
handlers).

The lines come from `spidder explain`, run when a component file is
opened or saved. While you type, each stays above the line it was on.
They need spidder 0.13.0 or later; the `spidder.codeLens` setting turns
them off.

## Tailwind classes

In `className="..."`, the extension completes Tailwind classes as you
type. Colours show a swatch (all but the accent's mixed shades), and the
selected class shows its CSS.
Hover over a class to see its CSS too:

```css
.px-4 {
  padding-inline: calc(var(--spacing) * 4);
}
/* --spacing: 0.25rem */
```

![Typing bg-red- in className lists the red shades with their swatches; bg-red-600 and rounded-xl are picked, and hovering bg-red-600 shows its CSS.](images/tailwind.gif)

It completes variants (`hover:`, `md:`, `dark:`) and opacity after a
`/` (`bg-red-500/50`). Any string in the value counts, so both sides of
`"p-2" if small else "p-4"` complete.

The classes come from Tailwind itself: version 4.3.5, the one spidder
builds with, with spidder's theme. That theme adds `accent` and its shades
(`bg-accent`, `text-accent-ink`) and spidder.ui's animations
(`animate-spidder-dots`). If your app sets `accent` in `pyproject.toml`,
`bg-accent` shows your colour. Tailwind is bundled with the extension and
loads the first time you complete a class, so it works without spidder
installed and without a network.

The list opens after a quote, a space, `:`, `-` or `/`. Elsewhere in a
class, press `Ctrl+Space`. The `spidder.tailwind` setting turns this off,
for example if you use Tailwind's own extension.

## Problems as you type

As you type in a file of a spidder app, spidder checks it and underlines
each error and warning where it is, a moment after you stop typing,
before you save. They are listed in the Problems panel too, with what
kind of problem each is (`unknown-name`, `unknown-prop`).

This needs spidder 0.14.0 or later, which has `spidder lsp`: the
extension starts one for each app, with the app's own spidder. With an
older spidder it runs `spidder check` when you open or save a file
instead, and says in its log (Output, then spidder) that 0.14.0 checks as
you type. `pip install -U spidder` and reload the window to switch.

The whole app is checked, not just the file you are in: the entry file
and every file it imports. Rename a component in `components/card.py`
and the error shows in `app.py`, which uses it, before you save either.
When you fix it, it goes.

A folder outside the app that it imports from, named in its
`pyproject.toml` (`[tool.spidder] paths = ["../shared"]`, spidder 0.16.0
or later), is checked with the app too: an edit to a shared file shows in
the app's files as you type. If two apps open in VS Code share the
folder, the first by folder name checks it, so each problem shows once;
the other app sees the edit when the file is saved.

A misspelled name comes with a quick fix. Write `coutn` where you meant
`count`, and the error says what it is closest to; press `Ctrl+.`
(`Cmd+.` on a Mac) on it, or click the light bulb, and choose Change to
`count`. The same goes for a prop, an element (`buton`), a component, a
state setter and an imported name. It is offered only for a close match
that is in scope, and only while the word is as it was checked. Needs
spidder 0.13.0 or later.

![count is misspelled as coutn and saved. The word is underlined as not defined in this component, Ctrl+. offers Change to count, and after saving the error is gone.](images/quickfix.gif)

The status bar shows what spidder found in the open file's app: a tick,
or the number of errors. Click it to open the Problems panel.

Only spidder code is checked:

- a file of a spidder app: a folder whose `pyproject.toml` has a
  `[tool.spidder]` section, as `spidder new` makes, from the folder of its
  entry file down;
- any other Python file that imports spidder (`from spidder import ...`),
  on its own.

A Flask or Django file beside your app is left alone.

## Tests

The extension finds the tests of your app, the `def test_` functions in
`test_*.py` and `*_test.py` files that import `spidder.testing`, and lists
them in the Testing view (the flask in the Activity Bar). Each test has a
▶ beside its `def`: click it to run that test. In the Testing view, the ▶
beside a file runs all its tests, and the one at the top runs them all.
They run with `spidder test`, in a browser with no window.

![The ▶ beside a test runs it and it passes. The expected text is changed to 3 and the test fails, showing that find(text='3') found nothing and what the page shows. Put back, Run Tests in the Testing view passes both.](images/tests.gif)

A test that passes gets a tick. A test that fails gets a cross, and the
line that failed shows what was asserted and what it found, where it
failed. A test file that does not compile shows the error at its line.
The whole run is in the Test Results panel.

Right-click a ▶ and choose Run in your browser (or Debug Test) to open
the tests in your own browser, with `spidder test --open`: see the page
each test makes, and reload to run them again.

A new test shows as you type its `def`, before you save. Tests need
spidder 0.11.0 or later; `calls()` and `wait()` need 0.12.0.

## Commands

Open the Command Palette (Ctrl+Shift+P, or Cmd+Shift+P on a Mac) and type
spidder:

| Command | What it does |
|---|---|
| spidder: New app | `spidder new` in the folder you pick, then opens the app with its preview |
| spidder: Get started | The walkthrough: install spidder, make an app, preview it, check it, test it |
| spidder: Check spidder is installed | Runs `spidder --version`, and says which spidder the editor uses |
| spidder: Start dev server | `spidder dev` in a terminal: your app at http://127.0.0.1:8000, reloading as you save |
| spidder: Build | `spidder build` in a terminal: `dist/`, ready to put online |
| spidder: Open preview | Your app in a panel beside the code, updated as you save |
| spidder: Debug app | Your app in Chrome under VS Code's debugger, stopping at breakpoints on your Python |
| spidder: Explain this file | `spidder explain` beside the file: what each value of each component updates |
| spidder: Check app | Checks every spidder app open or in the workspace now, and opens the Problems panel |
| spidder: Run tests | Runs every test in the workspace, and opens the Testing view |
| spidder: Run tests in this file | Saves the file and runs its tests |

## Snippets

| Type | For |
|---|---|
| `component` | A component |
| `state` | `count, set_count = state(0)` |
| `fetch` | `data, loading, error, reload = fetch("/api/items")` |
| `router` | Pages: `Router({"/": Home, "/about": About})` |
| `spidder-app` | A whole app to start from: a counter |
| `test` | A test: render a component, click, assert what it shows |
| `spidder-test-file` | A test file: its imports and a first test |

## Which spidder it runs

The first of:

1. the `spidder.path` setting;
2. `spidder` in a `.venv`, `venv` or `env` folder in the app's folder or
   any folder above it, the nearest first: the one the quick start makes in
   the folder that holds your projects is found when you open just one;
3. `spidder` on your `PATH`.

If it finds none, or finds one older than 0.10.0, it says so once, with
how to fix it.

## Settings

| Setting | Default | |
|---|---|---|
| `spidder.path` | empty | The `spidder` command to run. A relative path starts from the workspace folder. |
| `spidder.checkOnSave` | `true` | Check spidder code: as you type with spidder 0.14.0 or later, else when a file is opened or saved. Off, the Check app command still works. |
| `spidder.codeLens` | `true` | Show above each component and value what it updates. |
| `spidder.tailwind` | `true` | Complete Tailwind classes in `className`, and show their CSS on hover. |

## Good to know

- It checks as you type with spidder 0.14.0 or later, and as you save
  with an older one. What the language server does is in the Output
  panel, under spidder language server: one line for each check, with how
  long it took.
- It reports what spidder finds. Python's own type errors are Pylance's
  job, and it does them alongside this extension.
- A file the app does not import is not part of the app, so it is checked
  only if it imports spidder itself.
- A breakpoint on a line that shows changing text, such as
  `p(f"Count: {count}")`, stops when the element is built, not each time
  the text changes. To stop on a change, put the breakpoint on the lambda
  or the computed value that makes it.
- Nothing leaves your computer. The extension runs spidder on your files
  and collects no data.

## Links

- [spidder's docs](https://spidder.in/docs)
- [Report a problem with the extension](https://github.com/spidder-dev/vscode/issues)

## Development

```sh
npm ci
npm run typecheck
npm test                     # unit tests, in Node
npm run test:integration     # in VS Code, with a stand-in spidder
SPIDDER_REAL=/path/to/spidder npm run test:integration   # with a real one
npm run package              # spidder-0.5.1.vsix
```

`npm run test:integration` downloads VS Code the first time; set
`VSCODE_PATH` to the `code` executable of an installed one to use that
instead. On Linux without a display, run it under `xvfb-run -a`.

## License

MIT. The extension includes Tailwind CSS (MIT, Tailwind Labs, Inc.); its
licence ships beside it as `dist/tailwind-LICENSE`.
