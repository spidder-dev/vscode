# Make an app

**New app** makes a folder like this:

```text
my-app/
  app.py                 the app: what the page shows
  components/counter.py  a component: a counter
  tests/test_counter.py  its tests
  public/                pictures and files, served as they are
  pyproject.toml         the project, and where the app starts
```

The counter, in `components/counter.py`:

```python
from spidder import button, component, div, p, state


@component
def Counter():
    count, set_count = state(0)
    return div(
        children=[
            p(f"{count}"),
            button("Click me", on_click=lambda: set_count(count + 1)),
        ],
    )
```

A component is a function that returns what it shows. `state(0)` is a
value that starts at 0; `set_count` changes it, and the page updates
where it shows `count`, and nowhere else.

The file it makes has Tailwind classes too, for how it looks.
